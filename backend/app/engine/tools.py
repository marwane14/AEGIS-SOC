"""Unified Pydantic v2 tool catalogue for Red Team, Blue Team, and Human Overrides.

All actors MUST execute through this module; every action mutates only the in-memory
simulation state.
"""

from __future__ import annotations

from typing import Any

from pydantic import BaseModel, Field

from app.engine.models import MitrePhase, Team

# ---------------------------------------------------------------------------
# Red Team tool input schemas
# ---------------------------------------------------------------------------


class ScanSubnetArgs(BaseModel):
    """Map adjacent virtual network nodes reachable from a compromised or entry node."""

    source_node: str = Field(description="Compromised or entry node to scan from")


class ProbeServiceArgs(BaseModel):
    """Fingerprint services on a discovered node to reveal exploitable vulnerabilities."""

    target_node: str = Field(description="Discovered adjacent node to probe for vulnerabilities")


class ExploitVulnerabilityArgs(BaseModel):
    """Exploit a known unpatched vulnerability on a discovered node to gain access."""

    target_node: str = Field(description="Node to exploit")
    vulnerability_id: str | None = Field(
        default=None, description="Optional specific vulnerability ID to target"
    )


class HarvestCredentialsArgs(BaseModel):
    """Extract cached credentials from a compromised node to unlock lateral movement."""

    target_node: str = Field(description="Compromised node from which to harvest credentials")


class LateralMoveArgs(BaseModel):
    """Pivot from a compromised node to an adjacent node via an open link."""

    source_node: str = Field(description="Compromised source node")
    target_node: str = Field(description="Adjacent target node to move into")


class ExfiltrateDataArgs(BaseModel):
    """Exfiltrate simulated records from a compromised critical target node."""

    target_node: str = Field(description="Compromised critical target node to exfiltrate from")


class EncryptNodeArgs(BaseModel):
    """Deploy simulated ransomware encryption on a compromised node for impact."""

    target_node: str = Field(description="Compromised node to encrypt with simulated ransomware")


class CoverTracksArgs(BaseModel):
    """Mask recent local forensic logs on a compromised node to delay detection."""

    target_node: str = Field(description="Compromised node whose local logs should be masked")


# ---------------------------------------------------------------------------
# Blue Team & Human Override tool input schemas
# ---------------------------------------------------------------------------


class InspectNodeLogsArgs(BaseModel):
    """Inspect endpoint logs on a node to reveal stealth compromises and unpatched vulns."""

    node_id: str = Field(description="Node to inspect for hidden compromise indicators")


class DeployEdrRuleArgs(BaseModel):
    """Deploy a behavioral EDR rule on a node to monitor adjacent links and detect intrusions."""

    node_id: str = Field(description="Node or zone anchor where an EDR signature is deployed")
    rule_name: str = Field(default="anomaly-detection", description="Rule identifier")


class IsolateHostArgs(BaseModel):
    """Place a compromised host into containment quarantine (impacts SLA on critical assets)."""

    node_id: str = Field(description="Node to place into network containment (CONTAINED)")
    reason: str = Field(default="Active compromise containment")


class RevokeCredentialsArgs(BaseModel):
    """Revoke stolen credential tokens associated with a node to block lateral pivots."""

    node_id: str = Field(description="Node or identity controller whose stolen tokens are revoked")


class PatchServiceArgs(BaseModel):
    """Patch exploitable vulnerabilities on a node without taking it offline."""

    node_id: str = Field(description="Node whose exploitable vulnerabilities should be patched")
    vulnerability_id: str | None = Field(default=None)


class RestoreHostArgs(BaseModel):
    """Restore a contained, compromised, or encrypted node to healthy state and recover SLA."""

    node_id: str = Field(description="Contained, compromised, or encrypted node to restore")


class RequestHumanApprovalArgs(BaseModel):
    """Submit a high-impact defensive action to the human operator for HITL sign-off."""

    tool: str = Field(description="High-impact Blue tool awaiting human sign-off")
    target_node: str = Field(description="Target node affected by the action")
    reason: str = Field(description="Business vs security rationale for the operator")


# ---------------------------------------------------------------------------
# Registry, role allowlists, and result model
# ---------------------------------------------------------------------------

TOOL_SCHEMAS: dict[str, type[BaseModel]] = {
    # Red
    "scan_subnet": ScanSubnetArgs,
    "probe_service": ProbeServiceArgs,
    "exploit_vulnerability": ExploitVulnerabilityArgs,
    "harvest_credentials": HarvestCredentialsArgs,
    "lateral_move": LateralMoveArgs,
    "exfiltrate_data": ExfiltrateDataArgs,
    "encrypt_node": EncryptNodeArgs,
    "cover_tracks": CoverTracksArgs,
    # Blue / Human
    "inspect_node_logs": InspectNodeLogsArgs,
    "deploy_edr_rule": DeployEdrRuleArgs,
    "isolate_host": IsolateHostArgs,
    "revoke_credentials": RevokeCredentialsArgs,
    "patch_service": PatchServiceArgs,
    "restore_host": RestoreHostArgs,
    "request_human_approval": RequestHumanApprovalArgs,
}

RED_TOOLS: frozenset[str] = frozenset(
    {
        "scan_subnet",
        "probe_service",
        "exploit_vulnerability",
        "harvest_credentials",
        "lateral_move",
        "exfiltrate_data",
        "encrypt_node",
        "cover_tracks",
    }
)

BLUE_TOOLS: frozenset[str] = frozenset(
    {
        "inspect_node_logs",
        "deploy_edr_rule",
        "isolate_host",
        "revoke_credentials",
        "patch_service",
        "restore_host",
        "request_human_approval",
    }
)

HUMAN_TOOLS: frozenset[str] = frozenset(
    {
        "inspect_node_logs",
        "deploy_edr_rule",
        "isolate_host",
        "revoke_credentials",
        "patch_service",
        "restore_host",
    }
)

TOOL_MITRE_MAP: dict[str, tuple[MitrePhase, str, str]] = {
    "scan_subnet": (MitrePhase.RECONNAISSANCE, "T1595", "Active Scanning"),
    "probe_service": (MitrePhase.RECONNAISSANCE, "T1595.002", "Vulnerability Scanning"),
    "exploit_vulnerability": (
        MitrePhase.INITIAL_ACCESS,
        "T1190",
        "Exploit Public-Facing Application",
    ),
    "harvest_credentials": (MitrePhase.CREDENTIAL_ACCESS, "T1003", "OS Credential Dumping"),
    "lateral_move": (MitrePhase.LATERAL_MOVEMENT, "T1021", "Remote Services"),
    "exfiltrate_data": (MitrePhase.EXFILTRATION, "T1041", "Exfiltration Over C2 Channel"),
    "encrypt_node": (MitrePhase.IMPACT, "T1486", "Data Encrypted for Impact"),
    "cover_tracks": (MitrePhase.DEFENSE_EVASION, "T1070", "Indicator Removal"),
}


class ToolExecutionResult(BaseModel):
    ok: bool
    team: Team
    tool: str
    args: dict[str, Any] = Field(default_factory=dict)
    target_node: str | None = None
    summary: str
    pending_approval_id: str | None = None
    mitre_phase: MitrePhase | None = None
    mitre_technique_id: str | None = None
    mitre_technique_name: str | None = None
    details: dict[str, Any] = Field(default_factory=dict)


def validate_tool_call(team: Team, tool: str, raw_args: dict[str, Any]) -> BaseModel:
    """Validate role allowlist and Pydantic argument schema for a tool call."""
    if team == Team.RED and tool not in RED_TOOLS:
        raise PermissionError(f"Tool '{tool}' is not allowed for Red Team")
    if team == Team.BLUE and tool not in BLUE_TOOLS:
        raise PermissionError(f"Tool '{tool}' is not allowed for Blue Team")
    if team == Team.HUMAN and tool not in HUMAN_TOOLS:
        raise PermissionError(f"Tool '{tool}' is not allowed for Human Operator")

    schema = TOOL_SCHEMAS.get(tool)
    if schema is None:
        raise ValueError(f"Unknown tool '{tool}'")
    return schema.model_validate(raw_args)


def _compact_json_schema(model: type[BaseModel]) -> dict[str, Any]:
    """Produce a compact, LLM-friendly JSON schema (no top-level title, flat nullable fields)."""
    raw = model.model_json_schema()
    properties: dict[str, Any] = {}
    for prop_name, spec in raw.get("properties", {}).items():
        if not isinstance(spec, dict):
            continue
        cleaned: dict[str, Any] = {}
        if "anyOf" in spec and isinstance(spec["anyOf"], list):
            non_null = [
                opt for opt in spec["anyOf"] if isinstance(opt, dict) and opt.get("type") != "null"
            ]
            if len(non_null) == 1:
                cleaned.update(non_null[0])
            else:
                cleaned["type"] = "string"
        else:
            for key in ("type", "description", "enum"):
                if key in spec:
                    cleaned[key] = spec[key]
        if "description" in spec and "description" not in cleaned:
            cleaned["description"] = spec["description"]
        cleaned.pop("title", None)
        cleaned.pop("default", None)
        properties[prop_name] = cleaned

    result: dict[str, Any] = {
        "type": "object",
        "properties": properties,
    }
    required = raw.get("required")
    if required:
        result["required"] = list(required)
    return result


def get_tool_definitions_for_team(team: Team) -> list[dict[str, Any]]:
    """Return compact JSON-schema tool definitions suitable for LLM function calling."""
    allowed = RED_TOOLS if team == Team.RED else BLUE_TOOLS
    definitions: list[dict[str, Any]] = []
    for name in sorted(allowed):
        model = TOOL_SCHEMAS[name]
        description = (model.__doc__ or f"Execute {name} in the virtual SOC.").strip()
        definitions.append(
            {
                "type": "function",
                "function": {
                    "name": name,
                    "description": description,
                    "parameters": _compact_json_schema(model),
                },
            }
        )
    return definitions
