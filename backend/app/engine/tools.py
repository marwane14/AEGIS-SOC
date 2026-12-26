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
    source_node: str = Field(description="Compromised or entry node to scan from")


class ProbeServiceArgs(BaseModel):
    target_node: str = Field(description="Discovered adjacent node to probe for vulnerabilities")


class ExploitVulnerabilityArgs(BaseModel):
    target_node: str = Field(description="Node to exploit")
    vulnerability_id: str | None = Field(
        default=None, description="Optional specific vulnerability ID to target"
    )


class HarvestCredentialsArgs(BaseModel):
    target_node: str = Field(description="Compromised node from which to harvest credentials")


class LateralMoveArgs(BaseModel):
    source_node: str = Field(description="Compromised source node")
    target_node: str = Field(description="Adjacent target node to move into")


class ExfiltrateDataArgs(BaseModel):
    target_node: str = Field(description="Compromised critical target node to exfiltrate from")


class EncryptNodeArgs(BaseModel):
    target_node: str = Field(description="Compromised node to encrypt with simulated ransomware")


class CoverTracksArgs(BaseModel):
    target_node: str = Field(description="Compromised node whose local logs should be masked")


# ---------------------------------------------------------------------------
# Blue Team & Human Override tool input schemas
# ---------------------------------------------------------------------------


class InspectNodeLogsArgs(BaseModel):
    node_id: str = Field(description="Node to inspect for hidden compromise indicators")


class DeployEdrRuleArgs(BaseModel):
    node_id: str = Field(description="Node or zone anchor where an EDR signature is deployed")
    rule_name: str = Field(default="anomaly-detection", description="Rule identifier")


class IsolateHostArgs(BaseModel):
    node_id: str = Field(description="Node to place into network containment (CONTAINED)")
    reason: str = Field(default="Active compromise containment")


class RevokeCredentialsArgs(BaseModel):
    node_id: str = Field(description="Node or identity controller whose stolen tokens are revoked")


class PatchServiceArgs(BaseModel):
    node_id: str = Field(description="Node whose exploitable vulnerabilities should be patched")
    vulnerability_id: str | None = Field(default=None)


class RestoreHostArgs(BaseModel):
    node_id: str = Field(description="Contained, compromised, or encrypted node to restore")


class RequestHumanApprovalArgs(BaseModel):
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


def get_tool_definitions_for_team(team: Team) -> list[dict[str, Any]]:
    """Return JSON-schema tool definitions suitable for LLM function calling."""
    allowed = RED_TOOLS if team == Team.RED else BLUE_TOOLS
    definitions: list[dict[str, Any]] = []
    for name in sorted(allowed):
        model = TOOL_SCHEMAS[name]
        definitions.append(
            {
                "type": "function",
                "function": {
                    "name": name,
                    "description": model.__doc__ or f"Execute {name} in the virtual SOC.",
                    "parameters": model.model_json_schema(),
                },
            }
        )
    return definitions
