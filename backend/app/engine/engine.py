"""Deterministic in-memory simulation engine for AEGIS-SOC.

Architectural invariant: ZERO imports from FastAPI, HTTP clients, or LLM SDKs.
"""

from __future__ import annotations

import random
from typing import Any, Literal

from app.engine.models import (
    ApprovalRequest,
    BusinessCriticality,
    CrisisEventType,
    KeyDecision,
    LinkState,
    MitreObservation,
    MitrePhase,
    NetworkNode,
    NodeLog,
    NodeStatus,
    PostMortemReport,
    PrivilegeLevel,
    ScenarioConfig,
    Severity,
    SIEMEvent,
    SimulationState,
    Team,
    Vulnerability,
    WinConditionType,
    Zone,
)
from app.engine.tools import (
    TOOL_MITRE_MAP,
    CoverTracksArgs,
    DeployEdrRuleArgs,
    EncryptNodeArgs,
    ExfiltrateDataArgs,
    ExploitVulnerabilityArgs,
    HarvestCredentialsArgs,
    InspectNodeLogsArgs,
    IsolateHostArgs,
    LateralMoveArgs,
    PatchServiceArgs,
    ProbeServiceArgs,
    RequestHumanApprovalArgs,
    RestoreHostArgs,
    RevokeCredentialsArgs,
    ScanSubnetArgs,
    ToolExecutionResult,
    validate_tool_call,
)


class SimulationEngine:
    """Single source of truth for network topology, tools, metrics, and win conditions."""

    HITL_APPROVAL_TTL_TICKS = 12

    def __init__(
        self,
        scenario: ScenarioConfig,
        mode: Literal["demo", "ollama", "gemini", "openai", "replay"] = "demo",
        seed: int = 42,
        tick_ms: int = 500,
        max_llm_calls: int = 60,
        hitl_gate_enabled: bool = True,
    ) -> None:
        self._rng = random.Random(seed)
        self._event_seq = 0
        self._approval_seq = 0
        self._pending_events: list[dict[str, Any]] = []
        self._compromised_ever: set[str] = set()
        self._encrypted_ever: set[str] = set()
        self._contained_ever: set[str] = set()

        nodes_map = {n.id: n.model_copy(deep=True) for n in scenario.nodes}
        links_list = [link.model_copy(deep=True) for link in scenario.links]

        self.state = SimulationState(
            scenario_id=scenario.id,
            scenario_name=scenario.name,
            sector=scenario.sector,
            mode=mode,
            seed=seed,
            tick=0,
            max_ticks=scenario.max_ticks,
            tick_ms=tick_ms,
            running=True,
            paused=False,
            ended=False,
            hitl_gate_enabled=hitl_gate_enabled,
            win_condition=scenario.win_condition,
            red_targets=list(scenario.red_targets),
            nodes=nodes_map,
            links=links_list,
        )
        self.state.metrics.llm_calls_max = max_llm_calls
        self._apply_initial_red_foothold(scenario)
        self._recalculate_metrics(accumulate_loss=False)

    # ------------------------------------------------------------------
    # Initialization & Event Helpers
    # ------------------------------------------------------------------

    def _apply_initial_red_foothold(self, scenario: ScenarioConfig) -> None:
        for node_id in scenario.initial_red_nodes:
            node = self.state.nodes.get(node_id)
            if node is None:
                continue
            node.discovered_by_red = True
            if scenario.initial_red_entry_mode == "compromised":
                node.status = NodeStatus.COMPROMISED
                node.privilege_level = PrivilegeLevel.USER
                node.compromised_at_tick = 0
                self._compromised_ever.add(node.id)
                self._append_node_log(
                    node,
                    Severity.HIGH,
                    "EDR-Agent",
                    f"Suspicious macro execution spawned shell on {node.label}",
                )
                self._record_mitre(
                    MitrePhase.INITIAL_ACCESS,
                    "T1566",
                    "Phishing",
                    node.id,
                    succeeded=True,
                )
                self._emit_siem(
                    Severity.HIGH,
                    "Mail-Gateway / EDR",
                    Team.RED,
                    node.id,
                    f"Initial phishing payload executed on {node.label} ({node.ip})",
                    MitrePhase.INITIAL_ACCESS,
                    "T1566",
                )
                node.compromise_detected_by_blue = False
            else:
                node.status = NodeStatus.SCANNED
                self._append_node_log(
                    node,
                    Severity.MEDIUM,
                    "WAF",
                    f"Anomalous external vulnerability probes hitting {node.label}",
                )
                self._record_mitre(
                    MitrePhase.RECONNAISSANCE,
                    "T1595",
                    "Active Scanning",
                    node.id,
                    succeeded=True,
                )
                self._emit_siem(
                    Severity.MEDIUM,
                    "Perimeter-WAF",
                    Team.RED,
                    node.id,
                    f"External reconnaissance detected against {node.label} ({node.ip})",
                    MitrePhase.RECONNAISSANCE,
                    "T1595",
                )

    def _sim_seconds(self) -> float:
        return round((self.state.tick * self.state.tick_ms) / 1000.0, 2)

    def _next_event_id(self) -> str:
        self._event_seq += 1
        return f"evt-{self._event_seq:04d}"

    def _next_approval_id(self) -> str:
        self._approval_seq += 1
        return f"req-{self._approval_seq:03d}"

    def _append_node_log(
        self,
        node: NetworkNode,
        severity: Severity,
        source: str,
        message: str,
        hidden: bool = False,
    ) -> None:
        node.recent_logs.append(
            NodeLog(
                tick=self.state.tick,
                timestamp_s=self._sim_seconds(),
                severity=severity,
                source=source,
                message=message,
                hidden=hidden,
            )
        )
        if len(node.recent_logs) > 25:
            node.recent_logs = node.recent_logs[-25:]

    def _emit_siem(
        self,
        severity: Severity,
        source: str,
        team: Team,
        node_id: str | None,
        message: str,
        mitre_phase: MitrePhase | None = None,
        mitre_technique: str | None = None,
    ) -> SIEMEvent:
        evt = SIEMEvent(
            id=self._next_event_id(),
            tick=self.state.tick,
            timestamp_s=self._sim_seconds(),
            severity=severity,
            source=source,
            team=team,
            node_id=node_id,
            message=message,
            mitre_phase=mitre_phase,
            mitre_technique=mitre_technique,
        )
        self.state.siem_logs.append(evt)
        if len(self.state.siem_logs) > 200:
            self.state.siem_logs = self.state.siem_logs[-200:]
        self._pending_events.append({"type": "siem_log", "data": evt.model_dump(mode="json")})
        return evt

    def _record_mitre(
        self,
        phase: MitrePhase,
        technique_id: str,
        technique_name: str,
        node_id: str | None,
        succeeded: bool = True,
    ) -> None:
        self.state.mitre_observations.append(
            MitreObservation(
                phase=phase,
                technique_id=technique_id,
                technique_name=technique_name,
                tick=self.state.tick,
                node_id=node_id,
                succeeded=succeeded,
            )
        )

    def _record_decision(self, actor: Team, summary: str, impact: str) -> None:
        self.state.key_decisions.append(
            KeyDecision(
                tick=self.state.tick,
                timestamp_s=self._sim_seconds(),
                actor=actor,
                summary=summary,
                impact=impact,
            )
        )

    def drain_events(self) -> list[dict[str, Any]]:
        """Return and clear buffered WebSocket-compatible events since the last drain."""
        events = list(self._pending_events)
        self._pending_events.clear()
        return events

    def emit_system_notice(
        self,
        source: str,
        message: str,
        severity: Severity = Severity.MEDIUM,
    ) -> SIEMEvent:
        """Emit a system-level SIEM notice (e.g. LLM budget/guardrail events)."""
        return self._emit_siem(
            severity=severity,
            source=source,
            team=Team.SYSTEM,
            node_id=None,
            message=message,
        )

    def snapshot_event(self) -> dict[str, Any]:
        return {"type": "state_snapshot", "data": self.state.model_dump(mode="json")}

    # ------------------------------------------------------------------
    # Topology helpers
    # ------------------------------------------------------------------

    def get_adjacent_nodes(
        self, node_id: str, *, include_blocked: bool = False
    ) -> list[NetworkNode]:
        neighbors: list[NetworkNode] = []
        seen: set[str] = set()
        for link in self.state.links:
            if not include_blocked and link.state == LinkState.BLOCKED:
                continue
            other_id: str | None = None
            if link.source == node_id:
                other_id = link.target
            elif link.bidirectional and link.target == node_id:
                other_id = link.source
            if other_id and other_id not in seen and other_id in self.state.nodes:
                seen.add(other_id)
                neighbors.append(self.state.nodes[other_id])
        return neighbors

    def _has_open_link(self, source_id: str, target_id: str) -> bool:
        for link in self.state.links:
            if link.state == LinkState.BLOCKED:
                continue
            if link.source == source_id and link.target == target_id:
                return True
            if link.bidirectional and link.source == target_id and link.target == source_id:
                return True
        return False

    def _set_node_links_state(self, node_id: str, state: LinkState) -> None:
        for link in self.state.links:
            if link.source == node_id or link.target == node_id:
                link.state = state

    # ------------------------------------------------------------------
    # Fog-of-war observations (used by Demo & LLM agents)
    # ------------------------------------------------------------------

    def get_red_observation(self) -> dict[str, Any]:
        """Fog-of-war digest visible to the Red Team."""
        visible_nodes: list[dict[str, Any]] = []
        for node in self.state.nodes.values():
            if not node.discovered_by_red:
                continue
            visible_nodes.append(
                {
                    "id": node.id,
                    "label": node.label,
                    "zone": node.zone.value,
                    "status": node.status.value,
                    "privilege": node.privilege_level.value,
                    "is_critical_target": node.is_critical_target,
                    "known_vulnerabilities": [
                        v.id
                        for v in node.vulnerabilities
                        if v.discovered_by_red and not v.patched and v.exploitable
                    ],
                    "adjacent_ids": [n.id for n in self.get_adjacent_nodes(node.id)],
                }
            )
        return {
            "tick": self.state.tick,
            "win_condition": self.state.win_condition.value,
            "red_targets": list(self.state.red_targets),
            "harvested_credentials": list(self.state.harvested_credentials),
            "exfiltrated_nodes": list(self.state.exfiltrated_nodes),
            "visible_nodes": visible_nodes,
        }

    def get_blue_observation(self) -> dict[str, Any]:
        """Fog-of-war digest visible to the Blue Team (no omniscient Red foothold)."""
        nodes_view: list[dict[str, Any]] = []
        for node in self.state.nodes.values():
            # Blue sees CONTAINED, OFFLINE, ENCRYPTED, and detected COMPROMISED/SCANNED.
            apparent_status = node.status.value
            if node.status == NodeStatus.COMPROMISED and not node.compromise_detected_by_blue:
                apparent_status = NodeStatus.HEALTHY.value
            nodes_view.append(
                {
                    "id": node.id,
                    "label": node.label,
                    "zone": node.zone.value,
                    "apparent_status": apparent_status,
                    "business_criticality": node.business_criticality.value,
                    "downtime_cost_per_tick_eur": node.downtime_cost_per_tick_eur,
                    "edr_rules": list(node.edr_rules),
                    "known_unpatched_vulns": [
                        v.id
                        for v in node.vulnerabilities
                        if v.discovered_by_blue and not v.patched
                    ],
                    "recent_alert_count": sum(
                        1
                        for log in node.recent_logs
                        if not log.hidden and log.severity in (Severity.HIGH, Severity.CRITICAL)
                    ),
                }
            )
        return {
            "tick": self.state.tick,
            "metrics": self.state.metrics.model_dump(mode="json"),
            "hitl_gate_enabled": self.state.hitl_gate_enabled,
            "pending_approvals": [
                req.model_dump(mode="json")
                for req in self.state.pending_approvals
                if req.status == "pending"
            ],
            "recent_siem_logs": [
                evt.model_dump(mode="json") for evt in self.state.siem_logs[-10:]
            ],
            "nodes": nodes_view,
        }

    # ------------------------------------------------------------------
    # Unified Tool Execution
    # ------------------------------------------------------------------

    def execute_tool(
        self,
        team: Team,
        tool: str,
        raw_args: dict[str, Any],
        *,
        bypass_hitl: bool = False,
    ) -> ToolExecutionResult:
        """Validate and execute a single Red, Blue, or Human tool call."""
        if self.state.ended:
            return ToolExecutionResult(
                ok=False,
                team=team,
                tool=tool,
                args=raw_args,
                summary="Simulation has already ended.",
            )

        validated = validate_tool_call(team, tool, raw_args)
        args_dump = validated.model_dump(mode="json")

        if team == Team.RED:
            result = self._execute_red_tool(tool, validated, args_dump)
        else:
            result = self._execute_blue_or_human_tool(
                team, tool, validated, args_dump, bypass_hitl=bypass_hitl
            )

        self._recalculate_metrics(accumulate_loss=False)
        self._pending_events.append(
            {"type": "agent_action", "data": result.model_dump(mode="json")}
        )
        self._emit_state_diff()
        self._check_win_conditions()
        return result

    def _execute_red_tool(
        self, tool: str, args: Any, args_dump: dict[str, Any]
    ) -> ToolExecutionResult:
        mitre = TOOL_MITRE_MAP.get(tool)
        phase = mitre[0] if mitre else None
        tech_id = mitre[1] if mitre else None
        tech_name = mitre[2] if mitre else None

        if isinstance(args, ScanSubnetArgs):
            src = self.state.nodes.get(args.source_node)
            if src is None or not src.discovered_by_red:
                return ToolExecutionResult(
                    ok=False,
                    team=Team.RED,
                    tool=tool,
                    args=args_dump,
                    target_node=args.source_node,
                    summary=f"Source node '{args.source_node}' is not accessible to Red Team.",
                )
            if src.status == NodeStatus.CONTAINED:
                return ToolExecutionResult(
                    ok=False,
                    team=Team.RED,
                    tool=tool,
                    args=args_dump,
                    target_node=src.id,
                    summary=f"Cannot scan from contained node '{src.id}'.",
                )
            neighbors = self.get_adjacent_nodes(src.id)
            discovered: list[str] = []
            for neighbor in neighbors:
                if not neighbor.discovered_by_red:
                    neighbor.discovered_by_red = True
                    discovered.append(neighbor.id)
                if neighbor.status == NodeStatus.HEALTHY:
                    neighbor.status = NodeStatus.SCANNED
                self._append_node_log(
                    neighbor,
                    Severity.LOW,
                    "IDS-Sensor",
                    f"Port scan sweep observed from {src.ip}",
                )
            if phase and tech_id and tech_name:
                self._record_mitre(phase, tech_id, tech_name, src.id, succeeded=True)
            self._emit_siem(
                Severity.MEDIUM if discovered else Severity.LOW,
                "Network-IDS",
                Team.RED,
                src.id,
                f"Subnet scan from {src.label} discovered {len(discovered)} new node(s).",
                phase,
                tech_id,
            )
            return ToolExecutionResult(
                ok=True,
                team=Team.RED,
                tool=tool,
                args=args_dump,
                target_node=src.id,
                summary=f"Scanned from {src.id}; visible neighbors: {[n.id for n in neighbors]}.",
                mitre_phase=phase,
                mitre_technique_id=tech_id,
                mitre_technique_name=tech_name,
                details={"discovered": discovered, "neighbors": [n.id for n in neighbors]},
            )

        if isinstance(args, ProbeServiceArgs):
            target = self.state.nodes.get(args.target_node)
            if target is None or not target.discovered_by_red:
                return ToolExecutionResult(
                    ok=False,
                    team=Team.RED,
                    tool=tool,
                    args=args_dump,
                    target_node=args.target_node,
                    summary=f"Target '{args.target_node}' has not been discovered yet.",
                )
            found: list[str] = []
            for vuln in target.vulnerabilities:
                if not vuln.patched:
                    vuln.discovered_by_red = True
                    found.append(vuln.id)
            if target.status == NodeStatus.HEALTHY:
                target.status = NodeStatus.SCANNED
            self._append_node_log(
                target,
                Severity.MEDIUM,
                "Service-Monitor",
                f"Service fingerprinting detected on {target.label}",
            )
            if phase and tech_id and tech_name:
                self._record_mitre(phase, tech_id, tech_name, target.id, succeeded=bool(found))
            self._emit_siem(
                Severity.MEDIUM,
                "IDS-Sensor",
                Team.RED,
                target.id,
                f"Vulnerability probing detected on {target.label}.",
                phase,
                tech_id,
            )
            return ToolExecutionResult(
                ok=True,
                team=Team.RED,
                tool=tool,
                args=args_dump,
                target_node=target.id,
                summary=f"Probed {target.id}; found {len(found)} exploitable vulnerability(ies).",
                mitre_phase=phase,
                mitre_technique_id=tech_id,
                mitre_technique_name=tech_name,
                details={"vulnerabilities": found},
            )

        if isinstance(args, ExploitVulnerabilityArgs):
            target = self.state.nodes.get(args.target_node)
            if target is None or not target.discovered_by_red:
                return ToolExecutionResult(
                    ok=False,
                    team=Team.RED,
                    tool=tool,
                    args=args_dump,
                    target_node=args.target_node,
                    summary=f"Target '{args.target_node}' is not reachable.",
                )
            if target.status in (NodeStatus.CONTAINED, NodeStatus.OFFLINE):
                return ToolExecutionResult(
                    ok=False,
                    team=Team.RED,
                    tool=tool,
                    args=args_dump,
                    target_node=target.id,
                    summary=f"Target '{target.id}' is contained/offline; exploit blocked.",
                )
            vuln = next(
                (
                    v
                    for v in target.vulnerabilities
                    if v.exploitable
                    and not v.patched
                    and (args.vulnerability_id is None or v.id == args.vulnerability_id)
                ),
                None,
            )
            if vuln is None:
                return ToolExecutionResult(
                    ok=False,
                    team=Team.RED,
                    tool=tool,
                    args=args_dump,
                    target_node=target.id,
                    summary=f"No unpatched exploitable vulnerability available on {target.id}.",
                )
            vuln.discovered_by_red = True
            target.status = NodeStatus.COMPROMISED
            target.privilege_level = (
                PrivilegeLevel.ADMIN if vuln.severity == Severity.CRITICAL else PrivilegeLevel.USER
            )
            if target.compromised_at_tick is None:
                target.compromised_at_tick = self.state.tick
            self._compromised_ever.add(target.id)

            detected = bool(target.edr_rules) or bool(self.state.edr_global_rules)
            if detected and not target.compromise_detected_by_blue:
                target.compromise_detected_by_blue = True
                target.detected_at_tick = self.state.tick

            self._append_node_log(
                target,
                Severity.CRITICAL,
                "EDR-Agent",
                f"Exploit payload ({vuln.id}) executed on {target.label}",
            )
            if phase and tech_id and tech_name:
                self._record_mitre(phase, tech_id, tech_name, target.id, succeeded=True)
            self._emit_siem(
                Severity.CRITICAL if detected else Severity.HIGH,
                "EDR-Agent" if detected else "App-Audit",
                Team.RED,
                target.id,
                f"Exploit attempt against {vuln.id} on {target.label} ({target.ip}).",
                phase,
                tech_id,
            )
            self._record_decision(
                Team.RED,
                f"Exploited {vuln.id} on {target.label}",
                f"Gained {target.privilege_level.value} foothold",
            )
            return ToolExecutionResult(
                ok=True,
                team=Team.RED,
                tool=tool,
                args=args_dump,
                target_node=target.id,
                summary=(
                    f"Exploited {vuln.id} on {target.id} -> "
                    f"{target.privilege_level.value} access."
                ),
                mitre_phase=phase,
                mitre_technique_id=tech_id,
                mitre_technique_name=tech_name,
                details={"vulnerability_id": vuln.id, "privilege": target.privilege_level.value},
            )

        if isinstance(args, HarvestCredentialsArgs):
            target = self.state.nodes.get(args.target_node)
            if target is None or target.status != NodeStatus.COMPROMISED:
                return ToolExecutionResult(
                    ok=False,
                    team=Team.RED,
                    tool=tool,
                    args=args_dump,
                    target_node=args.target_node,
                    summary=(
                        f"Node '{args.target_node}' must be compromised to harvest credentials."
                    ),
                )
            gained: list[str] = []
            for cred_target in target.has_credentials_for:
                cred_key = f"{target.id}->{cred_target}"
                if (
                    cred_key not in self.state.harvested_credentials
                    and cred_key not in self.state.revoked_credentials
                ):
                    self.state.harvested_credentials.append(cred_key)
                    gained.append(cred_key)
            if target.privilege_level == PrivilegeLevel.USER:
                target.privilege_level = PrivilegeLevel.ADMIN
            self._append_node_log(
                target,
                Severity.HIGH,
                "LSASS-Monitor",
                f"Credential material accessed in memory on {target.label}",
            )
            if phase and tech_id and tech_name:
                self._record_mitre(phase, tech_id, tech_name, target.id, succeeded=bool(gained))
            if target.edr_rules or self.state.edr_global_rules:
                target.compromise_detected_by_blue = True
                if target.detected_at_tick is None:
                    target.detected_at_tick = self.state.tick
            self._emit_siem(
                Severity.HIGH,
                "Identity-EDR",
                Team.RED,
                target.id,
                f"Suspicious credential dumping activity on {target.label}.",
                phase,
                tech_id,
            )
            return ToolExecutionResult(
                ok=True,
                team=Team.RED,
                tool=tool,
                args=args_dump,
                target_node=target.id,
                summary=f"Harvested {len(gained)} credential token(s) on {target.id}.",
                mitre_phase=phase,
                mitre_technique_id=tech_id,
                mitre_technique_name=tech_name,
                details={"harvested": gained},
            )

        if isinstance(args, LateralMoveArgs):
            src = self.state.nodes.get(args.source_node)
            dst = self.state.nodes.get(args.target_node)
            if src is None or dst is None:
                return ToolExecutionResult(
                    ok=False,
                    team=Team.RED,
                    tool=tool,
                    args=args_dump,
                    target_node=args.target_node,
                    summary="Invalid source or target node for lateral movement.",
                )
            if src.status != NodeStatus.COMPROMISED:
                return ToolExecutionResult(
                    ok=False,
                    team=Team.RED,
                    tool=tool,
                    args=args_dump,
                    target_node=dst.id,
                    summary=f"Source '{src.id}' is not compromised.",
                )
            if dst.status in (NodeStatus.CONTAINED, NodeStatus.OFFLINE):
                return ToolExecutionResult(
                    ok=False,
                    team=Team.RED,
                    tool=tool,
                    args=args_dump,
                    target_node=dst.id,
                    summary=f"Target '{dst.id}' is contained/offline; lateral move blocked.",
                )
            if not self._has_open_link(src.id, dst.id):
                return ToolExecutionResult(
                    ok=False,
                    team=Team.RED,
                    tool=tool,
                    args=args_dump,
                    target_node=dst.id,
                    summary=f"No open network path from '{src.id}' to '{dst.id}'.",
                )
            cred_key = f"{src.id}->{dst.id}"
            has_cred = (
                cred_key in self.state.harvested_credentials
                and cred_key not in self.state.revoked_credentials
            )
            has_unpatched = any(v.exploitable and not v.patched for v in dst.vulnerabilities)
            if not has_cred and not has_unpatched:
                return ToolExecutionResult(
                    ok=False,
                    team=Team.RED,
                    tool=tool,
                    args=args_dump,
                    target_node=dst.id,
                    summary=(
                        f"Lateral move to {dst.id} failed: no valid credentials "
                        "and no unpatched service."
                    ),
                )
            dst.discovered_by_red = True
            dst.status = NodeStatus.COMPROMISED
            dst.privilege_level = PrivilegeLevel.ADMIN if has_cred else PrivilegeLevel.USER
            if dst.compromised_at_tick is None:
                dst.compromised_at_tick = self.state.tick
            self._compromised_ever.add(dst.id)

            detected = bool(dst.edr_rules) or bool(self.state.edr_global_rules)
            if detected:
                dst.compromise_detected_by_blue = True
                if dst.detected_at_tick is None:
                    dst.detected_at_tick = self.state.tick

            self._append_node_log(
                dst,
                Severity.CRITICAL,
                "Auth-Log",
                f"Lateral remote logon from {src.label} ({src.ip}) to {dst.label}",
            )
            if phase and tech_id and tech_name:
                self._record_mitre(phase, tech_id, tech_name, dst.id, succeeded=True)
            self._emit_siem(
                Severity.CRITICAL,
                "SIEM-Correlation",
                Team.RED,
                dst.id,
                f"Lateral movement detected: {src.label} -> {dst.label}.",
                phase,
                tech_id,
            )
            self._record_decision(
                Team.RED,
                f"Lateral move {src.label} -> {dst.label}",
                f"Compromised {dst.zone.value} node ({dst.privilege_level.value})",
            )
            return ToolExecutionResult(
                ok=True,
                team=Team.RED,
                tool=tool,
                args=args_dump,
                target_node=dst.id,
                summary=f"Moved laterally from {src.id} to {dst.id}.",
                mitre_phase=phase,
                mitre_technique_id=tech_id,
                mitre_technique_name=tech_name,
                details={"used_credentials": has_cred},
            )

        if isinstance(args, ExfiltrateDataArgs):
            target = self.state.nodes.get(args.target_node)
            if target is None or target.status != NodeStatus.COMPROMISED:
                return ToolExecutionResult(
                    ok=False,
                    team=Team.RED,
                    tool=tool,
                    args=args_dump,
                    target_node=args.target_node,
                    summary=f"Cannot exfiltrate from '{args.target_node}': node not compromised.",
                )
            if not target.is_critical_target:
                return ToolExecutionResult(
                    ok=False,
                    team=Team.RED,
                    tool=tool,
                    args=args_dump,
                    target_node=target.id,
                    summary=f"Node '{target.id}' does not hold critical exfiltration data.",
                )
            if target.id not in self.state.exfiltrated_nodes:
                self.state.exfiltrated_nodes.append(target.id)
            self.state.metrics.financial_loss_eur += 45000.0
            target.compromise_detected_by_blue = True
            if target.detected_at_tick is None:
                target.detected_at_tick = self.state.tick
            self._append_node_log(
                target,
                Severity.CRITICAL,
                "DLP-Sensor",
                f"Massive outbound data transfer detected from {target.label}",
            )
            if phase and tech_id and tech_name:
                self._record_mitre(phase, tech_id, tech_name, target.id, succeeded=True)
            self._emit_siem(
                Severity.CRITICAL,
                "DLP-Gateway",
                Team.RED,
                target.id,
                f"CRITICAL: Data exfiltration completed from {target.label}!",
                phase,
                tech_id,
            )
            self._record_decision(
                Team.RED,
                f"Exfiltrated critical data from {target.label}",
                "Severe regulatory & financial breach (+45 000 €)",
            )
            return ToolExecutionResult(
                ok=True,
                team=Team.RED,
                tool=tool,
                args=args_dump,
                target_node=target.id,
                summary=f"Exfiltrated sensitive dataset from {target.id}.",
                mitre_phase=phase,
                mitre_technique_id=tech_id,
                mitre_technique_name=tech_name,
            )

        if isinstance(args, EncryptNodeArgs):
            target = self.state.nodes.get(args.target_node)
            if target is None or target.status != NodeStatus.COMPROMISED:
                return ToolExecutionResult(
                    ok=False,
                    team=Team.RED,
                    tool=tool,
                    args=args_dump,
                    target_node=args.target_node,
                    summary=f"Cannot encrypt '{args.target_node}': node not compromised.",
                )
            target.status = NodeStatus.ENCRYPTED
            target.compromise_detected_by_blue = True
            if target.detected_at_tick is None:
                target.detected_at_tick = self.state.tick
            self._encrypted_ever.add(target.id)
            self.state.metrics.financial_loss_eur += 30000.0
            self._append_node_log(
                target,
                Severity.CRITICAL,
                "Ransomware-Shield",
                f"Mass file encryption detected on {target.label} (.aegis-locked)",
            )
            if phase and tech_id and tech_name:
                self._record_mitre(phase, tech_id, tech_name, target.id, succeeded=True)
            self._emit_siem(
                Severity.CRITICAL,
                "EDR-Ransomware",
                Team.RED,
                target.id,
                f"CRITICAL: {target.label} has been ENCRYPTED by ransomware!",
                phase,
                tech_id,
            )
            self._record_decision(
                Team.RED,
                f"Encrypted {target.label}",
                "Critical service locked (+30 000 € immediate impact)",
            )
            return ToolExecutionResult(
                ok=True,
                team=Team.RED,
                tool=tool,
                args=args_dump,
                target_node=target.id,
                summary=f"Encrypted {target.id} with simulated ransomware.",
                mitre_phase=phase,
                mitre_technique_id=tech_id,
                mitre_technique_name=tech_name,
            )

        if isinstance(args, CoverTracksArgs):
            target = self.state.nodes.get(args.target_node)
            if target is None or target.status != NodeStatus.COMPROMISED:
                return ToolExecutionResult(
                    ok=False,
                    team=Team.RED,
                    tool=tool,
                    args=args_dump,
                    target_node=args.target_node,
                    summary=f"Cannot cover tracks on '{args.target_node}'.",
                )
            for log in target.recent_logs[-5:]:
                log.hidden = True
            if phase and tech_id and tech_name:
                self._record_mitre(phase, tech_id, tech_name, target.id, succeeded=True)
            return ToolExecutionResult(
                ok=True,
                team=Team.RED,
                tool=tool,
                args=args_dump,
                target_node=target.id,
                summary=f"Masked recent local logs on {target.id}.",
                mitre_phase=phase,
                mitre_technique_id=tech_id,
                mitre_technique_name=tech_name,
            )

        return ToolExecutionResult(
            ok=False, team=Team.RED, tool=tool, args=args_dump, summary="Unhandled Red tool."
        )

    def _execute_blue_or_human_tool(
        self,
        team: Team,
        tool: str,
        args: Any,
        args_dump: dict[str, Any],
        *,
        bypass_hitl: bool,
    ) -> ToolExecutionResult:
        if isinstance(args, InspectNodeLogsArgs):
            node = self.state.nodes.get(args.node_id)
            if node is None:
                return ToolExecutionResult(
                    ok=False,
                    team=team,
                    tool=tool,
                    args=args_dump,
                    target_node=args.node_id,
                    summary=f"Unknown node '{args.node_id}'.",
                )
            for log in node.recent_logs:
                log.hidden = False
            for vuln in node.vulnerabilities:
                vuln.discovered_by_blue = True
            revealed_compromise = False
            if node.status == NodeStatus.COMPROMISED and not node.compromise_detected_by_blue:
                node.compromise_detected_by_blue = True
                node.detected_at_tick = self.state.tick
                revealed_compromise = True
            self._emit_siem(
                Severity.HIGH if revealed_compromise else Severity.INFO,
                "SOC-Forensics",
                team,
                node.id,
                (
                    f"Forensic inspection on {node.label} CONFIRMED active compromise!"
                    if revealed_compromise
                    else f"Inspected logs on {node.label} (status: {node.status.value})."
                ),
            )
            return ToolExecutionResult(
                ok=True,
                team=team,
                tool=tool,
                args=args_dump,
                target_node=node.id,
                summary=(
                    f"Inspected {node.id}: compromise confirmed!"
                    if revealed_compromise
                    else f"Inspected {node.id}: {len(node.recent_logs)} log(s) reviewed."
                ),
                details={
                    "revealed_compromise": revealed_compromise,
                    "status": node.status.value,
                    "unpatched_vulns": [v.id for v in node.vulnerabilities if not v.patched],
                },
            )

        if isinstance(args, DeployEdrRuleArgs):
            node = self.state.nodes.get(args.node_id)
            if node is None:
                return ToolExecutionResult(
                    ok=False,
                    team=team,
                    tool=tool,
                    args=args_dump,
                    target_node=args.node_id,
                    summary=f"Unknown node '{args.node_id}'.",
                )
            if args.rule_name not in node.edr_rules:
                node.edr_rules.append(args.rule_name)
            for link in self.state.links:
                if (
                    link.source == node.id or link.target == node.id
                ) and link.state == LinkState.OPEN:
                    link.state = LinkState.MONITORED
            if node.status == NodeStatus.COMPROMISED and not node.compromise_detected_by_blue:
                node.compromise_detected_by_blue = True
                node.detected_at_tick = self.state.tick
            self._emit_siem(
                Severity.INFO,
                "EDR-Console",
                team,
                node.id,
                f"Deployed EDR rule '{args.rule_name}' on {node.label}.",
            )
            return ToolExecutionResult(
                ok=True,
                team=team,
                tool=tool,
                args=args_dump,
                target_node=node.id,
                summary=f"Deployed EDR rule '{args.rule_name}' on {node.id}.",
            )

        if isinstance(args, IsolateHostArgs):
            node = self.state.nodes.get(args.node_id)
            if node is None:
                return ToolExecutionResult(
                    ok=False,
                    team=team,
                    tool=tool,
                    args=args_dump,
                    target_node=args.node_id,
                    summary=f"Unknown node '{args.node_id}'.",
                )
            # Business vs Security HITL gate for high/critical assets
            if (
                team == Team.BLUE
                and self.state.hitl_gate_enabled
                and not bypass_hitl
                and node.business_criticality
                in (BusinessCriticality.HIGH, BusinessCriticality.CRITICAL)
            ):
                already_pending = any(
                    r.status == "pending" and r.tool == "isolate_host" and r.target_node == node.id
                    for r in self.state.pending_approvals
                )
                if not already_pending:
                    req = ApprovalRequest(
                        id=self._next_approval_id(),
                        tick=self.state.tick,
                        expires_at_tick=self.state.tick + self.HITL_APPROVAL_TTL_TICKS,
                        requested_by=team,
                        tool="isolate_host",
                        args=args_dump,
                        target_node=node.id,
                        reason=args.reason,
                        estimated_sla_impact=node.sla_weight,
                        estimated_cost_per_tick_eur=node.downtime_cost_per_tick_eur,
                    )
                    self.state.pending_approvals.append(req)
                    self._pending_events.append(
                        {"type": "approval_requested", "data": req.model_dump(mode="json")}
                    )
                    self._emit_siem(
                        Severity.HIGH,
                        "HITL-Gate",
                        team,
                        node.id,
                        (
                            f"Human approval requested to isolate critical node {node.label} "
                            f"(-{node.sla_weight:.0f}% SLA, "
                            f"{node.downtime_cost_per_tick_eur} €/tick)."
                        ),
                    )
                    return ToolExecutionResult(
                        ok=True,
                        team=team,
                        tool=tool,
                        args=args_dump,
                        target_node=node.id,
                        pending_approval_id=req.id,
                        summary=(
                            f"HITL approval '{req.id}' queued before isolating {node.id}."
                        ),
                    )
                return ToolExecutionResult(
                    ok=True,
                    team=team,
                    tool=tool,
                    args=args_dump,
                    target_node=node.id,
                    summary=f"HITL approval already pending for isolating {node.id}.",
                )

            node.status = NodeStatus.CONTAINED
            node.privilege_level = PrivilegeLevel.NONE
            node.remediated_at_tick = self.state.tick
            self._contained_ever.add(node.id)
            self._set_node_links_state(node.id, LinkState.BLOCKED)
            self._append_node_log(
                node,
                Severity.HIGH,
                "SOC-Containment",
                f"Host {node.label} isolated from network ({args.reason})",
            )
            self._emit_siem(
                Severity.HIGH,
                "NAC-Containment",
                team,
                node.id,
                f"Isolated {node.label} (CONTAINED). All links blocked.",
            )
            self._record_decision(
                team,
                f"Isolated {node.label}",
                f"Blocked lateral spread (SLA impact -{node.sla_weight:.0f}%)",
            )
            return ToolExecutionResult(
                ok=True,
                team=team,
                tool=tool,
                args=args_dump,
                target_node=node.id,
                summary=f"Node {node.id} placed into CONTAINED quarantine.",
            )

        if isinstance(args, RevokeCredentialsArgs):
            node = self.state.nodes.get(args.node_id)
            if node is None:
                return ToolExecutionResult(
                    ok=False,
                    team=team,
                    tool=tool,
                    args=args_dump,
                    target_node=args.node_id,
                    summary=f"Unknown node '{args.node_id}'.",
                )
            revoked: list[str] = []
            for cred in list(self.state.harvested_credentials):
                if cred.startswith(f"{node.id}->") or cred.endswith(f"->{node.id}"):
                    self.state.harvested_credentials.remove(cred)
                    if cred not in self.state.revoked_credentials:
                        self.state.revoked_credentials.append(cred)
                    revoked.append(cred)
            self._emit_siem(
                Severity.MEDIUM,
                "IAM-Controller",
                team,
                node.id,
                f"Revoked {len(revoked)} compromised credential token(s) tied to {node.label}.",
            )
            return ToolExecutionResult(
                ok=True,
                team=team,
                tool=tool,
                args=args_dump,
                target_node=node.id,
                summary=f"Revoked {len(revoked)} stolen credential(s) linked to {node.id}.",
                details={"revoked": revoked},
            )

        if isinstance(args, PatchServiceArgs):
            node = self.state.nodes.get(args.node_id)
            if node is None:
                return ToolExecutionResult(
                    ok=False,
                    team=team,
                    tool=tool,
                    args=args_dump,
                    target_node=args.node_id,
                    summary=f"Unknown node '{args.node_id}'.",
                )
            patched: list[str] = []
            for vuln in node.vulnerabilities:
                if not vuln.patched and (
                    args.vulnerability_id is None or vuln.id == args.vulnerability_id
                ):
                    vuln.patched = True
                    vuln.discovered_by_blue = True
                    patched.append(vuln.id)
            if node.status == NodeStatus.SCANNED and patched:
                node.status = NodeStatus.HEALTHY
            self._append_node_log(
                node,
                Severity.INFO,
                "Patch-Manager",
                f"Patched vulnerabilities {patched} on {node.label}",
            )
            self._emit_siem(
                Severity.INFO,
                "Patch-Manager",
                team,
                node.id,
                f"Applied security patch(es) {patched} on {node.label}.",
            )
            return ToolExecutionResult(
                ok=True,
                team=team,
                tool=tool,
                args=args_dump,
                target_node=node.id,
                summary=f"Patched {len(patched)} vulnerability(ies) on {node.id}.",
                details={"patched": patched},
            )

        if isinstance(args, RestoreHostArgs):
            node = self.state.nodes.get(args.node_id)
            if node is None:
                return ToolExecutionResult(
                    ok=False,
                    team=team,
                    tool=tool,
                    args=args_dump,
                    target_node=args.node_id,
                    summary=f"Unknown node '{args.node_id}'.",
                )
            node.status = NodeStatus.HEALTHY
            node.privilege_level = PrivilegeLevel.NONE
            node.compromise_detected_by_blue = False
            node.remediated_at_tick = self.state.tick
            for vuln in node.vulnerabilities:
                vuln.patched = True
            self._set_node_links_state(node.id, LinkState.MONITORED)
            self._append_node_log(
                node,
                Severity.INFO,
                "DR-Restore",
                f"Host {node.label} restored from clean golden image",
            )
            self._emit_siem(
                Severity.INFO,
                "DR-Restore",
                team,
                node.id,
                f"Restored {node.label} to HEALTHY and re-enabled monitored links.",
            )
            self._record_decision(
                team,
                f"Restored {node.label}",
                "Returned host to healthy service & restored SLA",
            )
            return ToolExecutionResult(
                ok=True,
                team=team,
                tool=tool,
                args=args_dump,
                target_node=node.id,
                summary=f"Restored {node.id} to HEALTHY state.",
            )

        if isinstance(args, RequestHumanApprovalArgs):
            node = self.state.nodes.get(args.target_node)
            req = ApprovalRequest(
                id=self._next_approval_id(),
                tick=self.state.tick,
                expires_at_tick=self.state.tick + self.HITL_APPROVAL_TTL_TICKS,
                requested_by=team,
                tool=args.tool,
                args={"node_id": args.target_node, "reason": args.reason},
                target_node=args.target_node,
                reason=args.reason,
                estimated_sla_impact=node.sla_weight if node else 0.0,
                estimated_cost_per_tick_eur=node.downtime_cost_per_tick_eur if node else 0,
            )
            self.state.pending_approvals.append(req)
            self._pending_events.append(
                {"type": "approval_requested", "data": req.model_dump(mode="json")}
            )
            return ToolExecutionResult(
                ok=True,
                team=team,
                tool=tool,
                args=args_dump,
                target_node=args.target_node,
                pending_approval_id=req.id,
                summary=f"Submitted approval request '{req.id}' to human operator.",
            )

        return ToolExecutionResult(
            ok=False, team=team, tool=tool, args=args_dump, summary="Unhandled Blue tool."
        )

    # ------------------------------------------------------------------
    # HITL Approval Resolution & Game Master Injections
    # ------------------------------------------------------------------

    def resolve_approval(self, request_id: str, approved: bool) -> ToolExecutionResult | None:
        req = next((r for r in self.state.pending_approvals if r.id == request_id), None)
        if req is None or req.status != "pending":
            return None
        req.status = "approved" if approved else "rejected"
        if not approved:
            self._emit_siem(
                Severity.MEDIUM,
                "HITL-Gate",
                Team.HUMAN,
                req.target_node,
                f"Operator REJECTED {req.tool} on {req.target_node} to preserve SLA.",
            )
            self._record_decision(
                Team.HUMAN,
                f"Rejected {req.tool} on {req.target_node}",
                "Prioritized business continuity over immediate containment",
            )
            self._emit_state_diff()
            return ToolExecutionResult(
                ok=True,
                team=Team.HUMAN,
                tool=req.tool,
                args=req.args,
                target_node=req.target_node,
                summary=f"Approval '{request_id}' rejected by human operator.",
            )

        self._record_decision(
            Team.HUMAN,
            f"Approved {req.tool} on {req.target_node}",
            "Authorized high-impact containment action",
        )
        return self.execute_tool(Team.BLUE, req.tool, req.args, bypass_hitl=True)

    def inject_crisis_event(
        self, event_type: CrisisEventType, target_node: str | None = None
    ) -> dict[str, Any]:
        """Execute a 1-click Game Master crisis injection."""
        if event_type == CrisisEventType.PHISHING_CLICK:
            node = self._pick_node(target_node, preferred_zone=Zone.INTERNAL)
            node.discovered_by_red = True
            node.status = NodeStatus.COMPROMISED
            node.privilege_level = PrivilegeLevel.USER
            if node.compromised_at_tick is None:
                node.compromised_at_tick = self.state.tick
            self._compromised_ever.add(node.id)
            self._record_mitre(MitrePhase.INITIAL_ACCESS, "T1566", "Phishing", node.id)
            self._emit_siem(
                Severity.HIGH,
                "GameMaster / Mail-GW",
                Team.SYSTEM,
                node.id,
                f"CRISIS INJECTION: Employee clicked phishing link on {node.label}!",
                MitrePhase.INITIAL_ACCESS,
                "T1566",
            )
            msg = f"Phishing compromise injected on {node.id}"

        elif event_type == CrisisEventType.INFECTED_USB:
            node = self._pick_node(target_node, preferred_zone=Zone.INTERNAL)
            node.discovered_by_red = True
            node.status = NodeStatus.COMPROMISED
            node.privilege_level = PrivilegeLevel.USER
            if node.compromised_at_tick is None:
                node.compromised_at_tick = self.state.tick
            self._compromised_ever.add(node.id)
            self._record_mitre(
                MitrePhase.INITIAL_ACCESS, "T1091", "Replication Through Removable Media", node.id
            )
            self._emit_siem(
                Severity.HIGH,
                "GameMaster / USB-EDR",
                Team.SYSTEM,
                node.id,
                f"CRISIS INJECTION: Infected USB mounted on {node.label}!",
                MitrePhase.INITIAL_ACCESS,
                "T1091",
            )
            msg = f"Infected USB injected on {node.id}"

        elif event_type == CrisisEventType.DMZ_ZERO_DAY:
            node = self._pick_node(target_node, preferred_zone=Zone.DMZ)
            zd = Vulnerability(
                id=f"CVE-2026-0DAY-{self.state.tick}",
                name="Injected DMZ Zero-Day RCE",
                service=node.services[0].name if node.services else "https",
                severity=Severity.CRITICAL,
                exploitable=True,
                patched=False,
                discovered_by_red=True,
                discovered_by_blue=True,
            )
            node.vulnerabilities.append(zd)
            node.discovered_by_red = True
            if node.status == NodeStatus.HEALTHY:
                node.status = NodeStatus.SCANNED
            self._emit_siem(
                Severity.CRITICAL,
                "GameMaster / ThreatIntel",
                Team.SYSTEM,
                node.id,
                f"CRISIS INJECTION: Critical Zero-Day ({zd.id}) disclosed on {node.label}!",
            )
            msg = f"Zero-day {zd.id} injected on {node.id}"

        else:  # RANSOMWARE_COUNTDOWN
            self.state.metrics.ransomware_countdown_ticks = 12
            self._emit_siem(
                Severity.CRITICAL,
                "GameMaster / SOC-Alert",
                Team.SYSTEM,
                None,
                "CRISIS INJECTION: Ransomware encryption countdown triggered (12 ticks remaining)!",
                MitrePhase.IMPACT,
                "T1486",
            )
            msg = "Ransomware countdown started (12 ticks)"

        self._record_decision(Team.SYSTEM, f"Game Master: {event_type.value}", msg)
        self._recalculate_metrics(accumulate_loss=False)
        self._emit_state_diff()
        return {"event_type": event_type.value, "summary": msg}

    def _pick_node(self, target_node: str | None, preferred_zone: Zone) -> NetworkNode:
        if target_node and target_node in self.state.nodes:
            return self.state.nodes[target_node]
        zone_nodes = [
            n
            for n in self.state.nodes.values()
            if n.zone == preferred_zone and n.status != NodeStatus.ENCRYPTED
        ]
        if zone_nodes:
            return zone_nodes[0]
        return next(iter(self.state.nodes.values()))

    # ------------------------------------------------------------------
    # Tick Loop, Metrics & Win Conditions
    # ------------------------------------------------------------------

    def step_tick(self) -> None:
        """Advance the simulation by one deterministic tick."""
        if self.state.ended or self.state.paused:
            return

        self.state.tick += 1

        # Expire overdue HITL approval requests
        expired_any = False
        for req in self.state.pending_approvals:
            if req.status == "pending" and self.state.tick >= req.expires_at_tick:
                req.status = "expired"
                expired_any = True
                self._emit_siem(
                    Severity.MEDIUM,
                    "HITL-Gate",
                    Team.SYSTEM,
                    req.target_node,
                    f"HITL approval '{req.id}' expired without operator decision.",
                )
                self._record_decision(
                    Team.SYSTEM,
                    f"HITL request {req.id} expired",
                    "Action skipped; SLA preserved",
                )
        if expired_any:
            self._emit_state_diff()

        # Handle active ransomware countdown
        if self.state.metrics.ransomware_countdown_ticks is not None:
            self.state.metrics.ransomware_countdown_ticks -= 1
            if self.state.metrics.ransomware_countdown_ticks <= 0:
                self.state.metrics.ransomware_countdown_ticks = None
                victim = next(
                    (
                        n
                        for n in self.state.nodes.values()
                        if n.status == NodeStatus.COMPROMISED
                    ),
                    None,
                )
                if victim is not None:
                    self.execute_tool(Team.RED, "encrypt_node", {"target_node": victim.id})

        self._recalculate_metrics(accumulate_loss=True)
        self._pending_events.append(
            {"type": "metrics_update", "data": self.state.metrics.model_dump(mode="json")}
        )
        self._check_win_conditions()

    def _recalculate_metrics(self, *, accumulate_loss: bool) -> None:
        nodes = list(self.state.nodes.values())
        total_weight = sum(n.sla_weight for n in nodes) or 100.0
        lost_weight = 0.0
        tick_loss = 0.0
        threat = 0

        for n in nodes:
            if n.status in (NodeStatus.CONTAINED, NodeStatus.OFFLINE, NodeStatus.ENCRYPTED):
                lost_weight += n.sla_weight
                tick_loss += float(n.downtime_cost_per_tick_eur)
            if n.status == NodeStatus.SCANNED:
                threat += 5
            elif n.status == NodeStatus.COMPROMISED:
                threat += 25 if n.is_critical_target else 15
            elif n.status == NodeStatus.ENCRYPTED:
                threat += 40

        threat += len(self.state.exfiltrated_nodes) * 45
        threat = min(100, threat)
        sla = max(0.0, round(100.0 * (1.0 - (lost_weight / total_weight)), 1))

        if accumulate_loss:
            self.state.metrics.financial_loss_eur = round(
                self.state.metrics.financial_loss_eur + tick_loss, 2
            )

        self.state.metrics.sla_percent = sla
        self.state.metrics.threat_score = threat

        if threat >= 80:
            defcon = 1
        elif threat >= 60:
            defcon = 2
        elif threat >= 40:
            defcon = 3
        elif threat >= 15:
            defcon = 4
        else:
            defcon = 5
        self.state.metrics.defcon = defcon

        # MTTD / MTTR in simulated seconds
        det_deltas = [
            (n.detected_at_tick - n.compromised_at_tick) * (self.state.tick_ms / 1000.0)
            for n in nodes
            if n.compromised_at_tick is not None
            and n.detected_at_tick is not None
            and n.detected_at_tick >= n.compromised_at_tick
        ]
        if det_deltas:
            self.state.metrics.mttd_seconds = round(sum(det_deltas) / len(det_deltas), 2)

        rem_deltas = [
            (n.remediated_at_tick - n.compromised_at_tick) * (self.state.tick_ms / 1000.0)
            for n in nodes
            if n.compromised_at_tick is not None
            and n.remediated_at_tick is not None
            and n.remediated_at_tick >= n.compromised_at_tick
        ]
        if rem_deltas:
            self.state.metrics.mttr_seconds = round(sum(rem_deltas) / len(rem_deltas), 2)

    def _check_win_conditions(self) -> None:
        if self.state.ended:
            return

        # Red win checks
        if self.state.win_condition == WinConditionType.ENCRYPT_TARGETS:
            encrypted_targets = [
                tid
                for tid in self.state.red_targets
                if self.state.nodes[tid].status == NodeStatus.ENCRYPTED
            ]
            if encrypted_targets:
                self._finish(
                    "red",
                    f"Red Team encrypted critical target(s): {', '.join(encrypted_targets)}.",
                )
                return
        elif self.state.win_condition == WinConditionType.EXFILTRATE_TARGET and any(
            tid in self.state.exfiltrated_nodes for tid in self.state.red_targets
        ):
            exfil_list = ", ".join(self.state.exfiltrated_nodes)
            self._finish(
                "red",
                f"Red Team exfiltrated critical data from {exfil_list}.",
            )
            return

        # Blue win check: zero active compromised nodes AND zero unpatched critical vulnerabilities
        active_compromised = [
            n for n in self.state.nodes.values() if n.status == NodeStatus.COMPROMISED
        ]
        if not active_compromised and self.state.tick >= 4:
            # Ensure Red has no remaining unpatched entry foothold
            unpatched_entry = any(
                not v.patched
                for n in self.state.nodes.values()
                if n.discovered_by_red
                for v in n.vulnerabilities
            )
            if not unpatched_entry:
                self._finish(
                    "blue",
                    "Blue Team eradicated all footholds and patched exposed vulnerabilities.",
                )
                return

        # SLA collapse check (prevents blind full-network isolation)
        if self.state.metrics.sla_percent < 35.0:
            self._finish(
                "draw",
                f"Business SLA collapsed to {self.state.metrics.sla_percent:.1f}% due to downtime.",
            )
            return

        # Time horizon reached
        if self.state.tick >= self.state.max_ticks:
            if not active_compromised:
                self._finish(
                    "blue",
                    "Blue Team defended critical assets until the end of the crisis window.",
                )
            else:
                self._finish(
                    "blue" if self.state.metrics.threat_score < 50 else "draw",
                    "Simulation time horizon reached without critical data loss.",
                )

    def _finish(self, winner: Literal["red", "blue", "draw"], reason: str) -> None:
        self.state.ended = True
        self.state.running = False
        self.state.winner = winner
        self.state.end_reason = reason
        report = self._build_postmortem(winner, reason)
        self.state.postmortem = report
        self._pending_events.append(
            {
                "type": "simulation_ended",
                "data": {
                    "winner": winner,
                    "reason": reason,
                    "postmortem": report.model_dump(mode="json"),
                },
            }
        )

    def _build_postmortem(
        self, winner: Literal["red", "blue", "draw"], reason: str
    ) -> PostMortemReport:
        m = self.state.metrics
        score = 50
        if winner == "blue":
            score = int(min(100, max(55, (m.sla_percent * 0.6) + (40 - m.threat_score * 0.4))))
        elif winner == "red":
            score = int(max(5, min(45, m.sla_percent * 0.35)))
        else:
            score = int(max(25, min(65, m.sla_percent * 0.5)))

        unique_mitre = {
            f"{obs.technique_id} ({obs.phase.value}: {obs.technique_name})"
            for obs in self.state.mitre_observations
        }
        md_lines = [
            f"# AEGIS-SOC Post-Mortem — {self.state.scenario_name}",
            "",
            f"- **Vainqueur** : `{winner.upper()}`",
            f"- **Raison** : {reason}",
            f"- **Score global SOC** : **{score} / 100**",
            f"- **SLA final** : {m.sla_percent:.1f} %",
            f"- **Pertes financières estimées** : {m.financial_loss_eur:,.0f} €",
            f"- **MTTD / MTTR** : {m.mttd_seconds or 'N/A'} s / {m.mttr_seconds or 'N/A'} s",
            "",
            "## Techniques MITRE ATT&CK observées",
        ]
        if unique_mitre:
            md_lines.extend(f"- {item}" for item in sorted(unique_mitre))
        else:
            md_lines.append("- Aucune technique offensive enregistrée.")

        md_lines.append("")
        md_lines.append("## Frise des décisions clés")
        for dec in self.state.key_decisions[-15:]:
            md_lines.append(
                f"- **T+{dec.timestamp_s:.1f}s** (`{dec.actor.value.upper()}`) : "
                f"{dec.summary} — *{dec.impact}*"
            )

        return PostMortemReport(
            scenario_id=self.state.scenario_id,
            scenario_name=self.state.scenario_name,
            winner=winner,
            reason=reason,
            overall_score=score,
            ticks_elapsed=self.state.tick,
            duration_seconds=self._sim_seconds(),
            final_metrics=m.model_copy(deep=True),
            nodes_compromised_total=len(self._compromised_ever),
            nodes_encrypted_total=len(self._encrypted_ever),
            nodes_contained_total=len(self._contained_ever),
            mitre_techniques=list(self.state.mitre_observations),
            key_decisions=list(self.state.key_decisions),
            markdown_summary="\n".join(md_lines),
        )

    def _emit_state_diff(self) -> None:
        self._pending_events.append(
            {
                "type": "state_diff",
                "data": {
                    "tick": self.state.tick,
                    "nodes": {
                        nid: n.model_dump(mode="json") for nid, n in self.state.nodes.items()
                    },
                    "links": [link.model_dump(mode="json") for link in self.state.links],
                    "pending_approvals": [
                        r.model_dump(mode="json") for r in self.state.pending_approvals
                    ],
                    "metrics": self.state.metrics.model_dump(mode="json"),
                    "mitre_observations": [
                        obs.model_dump(mode="json") for obs in self.state.mitre_observations
                    ],
                },
            }
        )
