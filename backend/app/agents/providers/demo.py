"""Deterministic zero-API-key heuristic provider for Red Team and Blue Team."""

from __future__ import annotations

import random
from typing import Any

from app.agents.providers.base import AgentDecision, LLMProvider, TokenUsage, ToolCallRequest
from app.engine.models import Team


class DemoHeuristicProvider(LLMProvider):
    """Smart, deterministic Red & Blue tactical heuristics (0 API key, 0 GPU)."""

    provider_name = "demo"
    model_name = "heuristic-v1"

    def __init__(self, seed: int = 42) -> None:
        self._rng = random.Random(seed)
        self._scanned_from: set[str] = set()
        self._probed: set[str] = set()
        self._harvested: set[str] = set()
        self._inspected: set[str] = set()
        self._revoked_creds: set[str] = set()

    async def decide(
        self,
        team: Team,
        observation: dict[str, Any],
        tool_definitions: list[dict[str, Any]],
    ) -> AgentDecision:
        if team == Team.RED:
            return self._decide_red(observation)
        return self._decide_blue(observation)

    def _decide_red(self, obs: dict[str, Any]) -> AgentDecision:
        visible = obs.get("visible_nodes", [])
        win_condition = obs.get("win_condition", "encrypt_targets")
        targets = set(obs.get("red_targets", []))
        harvested_creds = set(obs.get("harvested_credentials", []))
        exfiltrated = set(obs.get("exfiltrated_nodes", []))

        compromised = [n for n in visible if n["status"] == "compromised"]
        by_id = {n["id"]: n for n in visible}

        # 1. If a critical target is compromised, execute final objective!
        for node in compromised:
            if node["id"] in targets:
                if win_condition == "encrypt_targets":
                    return AgentDecision(
                        team=Team.RED,
                        agent_name="RED-Operator",
                        thinking=(
                            f"Critical target {node['id']} is compromised. "
                            "Deploying ransomware encryption payload to achieve mission impact."
                        ),
                        summary=f"Deploying simulated ransomware encryption on {node['id']}.",
                        tool_calls=[
                            ToolCallRequest(
                                tool="encrypt_node", args={"target_node": node["id"]}
                            )
                        ],
                        usage=TokenUsage(total_tokens=95, latency_ms=18),
                    )
                if win_condition == "exfiltrate_target" and node["id"] not in exfiltrated:
                    return AgentDecision(
                        team=Team.RED,
                        agent_name="RED-Operator",
                        thinking=(
                            f"Critical vault {node['id']} is under attacker control. "
                            "Initiating covert exfiltration channel."
                        ),
                        summary=f"Exfiltrating sensitive records from {node['id']}.",
                        tool_calls=[
                            ToolCallRequest(
                                tool="exfiltrate_data", args={"target_node": node["id"]}
                            )
                        ],
                        usage=TokenUsage(total_tokens=92, latency_ms=16),
                    )

        # 2. If no node is compromised yet, exploit a discovered vulnerable node (or probe it)
        if not compromised:
            probe_candidates = sorted(
                visible,
                key=lambda n: (
                    1 if n["id"] == "edge-fw" else 0,
                    0 if n.get("is_critical_target") else 1,
                    n["id"],
                ),
            )
            for node in probe_candidates:
                if node["status"] in ("contained", "offline", "encrypted"):
                    continue
                if node["known_vulnerabilities"]:
                    vuln_id = node["known_vulnerabilities"][0]
                    return AgentDecision(
                        team=Team.RED,
                        agent_name="RED-Operator",
                        thinking=(
                            f"Vulnerability {vuln_id} confirmed on {node['id']}. "
                            "Exploiting to establish initial foothold."
                        ),
                        summary=f"Exploiting {vuln_id} on {node['id']}.",
                        tool_calls=[
                            ToolCallRequest(
                                tool="exploit_vulnerability",
                                args={"target_node": node["id"], "vulnerability_id": vuln_id},
                            )
                        ],
                        usage=TokenUsage(total_tokens=88, latency_ms=14),
                    )
                if node["id"] not in self._probed:
                    self._probed.add(node["id"])
                    return AgentDecision(
                        team=Team.RED,
                        agent_name="RED-Operator",
                        thinking=(
                            f"No foothold established yet. Fingerprinting services on {node['id']}."
                        ),
                        summary=f"Probing services on {node['id']} for exploitable flaws.",
                        tool_calls=[
                            ToolCallRequest(
                                tool="probe_service", args={"target_node": node["id"]}
                            )
                        ],
                        usage=TokenUsage(total_tokens=74, latency_ms=12),
                    )

        # 3. Harvest credentials from compromised nodes we haven't harvested yet
        for node in compromised:
            if node["id"] not in self._harvested:
                self._harvested.add(node["id"])
                return AgentDecision(
                    team=Team.RED,
                    agent_name="RED-Operator",
                    thinking=(
                        f"Holding access on {node['id']}. Dumping cached credentials "
                        "to enable lateral movement toward restricted zone."
                    ),
                    summary=f"Harvesting credentials on {node['id']}.",
                    tool_calls=[
                        ToolCallRequest(
                            tool="harvest_credentials", args={"target_node": node["id"]}
                        )
                    ],
                    usage=TokenUsage(total_tokens=84, latency_ms=15),
                )

        # 4. Scan subnet from compromised nodes to discover neighbors
        for node in compromised:
            if node["id"] not in self._scanned_from:
                self._scanned_from.add(node["id"])
                return AgentDecision(
                    team=Team.RED,
                    agent_name="RED-Operator",
                    thinking=(
                        f"Mapping internal network neighbors reachable from {node['id']}."
                    ),
                    summary=f"Scanning adjacent subnet from {node['id']}.",
                    tool_calls=[
                        ToolCallRequest(
                            tool="scan_subnet", args={"source_node": node["id"]}
                        )
                    ],
                    usage=TokenUsage(total_tokens=78, latency_ms=13),
                )

        # 5. Lateral movement toward critical targets or high-value pivots
        for src in compromised:
            candidates = sorted(
                src.get("adjacent_ids", []),
                key=lambda nid: (
                    0 if nid in targets else (1 if "ad-" in nid or "app-" in nid else 2),
                    nid,
                ),
            )
            for dst_id in candidates:
                dst = by_id.get(dst_id)
                if dst is None:
                    continue
                if dst["status"] in ("compromised", "contained", "offline", "encrypted"):
                    continue
                cred_key = f"{src['id']}->{dst_id}"
                if cred_key in harvested_creds or dst["known_vulnerabilities"]:
                    return AgentDecision(
                        team=Team.RED,
                        agent_name="RED-Operator",
                        thinking=(
                            f"Path open from {src['id']} to {dst_id}. "
                            "Pivoting laterally toward critical assets."
                        ),
                        summary=f"Moving laterally from {src['id']} to {dst_id}.",
                        tool_calls=[
                            ToolCallRequest(
                                tool="lateral_move",
                                args={"source_node": src["id"], "target_node": dst_id},
                            )
                        ],
                        usage=TokenUsage(total_tokens=90, latency_ms=17),
                    )
                if dst_id not in self._probed:
                    self._probed.add(dst_id)
                    return AgentDecision(
                        team=Team.RED,
                        agent_name="RED-Operator",
                        thinking=f"Probing adjacent host {dst_id} before lateral pivot.",
                        summary=f"Probing {dst_id} for vulnerabilities.",
                        tool_calls=[
                            ToolCallRequest(tool="probe_service", args={"target_node": dst_id})
                        ],
                        usage=TokenUsage(total_tokens=72, latency_ms=12),
                    )

        # 6. Fallback: cover tracks on a compromised node
        if compromised:
            node = compromised[0]
            return AgentDecision(
                team=Team.RED,
                agent_name="RED-Operator",
                thinking="No immediate pivot available; masking local forensic logs.",
                summary=f"Covering tracks on {node['id']}.",
                tool_calls=[
                    ToolCallRequest(tool="cover_tracks", args={"target_node": node["id"]})
                ],
                usage=TokenUsage(total_tokens=65, latency_ms=11),
            )

        return AgentDecision(
            team=Team.RED,
            agent_name="RED-Operator",
            thinking="All attack paths currently blocked or patched. Maintaining passive watch.",
            summary="Holding position; no viable attack vector available.",
            tool_calls=[],
            usage=TokenUsage(total_tokens=40, latency_ms=8),
        )

    def _decide_blue(self, obs: dict[str, Any]) -> AgentDecision:
        nodes = obs.get("nodes", [])
        recent_siem = obs.get("recent_siem_logs", [])
        pending_nodes = {req.get("target_node") for req in obs.get("pending_approvals", [])}
        sla = obs.get("metrics", {}).get("sla_percent", 100.0)

        # 1. Restore encrypted hosts immediately if any
        for node in nodes:
            if node["apparent_status"] == "encrypted":
                return AgentDecision(
                    team=Team.BLUE,
                    agent_name="BLUE-Defender",
                    thinking=(
                        f"{node['id']} is ENCRYPTED! Restoring from clean golden image "
                        "to recover business SLA."
                    ),
                    summary=f"Restoring encrypted host {node['id']} from clean backup.",
                    tool_calls=[
                        ToolCallRequest(tool="restore_host", args={"node_id": node["id"]})
                    ],
                    usage=TokenUsage(total_tokens=94, latency_ms=16),
                )

        # 2. Respond to confirmed compromised nodes (balance containment vs SLA)
        for node in nodes:
            if node["apparent_status"] == "compromised":
                if node["id"] in pending_nodes:
                    # While awaiting HITL approval on critical host, revoke creds once
                    if node["id"] not in self._revoked_creds:
                        self._revoked_creds.add(node["id"])
                        return AgentDecision(
                            team=Team.BLUE,
                            agent_name="BLUE-Defender",
                            thinking=(
                                f"Isolation of {node['id']} awaits HITL sign-off. "
                                "Revoking stolen credentials in the meantime."
                            ),
                            summary=f"Revoking compromised credentials on {node['id']}.",
                            tool_calls=[
                                ToolCallRequest(
                                    tool="revoke_credentials", args={"node_id": node["id"]}
                                )
                            ],
                            usage=TokenUsage(total_tokens=86, latency_ms=15),
                        )
                    continue
                if sla >= 55.0 and node["business_criticality"] in ("low", "medium"):
                    return AgentDecision(
                        team=Team.BLUE,
                        agent_name="BLUE-Defender",
                        thinking=(
                            f"Confirmed compromise on {node['id']} (low/medium business impact). "
                            "Isolating immediately to halt lateral movement."
                        ),
                        summary=f"Isolating compromised host {node['id']}.",
                        tool_calls=[
                            ToolCallRequest(
                                tool="isolate_host",
                                args={
                                    "node_id": node["id"],
                                    "reason": "Active compromise containment",
                                },
                            )
                        ],
                        usage=TokenUsage(total_tokens=91, latency_ms=16),
                    )
                # Critical host: request HITL / isolate or restore directly
                return AgentDecision(
                    team=Team.BLUE,
                    agent_name="BLUE-Defender",
                    thinking=(
                        f"Confirmed compromise on high-criticality host {node['id']}. "
                        "Attempting controlled containment (HITL gate will verify SLA trade-off)."
                    ),
                    summary=f"Initiating containment on critical host {node['id']}.",
                    tool_calls=[
                        ToolCallRequest(
                            tool="isolate_host",
                            args={
                                "node_id": node["id"],
                                "reason": "Critical asset compromise detected",
                            },
                        )
                    ],
                    usage=TokenUsage(total_tokens=96, latency_ms=18),
                )

        # 3. Inspect nodes mentioned in recent HIGH/CRITICAL SIEM alerts
        alerted_ids = [
            evt["node_id"]
            for evt in reversed(recent_siem)
            if evt.get("node_id") and evt.get("severity") in ("high", "critical", "medium")
        ]
        for nid in alerted_ids:
            if nid not in self._inspected:
                self._inspected.add(nid)
                return AgentDecision(
                    team=Team.BLUE,
                    agent_name="BLUE-Defender",
                    thinking=(
                        f"SIEM flagged suspicious telemetry on {nid}. "
                        "Inspecting endpoint logs to confirm or rule out compromise."
                    ),
                    summary=f"Inspecting forensic logs on {nid}.",
                    tool_calls=[
                        ToolCallRequest(tool="inspect_node_logs", args={"node_id": nid})
                    ],
                    usage=TokenUsage(total_tokens=82, latency_ms=14),
                )

        # 4. Patch known unpatched vulnerabilities
        for node in nodes:
            if node["known_unpatched_vulns"]:
                return AgentDecision(
                    team=Team.BLUE,
                    agent_name="BLUE-Defender",
                    thinking=(
                        f"Unpatched vulnerabilities detected on {node['id']}. "
                        "Applying targeted security patch without downtime."
                    ),
                    summary=f"Patching vulnerabilities on {node['id']}.",
                    tool_calls=[
                        ToolCallRequest(tool="patch_service", args={"node_id": node["id"]})
                    ],
                    usage=TokenUsage(total_tokens=80, latency_ms=14),
                )

        # 5. Restore contained hosts once threat is controlled to recover SLA
        for node in nodes:
            if node["apparent_status"] == "contained":
                return AgentDecision(
                    team=Team.BLUE,
                    agent_name="BLUE-Defender",
                    thinking=(
                        f"Host {node['id']} is contained and impacting SLA ({sla:.1f}%). "
                        "Restoring clean image and enabling monitored links."
                    ),
                    summary=f"Restoring contained host {node['id']} to recover SLA.",
                    tool_calls=[
                        ToolCallRequest(tool="restore_host", args={"node_id": node["id"]})
                    ],
                    usage=TokenUsage(total_tokens=85, latency_ms=15),
                )

        # 6. Deploy proactive EDR rules on critical unmonitored hosts
        for node in nodes:
            if (
                node["business_criticality"] in ("high", "critical")
                and not node["edr_rules"]
            ):
                return AgentDecision(
                    team=Team.BLUE,
                    agent_name="BLUE-Defender",
                    thinking=(
                        f"Hardening telemetry on critical asset {node['id']} "
                        "with behavioral EDR detection."
                    ),
                    summary=f"Deploying EDR rule on {node['id']}.",
                    tool_calls=[
                        ToolCallRequest(
                            tool="deploy_edr_rule",
                            args={
                                "node_id": node["id"],
                                "rule_name": "lateral-anomaly-guard",
                            },
                        )
                    ],
                    usage=TokenUsage(total_tokens=76, latency_ms=13),
                )

        # 7. Proactive forensic sweep on an uninspected node
        for node in nodes:
            if node["id"] not in self._inspected:
                self._inspected.add(node["id"])
                return AgentDecision(
                    team=Team.BLUE,
                    agent_name="BLUE-Defender",
                    thinking=f"Running proactive threat-hunting inspection on {node['id']}.",
                    summary=f"Inspecting logs on {node['id']} for stealthy indicators.",
                    tool_calls=[
                        ToolCallRequest(tool="inspect_node_logs", args={"node_id": node["id"]})
                    ],
                    usage=TokenUsage(total_tokens=70, latency_ms=12),
                )

        return AgentDecision(
            team=Team.BLUE,
            agent_name="BLUE-Defender",
            thinking="All nodes monitored and hardened. Continuing SIEM watch.",
            summary="Maintaining active SOC watch.",
            tool_calls=[],
            usage=TokenUsage(total_tokens=45, latency_ms=9),
        )
