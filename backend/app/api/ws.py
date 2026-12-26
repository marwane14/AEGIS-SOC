"""Real-time WebSocket hub for AEGIS-SOC simulations (/ws/simulation)."""

from __future__ import annotations

import asyncio
import contextlib
from typing import Any

from fastapi import APIRouter, WebSocket, WebSocketDisconnect
from pydantic import ValidationError

from app.agents.orchestrator import AgentOrchestrator
from app.agents.providers.base import LLMProvider
from app.agents.providers.demo import DemoHeuristicProvider
from app.agents.providers.factory import create_provider
from app.api.schemas import (
    CLIENT_COMMAND_ADAPTER,
    ApprovalDecisionCommand,
    ErrorData,
    ErrorEvent,
    ExportReplayCommand,
    HumanActionCommand,
    InjectEventCommand,
    PauseCommand,
    ReplayExportedData,
    ReplayExportedEvent,
    ResetCommand,
    ResumeCommand,
    SetHitlGateCommand,
    SetSpeedCommand,
    StartCommand,
)
from app.config import settings
from app.engine.engine import SimulationEngine
from app.engine.models import Team
from app.engine.recorder import ReplayRecorder
from app.engine.scenarios import load_scenario

ws_router = APIRouter()


class SimulationSession:
    """Manages one active WebSocket simulation, its tick loop, and replay recorder."""

    def __init__(self, websocket: WebSocket) -> None:
        self.ws = websocket
        self.engine: SimulationEngine | None = None
        self.provider: LLMProvider | None = None
        self.orchestrator: AgentOrchestrator | None = None
        self.recorder: ReplayRecorder | None = None
        self._last_start: StartCommand | None = None
        self._loop_task: asyncio.Task[None] | None = None
        self._lock = asyncio.Lock()

    async def send_error(self, message: str) -> None:
        event = ErrorEvent(data=ErrorData(message=message))
        await self.ws.send_json(event.model_dump(mode="json"))

    async def send_and_record(self, event: dict[str, Any]) -> None:
        if self.recorder is not None and self.engine is not None:
            t_ms = self.engine.state.tick * self.engine.state.tick_ms
            self.recorder.record(t_ms, event)
            if event.get("type") == "simulation_ended":
                self.recorder.set_winner(self.engine.state.winner)
        await self.ws.send_json(event)

    async def close_provider(self) -> None:
        if self.provider is not None:
            with contextlib.suppress(Exception):
                await self.provider.aclose()
            self.provider = None

    async def start(self, cmd: StartCommand) -> None:
        await self.stop_loop()
        await self.close_provider()

        tick_ms = cmd.tick_ms if cmd.tick_ms is not None else settings.sim_tick_ms
        agent_interval = (
            cmd.agent_interval_ticks
            if cmd.agent_interval_ticks is not None
            else settings.sim_agent_interval_ticks
        )

        try:
            scenario = load_scenario(cmd.scenario_id, settings.scenarios_dir)
        except (FileNotFoundError, ValueError) as exc:
            await self.send_error(str(exc))
            return

        try:
            provider = create_provider(
                cmd.mode, cmd.seed, settings, model_override=cmd.model
            )
        except ValueError as exc:
            await self.send_error(str(exc))
            return

        self._last_start = cmd.model_copy(deep=True)
        self.provider = provider
        fallback_provider = (
            DemoHeuristicProvider(seed=cmd.seed) if cmd.mode != "demo" else None
        )

        self.engine = SimulationEngine(
            scenario=scenario,
            mode=cmd.mode,
            seed=cmd.seed,
            tick_ms=max(20, tick_ms),
            max_llm_calls=settings.sim_max_llm_calls,
            hitl_gate_enabled=cmd.hitl_gate_enabled,
        )
        self.orchestrator = AgentOrchestrator(
            engine=self.engine,
            provider=provider,
            agent_interval_ticks=max(1, agent_interval),
            fallback_provider=fallback_provider,
        )
        self.recorder = ReplayRecorder(
            scenario_id=scenario.id,
            scenario_name=scenario.name,
            provider=provider.provider_name,
            model=provider.model_name,
            seed=cmd.seed,
        )

        await self.send_and_record(self.engine.snapshot_event())
        # Initial boot SIEM logs are already embedded inside state_snapshot
        self.engine.drain_events()

        self._loop_task = asyncio.create_task(self._run_loop())

    async def _run_loop(self) -> None:
        try:
            while self.engine is not None and not self.engine.state.ended:
                sleep_s = (self.engine.state.tick_ms / 1000.0) / max(0.25, self.engine.state.speed)
                await asyncio.sleep(sleep_s)

                turn = None
                current_engine: SimulationEngine | None = None
                current_orch: AgentOrchestrator | None = None
                async with self._lock:
                    if self.engine is None or self.engine.state.ended or self.engine.state.paused:
                        continue
                    self.engine.step_tick()
                    for evt in self.engine.drain_events():
                        await self.send_and_record(evt)
                    if self.orchestrator is not None and not self.engine.state.ended:
                        turn = self.orchestrator.prepare_turn()
                        current_engine = self.engine
                        current_orch = self.orchestrator

                # Perform potentially slow LLM inference OUTSIDE self._lock so Pause,
                # HITL approvals, and Human overrides stay responsive immediately.
                if turn is not None and current_orch is not None:
                    outcome = await current_orch.decide_for_turn(turn)
                    async with self._lock:
                        if (
                            self.engine is current_engine
                            and self.engine is not None
                            and not self.engine.state.ended
                        ):
                            agent_events = current_orch.execute_prepared_decision(turn, outcome)
                            for evt in agent_events:
                                await self.send_and_record(evt)
        except asyncio.CancelledError:
            return

    async def handle_command(self, raw_payload: dict[str, Any]) -> None:
        try:
            cmd = CLIENT_COMMAND_ADAPTER.validate_python(raw_payload)
        except ValidationError as exc:
            await self.send_error(f"Invalid command payload: {exc.errors()[0]['msg']}")
            return

        if isinstance(cmd, StartCommand):
            await self.start(cmd)
            return

        if isinstance(cmd, ResetCommand):
            if self._last_start is None:
                await self.send_error("No previous simulation to reset. Send 'start' first.")
                return
            await self.start(self._last_start)
            return

        if self.engine is None:
            await self.send_error("No active simulation. Send 'start' first.")
            return

        async with self._lock:
            if isinstance(cmd, PauseCommand):
                self.engine.state.paused = True
                await self.send_and_record(self.engine.snapshot_event())

            elif isinstance(cmd, ResumeCommand):
                self.engine.state.paused = False
                await self.send_and_record(self.engine.snapshot_event())

            elif isinstance(cmd, SetSpeedCommand):
                self.engine.state.speed = cmd.speed
                await self.send_and_record(self.engine.snapshot_event())

            elif isinstance(cmd, SetHitlGateCommand):
                self.engine.state.hitl_gate_enabled = cmd.enabled
                await self.send_and_record(self.engine.snapshot_event())

            elif isinstance(cmd, HumanActionCommand):
                try:
                    self.engine.execute_tool(Team.HUMAN, cmd.tool, cmd.args, bypass_hitl=True)
                    for evt in self.engine.drain_events():
                        await self.send_and_record(evt)
                except (PermissionError, ValueError, ValidationError) as exc:
                    await self.send_error(str(exc))

            elif isinstance(cmd, ApprovalDecisionCommand):
                self.engine.resolve_approval(cmd.request_id, cmd.approved)
                for evt in self.engine.drain_events():
                    await self.send_and_record(evt)

            elif isinstance(cmd, InjectEventCommand):
                self.engine.inject_crisis_event(cmd.event_type, cmd.target_node)
                for evt in self.engine.drain_events():
                    await self.send_and_record(evt)

            elif isinstance(cmd, ExportReplayCommand) and self.recorder is not None:
                self.recorder.set_winner(self.engine.state.winner)
                saved_path = self.recorder.save(settings.replays_dir)
                replay = self.recorder.export()
                exported = ReplayExportedEvent(
                    data=ReplayExportedData(
                        id=replay.id,
                        filename=saved_path.name,
                        replay=replay,
                    )
                )
                await self.ws.send_json(exported.model_dump(mode="json"))

    async def stop_loop(self) -> None:
        if self._loop_task is not None:
            self._loop_task.cancel()
            with contextlib.suppress(asyncio.CancelledError):
                await self._loop_task
            self._loop_task = None


@ws_router.websocket("/ws/simulation")
async def simulation_websocket(websocket: WebSocket) -> None:
    await websocket.accept()
    session = SimulationSession(websocket)
    try:
        while True:
            payload = await websocket.receive_json()
            if isinstance(payload, dict):
                await session.handle_command(payload)
            else:
                await session.send_error("WebSocket message must be a JSON object.")
    except WebSocketDisconnect:
        pass
    finally:
        await session.stop_loop()
        await session.close_provider()
