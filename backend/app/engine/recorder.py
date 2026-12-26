"""Versioned JSON Replay Recorder (schema_version 1.0)."""

from __future__ import annotations

from datetime import UTC, datetime
from pathlib import Path
from typing import Any, Literal

from pydantic import BaseModel, Field


class ReplayEventEntry(BaseModel):
    t_ms: int = Field(ge=0)
    event: dict[str, Any]


class ReplayFile(BaseModel):
    schema_version: Literal["1.0"] = "1.0"
    id: str
    created_at: str
    scenario_id: str
    scenario_name: str
    provider: str
    model: str
    seed: int
    winner: Literal["red", "blue", "draw"] | None = None
    events: list[ReplayEventEntry] = Field(default_factory=list)


class ReplayRecorder:
    """Captures WebSocket-compatible events with monotonic simulated timestamps."""

    def __init__(
        self,
        scenario_id: str,
        scenario_name: str,
        provider: str = "demo",
        model: str = "heuristic-v1",
        seed: int = 42,
    ) -> None:
        stamp = datetime.now(UTC).strftime("%Y%m%d-%H%M%S")
        self._replay = ReplayFile(
            id=f"replay-{scenario_id}-{provider}-{stamp}",
            created_at=datetime.now(UTC).isoformat(),
            scenario_id=scenario_id,
            scenario_name=scenario_name,
            provider=provider,
            model=model,
            seed=seed,
        )

    @property
    def replay_id(self) -> str:
        return self._replay.id

    def record(self, t_ms: int, event: dict[str, Any]) -> None:
        self._replay.events.append(ReplayEventEntry(t_ms=max(0, t_ms), event=event))

    def set_winner(self, winner: Literal["red", "blue", "draw"] | None) -> None:
        self._replay.winner = winner

    def export(self) -> ReplayFile:
        return self._replay.model_copy(deep=True)

    def save(self, replays_dir: Path) -> Path:
        replays_dir.mkdir(parents=True, exist_ok=True)
        target = replays_dir / f"{self._replay.id}.json"
        target.write_text(self._replay.model_dump_json(indent=2), encoding="utf-8")
        return target
