"""Strict Pydantic v2 REST and WebSocket contract schemas for AEGIS-SOC."""

from __future__ import annotations

from typing import Annotated, Any, Literal

from pydantic import BaseModel, Field, TypeAdapter

from app.engine.models import (
    ApprovalRequest,
    CrisisEventType,
    MitreObservation,
    NetworkLink,
    NetworkNode,
    PostMortemReport,
    SIEMEvent,
    SimulationMetrics,
    SimulationState,
)
from app.engine.recorder import ReplayFile
from app.engine.tools import ToolExecutionResult

# ---------------------------------------------------------------------------
# REST API Response Schemas
# ---------------------------------------------------------------------------


class HealthResponse(BaseModel):
    status: Literal["ok"] = "ok"
    service: str = "aegis-soc-backend"
    default_provider: str
    ollama_model: str
    scenarios_available: int = Field(ge=0)


class ScenarioSummary(BaseModel):
    id: str
    name: str
    sector: str
    description: str
    difficulty: Literal["standard", "hard"]
    node_count: int = Field(ge=1)
    max_ticks: int = Field(ge=1)
    win_condition: str


class ScenariosResponse(BaseModel):
    scenarios: list[ScenarioSummary]


class ReplaySummary(BaseModel):
    id: str
    scenario_id: str | None = None
    scenario_name: str | None = None
    provider: str | None = None
    model: str | None = None
    winner: Literal["red", "blue", "draw"] | None = None
    created_at: str | None = None
    event_count: int = Field(default=0, ge=0)


class ReplaysResponse(BaseModel):
    replays: list[ReplaySummary]


class OllamaStatusResponse(BaseModel):
    available: bool
    base_url: str
    configured_model: str
    installed_models: list[str] = Field(default_factory=list)
    error: str | None = None


# ---------------------------------------------------------------------------
# WebSocket Client -> Server Commands
# ---------------------------------------------------------------------------


class StartCommand(BaseModel):
    type: Literal["start"] = "start"
    scenario_id: str = "hospital-ransomware"
    mode: Literal["demo", "ollama", "gemini", "openai", "replay"] = "demo"
    model: str | None = None
    seed: int = 42
    hitl_gate_enabled: bool = True
    tick_ms: int | None = Field(default=None, ge=20, le=5000)
    agent_interval_ticks: int | None = Field(default=None, ge=1, le=50)


class PauseCommand(BaseModel):
    type: Literal["pause"] = "pause"


class ResumeCommand(BaseModel):
    type: Literal["resume"] = "resume"


class ResetCommand(BaseModel):
    type: Literal["reset"] = "reset"


class SetSpeedCommand(BaseModel):
    type: Literal["set_speed"] = "set_speed"
    speed: float = Field(ge=0.25, le=4.0)


class SetHitlGateCommand(BaseModel):
    type: Literal["set_hitl_gate"] = "set_hitl_gate"
    enabled: bool


class HumanActionCommand(BaseModel):
    type: Literal["human_action"] = "human_action"
    tool: str
    args: dict[str, Any] = Field(default_factory=dict)


class ApprovalDecisionCommand(BaseModel):
    type: Literal["approval_decision"] = "approval_decision"
    request_id: str
    approved: bool


class InjectEventCommand(BaseModel):
    type: Literal["inject_event"] = "inject_event"
    event_type: CrisisEventType
    target_node: str | None = None


class ExportReplayCommand(BaseModel):
    type: Literal["export_replay"] = "export_replay"


ClientCommand = Annotated[
    StartCommand
    | PauseCommand
    | ResumeCommand
    | ResetCommand
    | SetSpeedCommand
    | SetHitlGateCommand
    | HumanActionCommand
    | ApprovalDecisionCommand
    | InjectEventCommand
    | ExportReplayCommand,
    Field(discriminator="type"),
]

CLIENT_COMMAND_ADAPTER: TypeAdapter[ClientCommand] = TypeAdapter(ClientCommand)


# ---------------------------------------------------------------------------
# WebSocket Server -> Client Event Payloads & Envelopes
# ---------------------------------------------------------------------------


class StateDiffData(BaseModel):
    tick: int
    nodes: dict[str, NetworkNode]
    links: list[NetworkLink]
    pending_approvals: list[ApprovalRequest]
    metrics: SimulationMetrics
    mitre_observations: list[MitreObservation]


class AgentThoughtData(BaseModel):
    tick: int
    team: Literal["red", "blue", "human", "system"]
    agent_name: str
    thinking: str | None = None
    summary: str
    latency_ms: int = 0
    tokens: int = 0


class SimulationEndedData(BaseModel):
    winner: Literal["red", "blue", "draw"]
    reason: str
    postmortem: PostMortemReport


class ReplayExportedData(BaseModel):
    id: str
    filename: str
    replay: ReplayFile


class ErrorData(BaseModel):
    message: str


class StateSnapshotEvent(BaseModel):
    type: Literal["state_snapshot"] = "state_snapshot"
    data: SimulationState


class StateDiffEvent(BaseModel):
    type: Literal["state_diff"] = "state_diff"
    data: StateDiffData


class SIEMLogEvent(BaseModel):
    type: Literal["siem_log"] = "siem_log"
    data: SIEMEvent


class AgentThoughtEvent(BaseModel):
    type: Literal["agent_thought"] = "agent_thought"
    data: AgentThoughtData


class AgentActionEvent(BaseModel):
    type: Literal["agent_action"] = "agent_action"
    data: ToolExecutionResult


class ApprovalRequestedEvent(BaseModel):
    type: Literal["approval_requested"] = "approval_requested"
    data: ApprovalRequest


class MetricsUpdateEvent(BaseModel):
    type: Literal["metrics_update"] = "metrics_update"
    data: SimulationMetrics


class SimulationEndedEvent(BaseModel):
    type: Literal["simulation_ended"] = "simulation_ended"
    data: SimulationEndedData


class ReplayExportedEvent(BaseModel):
    type: Literal["replay_exported"] = "replay_exported"
    data: ReplayExportedData


class ErrorEvent(BaseModel):
    type: Literal["error"] = "error"
    data: ErrorData


ServerEvent = Annotated[
    StateSnapshotEvent
    | StateDiffEvent
    | SIEMLogEvent
    | AgentThoughtEvent
    | AgentActionEvent
    | ApprovalRequestedEvent
    | MetricsUpdateEvent
    | SimulationEndedEvent
    | ReplayExportedEvent
    | ErrorEvent,
    Field(discriminator="type"),
]
