# AEGIS-SOC — Agent Guidelines

Operational contract loaded automatically at the start of every Antigravity session.

## Project Identity & Safety Invariant
- **AEGIS-SOC** is an interactive, real-time Cyber Defense Center (SOC) simulator staging autonomous **Red Team vs Blue Team** AI agents with conflicting objectives and optional Human-in-the-Loop control.
- **STRICT SAFETY BOUNDARY**: This project is 100% virtual and educational. NEVER execute real network scans, real exploits, packet crafting, or host OS penetration commands. Every Red/Blue/Human action MUST mutate only the in-memory simulation graph.

## Repository Layout
- `backend/` — Python 3.13 + FastAPI + Pydantic v2 + `uv` (simulation engine, tool catalogue, LLM adapters, REST/WebSocket API, `pytest`).
- `frontend/` — React 19 + TypeScript + Vite + Tailwind CSS + Zustand (tactical dark HUD, animated topology, SIEM feed, `vitest`).
- `scenarios/` — Declarative YAML/JSON crisis scenarios and recorded Replay JSON files.
- `docs/` — Living governance & architecture docs (`ARCHITECTURE.md`, `ROADMAP.md`, `STATE.md`, `RULES.md`).

## Mandatory Session Startup
Before making architectural or code changes, read:
1. `docs/STATE.md` (current phase, verified status, open blockers)
2. `docs/ROADMAP.md` (active milestone and acceptance criteria)
3. `docs/ARCHITECTURE.md` (data models, tools, WebSocket contract)

## Core Architectural Invariants
1. **Single Source of Truth**: The backend simulation engine (`backend/app/engine/`) owns all state and has zero imports from FastAPI or LLM providers.
2. **Unified Tool Interface**: Red Team agents, Blue Team agents, Demo heuristics, and Human tactical overrides MUST execute through the same Pydantic-validated tool catalogue.
3. **Single Resident Ollama Model (VRAM Rule)**: Local live runs use `OLLAMA_MODEL` (`gemma4:12b` primary, `qwen3.5:4b` eco fallback) via Ollama native `/api/chat` with `num_ctx=4096`, `num_predict=512`, `keep_alive=10m`. Never load two different local models concurrently; differentiate Red and Blue strictly via system prompts and role-scoped tool allowlists.
4. **Strict Contract Sync**: Any change to backend WebSocket events or REST schemas MUST update `frontend` TypeScript types and `docs/ARCHITECTURE.md` in the same change.
5. **Zero-API-Key Guarantee**: `demo` (heuristic agents) and `replay` (recorded JSON runs) modes MUST always work out of the box without any API key or GPU.
6. **Secret Hygiene**: Never commit `.env`, never hardcode or log API keys, and keep `.env.example` in sync with configuration variables.
7. **Windows PowerShell Note**: Local shell is Windows PowerShell 5.1 (do not use `&&` chaining; use `;` and check `$LASTEXITCODE`).

## Verification Before Closing Any Milestone
- Backend (from `backend/`): `uv run ruff check .` and `uv run pytest`
- Frontend (from `frontend/`): `npm run typecheck`, `npm run test`, and `npm run build`
- Visual UI check: inspect live app in the built-in browser / Chrome DevTools for console errors, WebSocket health, and layout polish at 1080p.
- Governance update: update `docs/STATE.md` with completed work, test results, and next step.
