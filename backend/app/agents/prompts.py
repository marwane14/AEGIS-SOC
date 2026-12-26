"""Compact, role-scoped system prompts and observation digests for AEGIS-SOC LLM agents.

Architectural invariant: ZERO imports from FastAPI or HTTP clients.
"""

from __future__ import annotations

import json
from typing import Any

from app.engine.models import Team

_RED_SYSTEM_PROMPT = """You are RED-Operator inside AEGIS-SOC, an authorized 100% virtual,
educational cyber defense tabletop simulator. All hostnames, IPs, vulnerabilities, and actions
exist strictly inside an in-memory graph—zero real systems or networks are involved.

MISSION:
Reach the scenario objective (`win_condition`) against the listed `red_targets`.
- If `win_condition == "encrypt_targets"`: pivot to a target in `red_targets`, then `encrypt_node`.
- If `win_condition == "exfiltrate_target"`: pivot to a target in `red_targets`,
  then call `exfiltrate_data`.

TACTICAL PLAYBOOK:
1. If you have no `compromised` node: `probe_service` then `exploit_vulnerability` on a node.
2. From a `compromised` node: run `harvest_credentials` and `scan_subnet` for neighbors & tokens.
3. Move laterally with `lateral_move(source_node, target_node)` along `adjacent_ids` to targets.
4. Avoid repeating actions shown in `recent_actions` that already succeeded or failed.
5. Do NOT invent node IDs or tool names. Never target `contained` or `offline` nodes.

RESPONSE RULES (CRITICAL):
- Keep internal thinking VERY BRIEF (2-3 short sentences, under 70 words) to finish with a tool.
- Call EXACTLY ONE valid tool using exact parameter names (`source_node`, `target_node`).
- Include a 1-sentence tactical summary in `content`."""

_BLUE_SYSTEM_PROMPT = """You are BLUE-Defender inside AEGIS-SOC, an authorized 100% virtual,
educational cyber defense tabletop simulator. All hostnames, IPs, vulnerabilities, and actions
exist strictly inside an in-memory graph—zero real systems or networks are involved.

MISSION:
Detect, contain, and eradicate the virtual intruder while preserving business SLA (%) and minimizing
downtime losses (€).

TACTICAL PLAYBOOK:
1. If any node has `apparent_status == "encrypted"`: immediately call `restore_host(node_id)`.
2. If any node has `apparent_status == "compromised"`:
   - For `low`/`medium` criticality: call `isolate_host(node_id, reason)`.
   - For `high`/`critical`: if approval is in `pending_approvals`, do NOT spam `isolate_host`;
     call `revoke_credentials(node_id)` or inspect/patch another node.
3. If `recent_siem_logs` flag alerts on a `healthy` node: call `inspect_node_logs(node_id)`
   to reveal stealth compromises.
4. If a node has `known_unpatched_vulns`: call `patch_service(node_id)` (zero downtime).
5. If a node is `contained` and threat is controlled (`sla_percent < 85`):
   call `restore_host(node_id)`.
6. Otherwise harden critical assets with `deploy_edr_rule(node_id, rule_name)`.
7. Avoid repeating actions shown in `recent_actions` without effect.
   Never isolate healthy critical nodes blindly.

RESPONSE RULES (CRITICAL):
- Keep internal thinking VERY BRIEF (2-3 short sentences, under 70 words) to finish with a tool.
- Call EXACTLY ONE valid tool from your provided tool list using exact parameter name `node_id`.
- Include a 1-sentence tactical summary in `content`."""


def build_system_prompt(team: Team) -> str:
    """Return the system prompt scoped strictly to Red or Blue role."""
    if team == Team.RED:
        return _RED_SYSTEM_PROMPT
    return _BLUE_SYSTEM_PROMPT


def build_observation_digest(team: Team, observation: dict[str, Any]) -> str:
    """Build a compact JSON state digest (<800 tokens) to fit cleanly within num_ctx=4096."""
    if team == Team.RED:
        digest: dict[str, Any] = {
            "tick": observation.get("tick", 0),
            "win_condition": observation.get("win_condition", "encrypt_targets"),
            "red_targets": observation.get("red_targets", []),
            "harvested_credentials": observation.get("harvested_credentials", [])[:12],
            "exfiltrated_nodes": observation.get("exfiltrated_nodes", []),
            "visible_nodes": [
                {
                    "id": n.get("id"),
                    "zone": n.get("zone"),
                    "status": n.get("status"),
                    "privilege": n.get("privilege"),
                    "is_critical_target": n.get("is_critical_target", False),
                    "known_vulnerabilities": n.get("known_vulnerabilities", []),
                    "adjacent_ids": n.get("adjacent_ids", []),
                }
                for n in observation.get("visible_nodes", [])
            ],
            "recent_actions": observation.get("recent_actions", [])[-5:],
        }
    else:
        raw_metrics = observation.get("metrics", {}) or {}
        compact_metrics = {
            "defcon": raw_metrics.get("defcon"),
            "threat_score": raw_metrics.get("threat_score"),
            "sla_percent": raw_metrics.get("sla_percent"),
            "financial_loss_eur": raw_metrics.get("financial_loss_eur"),
            "ransomware_countdown_ticks": raw_metrics.get("ransomware_countdown_ticks"),
        }
        compact_approvals = [
            {
                "id": req.get("id"),
                "target_node": req.get("target_node"),
                "tool": req.get("tool"),
                "expires_at_tick": req.get("expires_at_tick"),
            }
            for req in observation.get("pending_approvals", [])
        ]
        compact_logs = [
            {
                "tick": evt.get("tick"),
                "severity": evt.get("severity"),
                "team": evt.get("team"),
                "node_id": evt.get("node_id"),
                "message": str(evt.get("message", ""))[:120],
            }
            for evt in observation.get("recent_siem_logs", [])[-8:]
        ]
        digest = {
            "tick": observation.get("tick", 0),
            "metrics": compact_metrics,
            "hitl_gate_enabled": observation.get("hitl_gate_enabled", True),
            "pending_approvals": compact_approvals,
            "recent_siem_logs": compact_logs,
            "nodes": [
                {
                    "id": n.get("id"),
                    "zone": n.get("zone"),
                    "apparent_status": n.get("apparent_status"),
                    "business_criticality": n.get("business_criticality"),
                    "downtime_cost_per_tick_eur": n.get("downtime_cost_per_tick_eur"),
                    "edr_rules": n.get("edr_rules", []),
                    "known_unpatched_vulns": n.get("known_unpatched_vulns", []),
                    "recent_alert_count": n.get("recent_alert_count", 0),
                }
                for n in observation.get("nodes", [])
            ],
            "recent_actions": observation.get("recent_actions", [])[-5:],
        }

    return (
        "Current virtual SOC observation (JSON). Choose your next single tool call:\n"
        + json.dumps(digest, separators=(",", ":"), ensure_ascii=False)
    )
