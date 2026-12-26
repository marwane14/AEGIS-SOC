"""Pydantic v2 domain models for the AEGIS-SOC simulation engine."""

from __future__ import annotations

from enum import StrEnum
from typing import Any, Literal

from pydantic import BaseModel, Field


class Zone(StrEnum):
    DMZ = "dmz"
    INTERNAL = "internal"
    RESTRICTED = "restricted"


class NodeStatus(StrEnum):
    HEALTHY = "healthy"
    SCANNED = "scanned"
    COMPROMISED = "compromised"
    CONTAINED = "contained"
    OFFLINE = "offline"
    ENCRYPTED = "encrypted"


class PrivilegeLevel(StrEnum):
    NONE = "none"
    USER = "user"
    ADMIN = "admin"
    SYSTEM = "system"


class BusinessCriticality(StrEnum):
    LOW = "low"
    MEDIUM = "medium"
    HIGH = "high"
    CRITICAL = "critical"


class LinkState(StrEnum):
    OPEN = "open"
    MONITORED = "monitored"
    BLOCKED = "blocked"


class Severity(StrEnum):
    INFO = "info"
    LOW = "low"
    MEDIUM = "medium"
    HIGH = "high"
    CRITICAL = "critical"


class Team(StrEnum):
    RED = "red"
    BLUE = "blue"
    HUMAN = "human"
    SYSTEM = "system"


class MitrePhase(StrEnum):
    RECONNAISSANCE = "Reconnaissance"
    INITIAL_ACCESS = "Initial Access"
    EXECUTION = "Execution"
    CREDENTIAL_ACCESS = "Credential Access"
    LATERAL_MOVEMENT = "Lateral Movement"
    DEFENSE_EVASION = "Defense Evasion"
    EXFILTRATION = "Exfiltration"
    IMPACT = "Impact"


class WinConditionType(StrEnum):
    ENCRYPT_TARGETS = "encrypt_targets"
    EXFILTRATE_TARGET = "exfiltrate_target"


class CrisisEventType(StrEnum):
    PHISHING_CLICK = "phishing_click"
    INFECTED_USB = "infected_usb"
    DMZ_ZERO_DAY = "dmz_zero_day"
    RANSOMWARE_COUNTDOWN = "ransomware_countdown"


class ServiceInfo(BaseModel):
    name: str
    port: int = Field(ge=1, le=65535)
    protocol: str = "TCP"
    version: str = "1.0"
    running: bool = True


class Vulnerability(BaseModel):
    id: str
    name: str
    service: str
    severity: Severity = Severity.HIGH
    exploitable: bool = True
    patched: bool = False
    discovered_by_red: bool = False
    discovered_by_blue: bool = False


class NodeLog(BaseModel):
    tick: int
    timestamp_s: float
    severity: Severity
    source: str
    message: str
    hidden: bool = False


class NetworkNode(BaseModel):
    id: str
    label: str
    role: str
    zone: Zone
    ip: str
    os: str = "Linux"
    status: NodeStatus = NodeStatus.HEALTHY
    privilege_level: PrivilegeLevel = PrivilegeLevel.NONE
    business_criticality: BusinessCriticality = BusinessCriticality.MEDIUM
    downtime_cost_per_tick_eur: int = Field(default=150, ge=0)
    sla_weight: float = Field(default=10.0, ge=0.0, le=100.0)
    services: list[ServiceInfo] = Field(default_factory=list)
    vulnerabilities: list[Vulnerability] = Field(default_factory=list)
    has_credentials_for: list[str] = Field(default_factory=list)
    edr_rules: list[str] = Field(default_factory=list)
    recent_logs: list[NodeLog] = Field(default_factory=list)
    discovered_by_red: bool = False
    compromise_detected_by_blue: bool = False
    compromised_at_tick: int | None = None
    detected_at_tick: int | None = None
    remediated_at_tick: int | None = None
    is_critical_target: bool = False
    x: float = 0.0
    y: float = 0.0


class NetworkLink(BaseModel):
    id: str
    source: str
    target: str
    protocol: str = "TCP"
    port: int = Field(default=443, ge=1, le=65535)
    bidirectional: bool = True
    state: LinkState = LinkState.OPEN


class SIEMEvent(BaseModel):
    id: str
    tick: int
    timestamp_s: float
    severity: Severity
    source: str
    team: Team
    node_id: str | None = None
    message: str
    mitre_phase: MitrePhase | None = None
    mitre_technique: str | None = None


class ApprovalRequest(BaseModel):
    id: str
    tick: int
    expires_at_tick: int = Field(default=0, ge=0)
    requested_by: Team
    tool: str
    args: dict[str, Any] = Field(default_factory=dict)
    target_node: str | None = None
    reason: str
    estimated_sla_impact: float = 0.0
    estimated_cost_per_tick_eur: int = 0
    status: Literal["pending", "approved", "rejected", "expired"] = "pending"


class MitreObservation(BaseModel):
    phase: MitrePhase
    technique_id: str
    technique_name: str
    tick: int
    node_id: str | None = None
    succeeded: bool = True


class KeyDecision(BaseModel):
    tick: int
    timestamp_s: float
    actor: Team
    summary: str
    impact: str


class SimulationMetrics(BaseModel):
    defcon: int = Field(default=5, ge=1, le=5)
    threat_score: int = Field(default=0, ge=0, le=100)
    sla_percent: float = Field(default=100.0, ge=0.0, le=100.0)
    financial_loss_eur: float = Field(default=0.0, ge=0.0)
    mttd_seconds: float | None = None
    mttr_seconds: float | None = None
    ransomware_countdown_ticks: int | None = None
    llm_calls_used: int = 0
    llm_calls_max: int = 60
    total_tokens: int = 0
    avg_tokens_per_sec: float = 0.0


class PostMortemReport(BaseModel):
    scenario_id: str
    scenario_name: str
    winner: Literal["red", "blue", "draw"]
    reason: str
    overall_score: int = Field(ge=0, le=100)
    ticks_elapsed: int
    duration_seconds: float
    final_metrics: SimulationMetrics
    nodes_compromised_total: int
    nodes_encrypted_total: int
    nodes_contained_total: int
    mitre_techniques: list[MitreObservation] = Field(default_factory=list)
    key_decisions: list[KeyDecision] = Field(default_factory=list)
    markdown_summary: str = ""


class ScenarioConfig(BaseModel):
    id: str
    name: str
    sector: str
    description: str
    difficulty: Literal["standard", "hard"] = "standard"
    max_ticks: int = Field(default=80, ge=10, le=500)
    win_condition: WinConditionType
    red_targets: list[str]
    initial_red_nodes: list[str]
    initial_red_entry_mode: Literal["compromised", "scanned"] = "compromised"
    nodes: list[NetworkNode]
    links: list[NetworkLink]


class SimulationState(BaseModel):
    scenario_id: str
    scenario_name: str
    sector: str
    mode: Literal["demo", "ollama", "gemini", "openai", "replay"] = "demo"
    seed: int = 42
    tick: int = 0
    max_ticks: int = 80
    tick_ms: int = 500
    speed: float = 1.0
    running: bool = False
    paused: bool = False
    ended: bool = False
    winner: Literal["red", "blue", "draw"] | None = None
    end_reason: str | None = None
    hitl_gate_enabled: bool = True
    win_condition: WinConditionType = WinConditionType.ENCRYPT_TARGETS
    red_targets: list[str] = Field(default_factory=list)
    exfiltrated_nodes: list[str] = Field(default_factory=list)
    harvested_credentials: list[str] = Field(default_factory=list)
    revoked_credentials: list[str] = Field(default_factory=list)
    edr_global_rules: list[str] = Field(default_factory=list)
    nodes: dict[str, NetworkNode] = Field(default_factory=dict)
    links: list[NetworkLink] = Field(default_factory=list)
    siem_logs: list[SIEMEvent] = Field(default_factory=list)
    pending_approvals: list[ApprovalRequest] = Field(default_factory=list)
    mitre_observations: list[MitreObservation] = Field(default_factory=list)
    key_decisions: list[KeyDecision] = Field(default_factory=list)
    metrics: SimulationMetrics = Field(default_factory=SimulationMetrics)
    postmortem: PostMortemReport | None = None
