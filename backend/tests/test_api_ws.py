"""Integration tests for FastAPI REST endpoints and /ws/simulation WebSocket hub."""

from __future__ import annotations

import asyncio
import time
from pathlib import Path

from fastapi.testclient import TestClient

from app.agents.providers.demo import DemoHeuristicProvider
from app.api.schemas import HealthResponse, ReplaysResponse, ScenariosResponse
from app.config import settings
from app.engine.recorder import ReplayFile
from app.main import app


def test_rest_health_and_scenarios() -> None:
    client = TestClient(app)

    health = client.get("/api/health")
    assert health.status_code == 200
    body = HealthResponse.model_validate(health.json())
    assert body.status == "ok"
    assert body.scenarios_available >= 2

    scenarios = client.get("/api/scenarios")
    assert scenarios.status_code == 200
    parsed_scenarios = ScenariosResponse.model_validate(scenarios.json())
    ids = {s.id for s in parsed_scenarios.scenarios}
    assert "hospital-ransomware" in ids
    assert "fintech-exfiltration" in ids

    missing = client.get("/api/replays/nonexistent-replay-id")
    assert missing.status_code == 404


def test_websocket_full_lifecycle_and_replay_export(tmp_path: Path, monkeypatch) -> None:
    monkeypatch.setattr(settings, "replays_dir", tmp_path)
    client = TestClient(app)

    with client.websocket_connect("/ws/simulation") as ws:
        ws.send_json(
            {
                "type": "start",
                "scenario_id": "hospital-ransomware",
                "mode": "demo",
                "seed": 42,
                "tick_ms": 30,
                "agent_interval_ticks": 1,
            }
        )
        first = ws.receive_json()
        assert first["type"] == "state_snapshot"
        assert first["data"]["scenario_id"] == "hospital-ransomware"

        # Pause, inject crisis event, run human override, export replay
        ws.send_json({"type": "pause"})
        ws.send_json(
            {
                "type": "inject_event",
                "event_type": "dmz_zero_day",
                "target_node": "web-portal",
            }
        )
        ws.send_json(
            {
                "type": "human_action",
                "tool": "inspect_node_logs",
                "args": {"node_id": "ws-reception"},
            }
        )
        ws.send_json({"type": "export_replay"})

        exported_id: str | None = None
        for _ in range(30):
            msg = ws.receive_json()
            if msg["type"] == "replay_exported":
                exported_id = msg["data"]["id"]
                assert msg["data"]["replay"]["schema_version"] == "1.0"
                break
        assert exported_id is not None

    # Verify exported replay is accessible via REST API
    replays_res = ReplaysResponse.model_validate(client.get("/api/replays").json())
    assert any(r.id == exported_id for r in replays_res.replays)

    replay_detail = client.get(f"/api/replays/{exported_id}")
    assert replay_detail.status_code == 200
    parsed_replay = ReplayFile.model_validate(replay_detail.json())
    assert parsed_replay.scenario_id == "hospital-ransomware"


def test_websocket_pause_resume_speed_reset_and_invalid_commands() -> None:
    client = TestClient(app)

    def _receive_until(ws, expected_type: str, max_msgs: int = 30) -> dict:
        for _ in range(max_msgs):
            msg = ws.receive_json()
            if msg["type"] == expected_type:
                return msg
        raise AssertionError(f"Did not receive event '{expected_type}' within {max_msgs} messages")

    with client.websocket_connect("/ws/simulation") as ws:
        ws.send_json(
            {
                "type": "start",
                "scenario_id": "fintech-exfiltration",
                "mode": "demo",
                "seed": 9,
                "tick_ms": 500,
            }
        )
        snap = _receive_until(ws, "state_snapshot")
        assert snap["data"]["scenario_id"] == "fintech-exfiltration"
        assert snap["data"]["tick"] == 0

        ws.send_json({"type": "pause"})
        paused = _receive_until(ws, "state_snapshot")
        assert paused["data"]["paused"] is True

        ws.send_json({"type": "set_speed", "speed": 2.0})
        sped = _receive_until(ws, "state_snapshot")
        assert sped["data"]["speed"] == 2.0

        ws.send_json({"type": "set_hitl_gate", "enabled": False})
        gate = _receive_until(ws, "state_snapshot")
        assert gate["data"]["hitl_gate_enabled"] is False

        ws.send_json({"type": "resume"})
        resumed = _receive_until(ws, "state_snapshot")
        assert resumed["data"]["paused"] is False

        # Invalid command & invalid human tool emit typed error without closing socket
        ws.send_json({"type": "totally_unknown_cmd"})
        err1 = _receive_until(ws, "error")
        assert "Invalid command payload" in err1["data"]["message"]

        ws.send_json({"type": "human_action", "tool": "exfiltrate_data", "args": {}})
        err2 = _receive_until(ws, "error")
        assert "not allowed" in err2["data"]["message"]

        # Reset returns cleanly to tick 0 with a fresh state_snapshot
        ws.send_json({"type": "reset"})
        reset_snap = _receive_until(ws, "state_snapshot")
        assert reset_snap["data"]["tick"] == 0
        assert reset_snap["data"]["paused"] is False
        assert reset_snap["data"]["scenario_id"] == "fintech-exfiltration"


def test_websocket_remains_responsive_during_slow_llm_inference(monkeypatch) -> None:
    class _SlowProvider(DemoHeuristicProvider):
        provider_name = "slow-mock"
        model_name = "slow-v1"

        async def decide(self, team, observation, tool_definitions):
            await asyncio.sleep(0.35)
            return await super().decide(team, observation, tool_definitions)

    monkeypatch.setattr(
        "app.api.ws.create_provider",
        lambda mode, seed, cfg, model_override=None: _SlowProvider(seed=seed),
    )

    client = TestClient(app)
    with client.websocket_connect("/ws/simulation") as ws:
        ws.send_json(
            {
                "type": "start",
                "scenario_id": "hospital-ransomware",
                "mode": "ollama",
                "model": "gemma4:12b",
                "seed": 42,
                "tick_ms": 25,
                "agent_interval_ticks": 1,
            }
        )
        snap = ws.receive_json()
        assert snap["type"] == "state_snapshot"

        # Wait briefly so tick 1 triggers the slow provider call
        time.sleep(0.08)
        t0 = time.perf_counter()
        ws.send_json({"type": "pause"})
        ws.send_json(
            {
                "type": "human_action",
                "tool": "inspect_node_logs",
                "args": {"node_id": "ws-reception"},
            }
        )

        saw_paused = False
        saw_human_action = False
        for _ in range(30):
            msg = ws.receive_json()
            if msg["type"] == "state_snapshot" and msg["data"]["paused"] is True:
                saw_paused = True
            if msg["type"] == "agent_action" and msg["data"]["team"] == "human":
                saw_human_action = True
            if saw_paused and saw_human_action:
                break
        elapsed = time.perf_counter() - t0
        assert saw_paused is True
        assert saw_human_action is True
        assert elapsed < 0.30

