"""Determinism, DemoHeuristicProvider, Orchestrator, and ReplayRecorder tests."""

from __future__ import annotations

import json
from pathlib import Path

import pytest

from app.agents.orchestrator import AgentOrchestrator
from app.agents.providers.base import AgentDecision, LLMProvider, TokenUsage, ToolCallRequest
from app.agents.providers.demo import DemoHeuristicProvider
from app.config import settings
from app.engine.engine import SimulationEngine
from app.engine.models import Team
from app.engine.recorder import ReplayFile, ReplayRecorder
from app.engine.scenarios import load_scenario


async def _run_demo_simulation(scenario_id: str, seed: int) -> tuple[SimulationEngine, ReplayFile]:
    scenario = load_scenario(scenario_id, settings.scenarios_dir)
    engine = SimulationEngine(scenario, mode="demo", seed=seed, hitl_gate_enabled=False)
    provider = DemoHeuristicProvider(seed=seed)
    orchestrator = AgentOrchestrator(engine, provider, agent_interval_ticks=2)
    recorder = ReplayRecorder(
        scenario_id=scenario.id,
        scenario_name=scenario.name,
        provider=provider.provider_name,
        model=provider.model_name,
        seed=seed,
    )
    recorder.record(0, engine.snapshot_event())

    while not engine.state.ended:
        engine.step_tick()
        for evt in engine.drain_events():
            recorder.record(engine.state.tick * engine.state.tick_ms, evt)
        agent_events = await orchestrator.maybe_step_agents()
        for evt in agent_events:
            recorder.record(engine.state.tick * engine.state.tick_ms, evt)

    recorder.set_winner(engine.state.winner)
    return engine, recorder.export()


@pytest.mark.asyncio
async def test_demo_simulation_is_deterministic_by_seed() -> None:
    eng1, rep1 = await _run_demo_simulation("hospital-ransomware", seed=123)
    eng2, rep2 = await _run_demo_simulation("hospital-ransomware", seed=123)

    assert eng1.state.ended is True
    assert eng1.state.winner == eng2.state.winner
    assert eng1.state.tick == eng2.state.tick
    assert eng1.state.metrics.sla_percent == eng2.state.metrics.sla_percent
    assert eng1.state.metrics.financial_loss_eur == eng2.state.metrics.financial_loss_eur
    assert len(eng1.state.mitre_observations) == len(eng2.state.mitre_observations)
    assert rep1.schema_version == "1.0"
    assert len(rep1.events) == len(rep2.events)


@pytest.mark.asyncio
async def test_fintech_demo_completes_and_saves_replay(tmp_path: Path) -> None:
    engine, replay = await _run_demo_simulation("fintech-exfiltration", seed=42)

    assert engine.state.ended is True
    assert engine.state.winner in ("red", "blue", "draw")
    assert engine.state.postmortem is not None
    assert engine.state.metrics.llm_calls_used > 0

    recorder = ReplayRecorder(
        scenario_id=replay.scenario_id,
        scenario_name=replay.scenario_name,
        seed=replay.seed,
    )
    for entry in replay.events[:5]:
        recorder.record(entry.t_ms, entry.event)
    recorder.set_winner(replay.winner)
    saved = recorder.save(tmp_path)

    loaded = ReplayFile.model_validate(json.loads(saved.read_text(encoding="utf-8")))
    assert loaded.schema_version == "1.0"
    assert loaded.scenario_id == "fintech-exfiltration"
    assert len(loaded.events) == 5


@pytest.mark.asyncio
@pytest.mark.parametrize("scenario_id", ["hospital-ransomware", "fintech-exfiltration"])
async def test_full_dry_run_produces_rich_red_blue_sequence_and_postmortem(
    scenario_id: str,
) -> None:
    engine, replay = await _run_demo_simulation(scenario_id, seed=42)

    assert engine.state.ended is True
    assert engine.state.tick >= 15
    assert engine.state.postmortem is not None
    assert 0 <= engine.state.postmortem.overall_score <= 100
    assert engine.state.postmortem.markdown_summary.startswith("# AEGIS-SOC Post-Mortem")
    assert len(engine.state.mitre_observations) >= 3

    actions = [e.event["data"] for e in replay.events if e.event.get("type") == "agent_action"]
    red_actions = [a for a in actions if a["team"] == "red"]
    blue_actions = [a for a in actions if a["team"] == "blue"]
    assert len(actions) >= 10
    assert len(red_actions) >= 4
    assert len(blue_actions) >= 4

    validated = ReplayFile.model_validate(replay.model_dump(mode="json"))
    assert validated.schema_version == "1.0"
    assert len(validated.events) >= 20


class _BadToolProvider(LLMProvider):
    provider_name = "mock"
    model_name = "bad-tool-bot"

    async def decide(self, team, observation, tool_definitions) -> AgentDecision:
        if team == Team.RED:
            calls = [
                ToolCallRequest(tool="nonexistent_tool", args={}),
                ToolCallRequest(tool="isolate_host", args={"node_id": "ad-01"}),
                ToolCallRequest(tool="scan_subnet", args={"source_node": "ghost-node"}),
            ]
        else:
            calls = [
                ToolCallRequest(tool="isolate_host", args={"node_id": "ghost-node"}),
            ]
        return AgentDecision(
            team=team,
            agent_name="BAD-BOT",
            thinking="Testing orchestrator resilience",
            summary="Attempting invalid tool calls",
            tool_calls=calls,
            usage=TokenUsage(total_tokens=10, latency_ms=1),
        )


@pytest.mark.asyncio
async def test_orchestrator_rejects_invalid_and_out_of_scope_tool_calls_gracefully() -> None:
    scenario = load_scenario("hospital-ransomware", settings.scenarios_dir)
    engine = SimulationEngine(scenario, mode="demo", seed=1)
    orch = AgentOrchestrator(engine, _BadToolProvider(), agent_interval_ticks=1)

    engine.step_tick()
    events = await orch.maybe_step_agents()
    action_events = [e["data"] for e in events if e["type"] == "agent_action"]
    assert len(action_events) == 3
    assert all(a["ok"] is False for a in action_events)
    assert engine.state.ended is False

