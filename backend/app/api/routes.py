"""REST API routes for health, scenarios, and recorded replays."""

from __future__ import annotations

import json

from fastapi import APIRouter, HTTPException
from pydantic import ValidationError

from app.agents.providers.ollama import check_ollama_status
from app.api.schemas import (
    HealthResponse,
    OllamaStatusResponse,
    ReplaysResponse,
    ReplaySummary,
    ScenariosResponse,
    ScenarioSummary,
)
from app.config import settings
from app.engine.recorder import ReplayFile
from app.engine.scenarios import list_scenarios

router = APIRouter(prefix="/api", tags=["aegis-soc"])


@router.get("/health", response_model=HealthResponse)
async def get_health() -> HealthResponse:
    scenarios = list_scenarios(settings.scenarios_dir)
    return HealthResponse(
        default_provider=settings.llm_provider,
        ollama_model=settings.ollama_model,
        scenarios_available=len(scenarios),
    )


@router.get("/providers/ollama/status", response_model=OllamaStatusResponse)
async def get_ollama_status() -> OllamaStatusResponse:
    status = await check_ollama_status(settings.ollama_base_url, settings.ollama_model)
    return OllamaStatusResponse.model_validate(status)


@router.get("/scenarios", response_model=ScenariosResponse)
async def get_scenarios() -> ScenariosResponse:
    items = [ScenarioSummary.model_validate(s) for s in list_scenarios(settings.scenarios_dir)]
    return ScenariosResponse(scenarios=items)


@router.get("/replays", response_model=ReplaysResponse)
async def get_replays() -> ReplaysResponse:
    replays_dir = settings.replays_dir
    if not replays_dir.exists():
        return ReplaysResponse(replays=[])

    items: list[ReplaySummary] = []
    for path in sorted(replays_dir.glob("*.json"), reverse=True):
        try:
            payload = json.loads(path.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError):
            continue
        items.append(
            ReplaySummary(
                id=payload.get("id", path.stem),
                scenario_id=payload.get("scenario_id"),
                scenario_name=payload.get("scenario_name"),
                provider=payload.get("provider"),
                model=payload.get("model"),
                winner=payload.get("winner"),
                created_at=payload.get("created_at"),
                event_count=len(payload.get("events", [])),
            )
        )
    return ReplaysResponse(replays=items)


@router.get("/replays/{replay_id}", response_model=ReplayFile)
async def get_replay_by_id(replay_id: str) -> ReplayFile:
    safe_id = replay_id.replace("/", "").replace("\\", "").replace("..", "")
    target = settings.replays_dir / f"{safe_id}.json"
    if not target.exists():
        raise HTTPException(status_code=404, detail=f"Replay '{safe_id}' not found")
    try:
        payload = json.loads(target.read_text(encoding="utf-8"))
        return ReplayFile.model_validate(payload)
    except (OSError, json.JSONDecodeError, ValidationError) as exc:
        raise HTTPException(status_code=422, detail=f"Invalid replay file: {exc}") from exc
