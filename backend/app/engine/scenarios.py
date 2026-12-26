"""Declarative YAML scenario loader and registry."""

from __future__ import annotations

from pathlib import Path

import yaml

from app.engine.models import ScenarioConfig


def load_scenario(scenario_id: str, scenarios_dir: Path) -> ScenarioConfig:
    """Load and validate a single scenario YAML file by its ID."""
    candidate = scenarios_dir / f"{scenario_id}.yaml"
    if not candidate.exists():
        candidate = scenarios_dir / f"{scenario_id}.yml"
    if not candidate.exists():
        raise FileNotFoundError(f"Scenario '{scenario_id}' not found in {scenarios_dir}")

    raw = yaml.safe_load(candidate.read_text(encoding="utf-8"))
    if not isinstance(raw, dict):
        raise ValueError(f"Scenario file '{candidate.name}' must contain a YAML mapping")
    return ScenarioConfig.model_validate(raw)


def list_scenarios(scenarios_dir: Path) -> list[dict[str, object]]:
    """Return lightweight metadata for all valid YAML scenarios in scenarios_dir."""
    if not scenarios_dir.exists():
        return []

    results: list[dict[str, object]] = []
    for path in sorted(scenarios_dir.glob("*.yaml")):
        raw = yaml.safe_load(path.read_text(encoding="utf-8"))
        if not isinstance(raw, dict):
            continue
        cfg = ScenarioConfig.model_validate(raw)
        results.append(
            {
                "id": cfg.id,
                "name": cfg.name,
                "sector": cfg.sector,
                "description": cfg.description,
                "difficulty": cfg.difficulty,
                "node_count": len(cfg.nodes),
                "max_ticks": cfg.max_ticks,
                "win_condition": cfg.win_condition.value,
            }
        )
    return results
