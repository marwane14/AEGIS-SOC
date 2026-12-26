"""Multi-agent turn orchestrator with budget guardrails and telemetry."""

from __future__ import annotations

from typing import Any

from pydantic import ValidationError

from app.agents.providers.base import AgentDecision, LLMProvider
from app.engine.engine import SimulationEngine
from app.engine.models import Team
from app.engine.tools import ToolExecutionResult, get_tool_definitions_for_team


class AgentOrchestrator:
    """Alternates Red and Blue turns on top of SimulationEngine."""

    def __init__(
        self,
        engine: SimulationEngine,
        provider: LLMProvider,
        agent_interval_ticks: int = 4,
    ) -> None:
        self.engine = engine
        self.provider = provider
        self.agent_interval_ticks = max(1, agent_interval_ticks)
        self._next_team: Team = Team.RED
        self._total_latency_ms = 0

    async def maybe_step_agents(self) -> list[dict[str, Any]]:
        """Run one agent turn when tick aligns with cadence and budget allows."""
        state = self.engine.state
        if state.ended or state.paused:
            return []
        if state.tick == 0 or (state.tick % self.agent_interval_ticks) != 0:
            return []

        if state.metrics.llm_calls_used >= state.metrics.llm_calls_max:
            return []

        team = self._next_team
        self._next_team = Team.BLUE if team == Team.RED else Team.RED

        observation = (
            self.engine.get_red_observation()
            if team == Team.RED
            else self.engine.get_blue_observation()
        )
        tool_defs = get_tool_definitions_for_team(team)
        decision = await self.provider.decide(team, observation, tool_defs)

        self._update_telemetry(decision)
        emitted: list[dict[str, Any]] = [
            {
                "type": "agent_thought",
                "data": {
                    "tick": state.tick,
                    "team": decision.team.value,
                    "agent_name": decision.agent_name,
                    "thinking": decision.thinking,
                    "summary": decision.summary,
                    "latency_ms": decision.usage.latency_ms,
                    "tokens": decision.usage.total_tokens,
                },
            }
        ]

        for call in decision.tool_calls:
            if self.engine.state.ended:
                break
            try:
                self.engine.execute_tool(team, call.tool, call.args)
            except (PermissionError, ValueError, ValidationError) as exc:
                failed = ToolExecutionResult(
                    ok=False,
                    team=team,
                    tool=call.tool,
                    args=call.args,
                    summary=f"Rejected invalid tool call: {exc}",
                )
                emitted.append(
                    {"type": "agent_action", "data": failed.model_dump(mode="json")}
                )

        emitted.extend(self.engine.drain_events())
        return emitted

    def _update_telemetry(self, decision: AgentDecision) -> None:
        metrics = self.engine.state.metrics
        metrics.llm_calls_used += 1
        metrics.total_tokens += decision.usage.total_tokens
        self._total_latency_ms += max(1, decision.usage.latency_ms)
        metrics.avg_tokens_per_sec = round(
            metrics.total_tokens / (self._total_latency_ms / 1000.0), 1
        )
