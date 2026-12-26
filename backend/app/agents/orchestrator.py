"""Multi-agent turn orchestrator with budget guardrails, retries/fallback, and telemetry."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any

from pydantic import ValidationError

from app.agents.providers.base import AgentDecision, LLMProvider, TokenUsage
from app.agents.providers.parsing import sanitize_error_message
from app.engine.engine import SimulationEngine
from app.engine.models import Severity, Team
from app.engine.tools import ToolExecutionResult, get_tool_definitions_for_team


@dataclass
class PreparedAgentTurn:
    """Snapshot of a single agent turn captured under lock before awaiting inference."""

    team: Team
    tick: int
    observation: dict[str, Any]
    tool_defs: list[dict[str, Any]]
    budget_fallback: bool = False


@dataclass
class TurnOutcome:
    """Result of an asynchronous LLM (or fallback) decision computed outside locks."""

    decision: AgentDecision
    count_towards_budget: bool = True
    used_fallback: bool = False
    notice_source: str | None = None
    notice_message: str | None = None
    notice_severity: Severity = Severity.MEDIUM


class AgentOrchestrator:
    """Alternates Red and Blue turns on top of SimulationEngine."""

    def __init__(
        self,
        engine: SimulationEngine,
        provider: LLMProvider,
        agent_interval_ticks: int = 4,
        fallback_provider: LLMProvider | None = None,
    ) -> None:
        self.engine = engine
        self.provider = provider
        self.fallback_provider = fallback_provider
        self.agent_interval_ticks = max(1, agent_interval_ticks)
        self._next_team: Team = Team.RED
        self._total_completion_tokens = 0
        self._total_generation_ms = 0
        self._budget_notified = False
        self._recent_actions: dict[Team, list[dict[str, Any]]] = {
            Team.RED: [],
            Team.BLUE: [],
        }

    def prepare_turn(self) -> PreparedAgentTurn | None:
        """Prepare the next agent turn under lock, returning None if skipped."""
        state = self.engine.state
        if state.ended or state.paused:
            return None
        if state.tick == 0 or (state.tick % self.agent_interval_ticks) != 0:
            return None

        budget_exhausted = state.metrics.llm_calls_used >= state.metrics.llm_calls_max
        if budget_exhausted and self.fallback_provider is None:
            return None

        team = self._next_team
        self._next_team = Team.BLUE if team == Team.RED else Team.RED

        observation = (
            self.engine.get_red_observation()
            if team == Team.RED
            else self.engine.get_blue_observation()
        )
        observation["recent_actions"] = list(self._recent_actions[team][-5:])
        tool_defs = get_tool_definitions_for_team(team)
        return PreparedAgentTurn(
            team=team,
            tick=state.tick,
            observation=observation,
            tool_defs=tool_defs,
            budget_fallback=budget_exhausted,
        )

    async def decide_for_turn(self, turn: PreparedAgentTurn) -> TurnOutcome:
        """Await provider inference safely outside locks, falling back on error/budget."""
        if turn.budget_fallback:
            assert self.fallback_provider is not None
            decision = await self.fallback_provider.decide(
                turn.team, turn.observation, turn.tool_defs
            )
            notice_src: str | None = None
            notice_msg: str | None = None
            if not self._budget_notified:
                self._budget_notified = True
                max_calls = self.engine.state.metrics.llm_calls_max
                notice_src = "LLM-Budget"
                notice_msg = (
                    f"LLM call budget reached ({max_calls}/{max_calls}). "
                    "Switched safely to deterministic heuristic fallback."
                )
            return TurnOutcome(
                decision=decision.model_copy(
                    update={"agent_name": f"{decision.agent_name} (Fallback)"}
                ),
                count_towards_budget=False,
                used_fallback=True,
                notice_source=notice_src,
                notice_message=notice_msg,
                notice_severity=Severity.MEDIUM,
            )

        try:
            decision = await self.provider.decide(
                turn.team, turn.observation, turn.tool_defs
            )
            return TurnOutcome(
                decision=decision,
                count_towards_budget=True,
                used_fallback=False,
            )
        except Exception as exc:
            safe_err = sanitize_error_message(str(exc))
            if self.fallback_provider is not None:
                fallback_decision = await self.fallback_provider.decide(
                    turn.team, turn.observation, turn.tool_defs
                )
                return TurnOutcome(
                    decision=fallback_decision.model_copy(
                        update={
                            "agent_name": f"{fallback_decision.agent_name} (Fallback)",
                            "thinking": (
                                f"Primary provider failed ({safe_err}). "
                                f"Heuristic fallback: {fallback_decision.thinking or 'holding.'}"
                            ),
                        }
                    ),
                    count_towards_budget=False,
                    used_fallback=True,
                    notice_source="LLM-Guardrail",
                    notice_message=(
                        f"{turn.team.value.upper()} provider error ({safe_err}); "
                        "executed safe heuristic fallback."
                    ),
                    notice_severity=Severity.MEDIUM,
                )

            agent_name = "RED-Operator" if turn.team == Team.RED else "BLUE-Defender"
            return TurnOutcome(
                decision=AgentDecision(
                    team=turn.team,
                    agent_name=agent_name,
                    thinking=f"Provider error caught safely: {safe_err}",
                    summary="Provider unavailable; holding position safely for this turn.",
                    tool_calls=[],
                    usage=TokenUsage(total_tokens=0, latency_ms=1),
                ),
                count_towards_budget=False,
                used_fallback=True,
                notice_source="LLM-Guardrail",
                notice_message=(
                    f"{turn.team.value.upper()} provider error ({safe_err}); "
                    "turn skipped safely."
                ),
                notice_severity=Severity.MEDIUM,
            )

    def execute_prepared_decision(
        self,
        turn: PreparedAgentTurn,
        outcome: TurnOutcome,
    ) -> list[dict[str, Any]]:
        """Apply a completed decision and tool calls to the simulation engine under lock."""
        state = self.engine.state
        if state.ended:
            return []

        if outcome.notice_message:
            self.engine.emit_system_notice(
                outcome.notice_source or "LLM-Guardrail",
                outcome.notice_message,
                severity=outcome.notice_severity,
            )

        decision = outcome.decision
        if outcome.count_towards_budget:
            self._update_telemetry(decision)

        emitted: list[dict[str, Any]] = self.engine.drain_events()
        emitted.append(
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
        )

        for call in decision.tool_calls:
            if self.engine.state.ended:
                break
            try:
                result = self.engine.execute_tool(turn.team, call.tool, call.args)
                self._record_recent_action(turn.team, state.tick, result)
            except (PermissionError, ValueError, ValidationError) as exc:
                failed = ToolExecutionResult(
                    ok=False,
                    team=turn.team,
                    tool=call.tool,
                    args=call.args,
                    summary=f"Rejected invalid tool call: {exc}",
                )
                self._record_recent_action(turn.team, state.tick, failed)
                emitted.append(
                    {"type": "agent_action", "data": failed.model_dump(mode="json")}
                )

        emitted.extend(self.engine.drain_events())
        return emitted

    async def maybe_step_agents(self) -> list[dict[str, Any]]:
        """Run one agent turn when tick aligns with cadence and budget allows."""
        turn = self.prepare_turn()
        if turn is None:
            return []
        outcome = await self.decide_for_turn(turn)
        return self.execute_prepared_decision(turn, outcome)

    def _record_recent_action(self, team: Team, tick: int, result: ToolExecutionResult) -> None:
        if team not in self._recent_actions:
            return
        self._recent_actions[team].append(
            {
                "tick": tick,
                "tool": result.tool,
                "target": result.target_node,
                "ok": result.ok,
                "summary": result.summary[:100],
            }
        )
        if len(self._recent_actions[team]) > 5:
            self._recent_actions[team] = self._recent_actions[team][-5:]

    def _update_telemetry(self, decision: AgentDecision) -> None:
        metrics = self.engine.state.metrics
        metrics.llm_calls_used += 1
        metrics.total_tokens += decision.usage.total_tokens
        gen_tokens = (
            decision.usage.completion_tokens
            if decision.usage.completion_tokens > 0
            else decision.usage.total_tokens
        )
        gen_ms = (
            decision.usage.generation_ms
            if decision.usage.generation_ms > 0
            else decision.usage.latency_ms
        )
        self._total_completion_tokens += gen_tokens
        self._total_generation_ms += max(1, gen_ms)
        metrics.avg_tokens_per_sec = round(
            self._total_completion_tokens / (self._total_generation_ms / 1000.0), 1
        )
