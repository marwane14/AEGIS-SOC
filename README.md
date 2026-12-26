<div align="center">

# AEGIS-SOC

**Real-time autonomous Red Team vs Blue Team Cyber Defense Center (SOC) simulator**

*Watch AI attackers and defenders clash over a live network topology — inspect their reasoning, trigger crises, and step in with Human-in-the-Loop overrides.*

[![CI](https://github.com/marwane14/AEGIS-SOC/actions/workflows/ci.yml/badge.svg)](https://github.com/marwane14/AEGIS-SOC/actions/workflows/ci.yml)
[![Live Demo](https://github.com/marwane14/AEGIS-SOC/actions/workflows/deploy-pages.yml/badge.svg)](https://marwane14.github.io/AEGIS-SOC/)
[![Python 3.13](https://img.shields.io/badge/Python-3.13-3776AB?logo=python&logoColor=white)](https://www.python.org/)
[![FastAPI](https://img.shields.io/badge/FastAPI-009688?logo=fastapi&logoColor=white)](https://fastapi.tiangolo.com/)
[![React 19](https://img.shields.io/badge/React_19-61DAFB?logo=react&logoColor=black)](https://react.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Ollama](https://img.shields.io/badge/Ollama-Local_AI-000000?logo=ollama&logoColor=white)](https://ollama.com/)
[![License: MIT](https://img.shields.io/badge/License-MIT-10B981.svg)](LICENSE)

<h3>
  <a href="https://marwane14.github.io/AEGIS-SOC/">🚀 Launch Live Static Demo (No Backend / No API Key)</a>
</h3>

*Runs 100% in your browser — includes **2 real Ollama `gemma4:12b` replays** (one Blue victory, one Red victory) plus a full interactive client-side Demo mode.*

</div>

---

<p align="center">
  <img src="docs/media/hero-war-room.png" alt="AEGIS-SOC Tactical Command Center — live Gemma 4 12B Fintech Exfiltration replay" width="100%" />
</p>

> [!IMPORTANT]
> **100% Virtual & Educational** — AEGIS-SOC never performs real network scans, exploits, packet crafting, or host OS commands. Every Red, Blue, and Human action strictly mutates an in-memory simulation graph.

---

## Why AEGIS-SOC?

Most LLM security demos are static chat logs. **AEGIS-SOC** stages a live, stateful Cyber Defense Center where two opposing AI agents fight over a multi-zone enterprise network under real **Security vs. Business SLA** tension:

- **Real-time animated topology** — DMZ → Internal → Restricted zones with live link states (`open`, `monitored`, `blocked`) and 6 visual node statuses (`HEALTHY`, `SCANNED`, `COMPROMISED`, `CONTAINED`, `OFFLINE`, `ENCRYPTED`).
- **Transparent AI War-Room** — inspect every agent's expandable `thinking` chain, Pydantic-validated tool calls, token/throughput telemetry, and a live 7-stage **MITRE ATT&CK Kill Chain** strip.
- **Game Master & Human-in-the-Loop (HITL)** — inject mid-run crises (`phishing_click`, `infected_usb`, `dmz_zero_day`, `ransomware_countdown`), inspect any node's logs/CVEs, execute 6 tactical overrides, or approve/reject high-impact Blue Team isolations before downtime tanks business SLA.
- **Zero-API-key accessibility** — replay real recorded LLM matches or run deterministic heuristic simulations straight in the browser, locally with FastAPI, or fully offline with local Ollama models.

<p align="center">
  <img src="docs/media/fintech-inspector-hitl.png" alt="Interactive Node Inspector and Tactical Override controls in standalone Demo mode" width="49%" />
  <img src="docs/media/postmortem-report.png" alt="Post-Mortem Debriefing modal with score, MITRE ATT&CK matrix, and key decisions" width="49%" />
</p>

---

## Architecture

```mermaid
flowchart TB
    subgraph UI["Frontend — React 19 / TypeScript / Vite / Tailwind v4"]
        HUD["Tactical Command Center HUD\n(Topology · War-Room · SIEM · HITL · Post-Mortem)"]
        Store["Zustand Simulation Store"]
        WSAdapter["WebSocketAdapter\n(Live FastAPI backend)"]
        ReplayAdapter["ReplayAdapter\n(Embedded JSON timelines)"]
        StandaloneAdapter["StandaloneDemoAdapter\n(In-browser heuristic engine)"]
        HUD <--> Store
        Store <--> WSAdapter
        Store <--> ReplayAdapter
        Store <--> StandaloneAdapter
    end

    subgraph API["Backend — FastAPI + WebSocket (Python 3.13 / uv)"]
        REST["REST API\n(/health, /scenarios, /replays, /ollama/status)"]
        WSHub["Non-blocking WS Hub\n(/ws/simulation)"]
    end

    subgraph Core["Deterministic Engine (Pure Python — 0 HTTP/LLM imports)"]
        Engine["SimulationEngine\n(Ticks · Fog of War · DEFCON · SLA · Losses)"]
        Tools["Unified Pydantic Tool Catalogue\n(15 Red / Blue / Human tools)"]
        Recorder["ReplayRecorder\n(schema_version 1.0 JSON)"]
        Engine --> Tools
        Engine --> Recorder
    end

    subgraph Agents["Multi-Agent Orchestrator & Providers"]
        Orch["AgentOrchestrator\n(Budget · Guardrail Fallback · Digest)"]
        Demo["DemoHeuristicProvider"]
        Ollama["OllamaProvider\n(Native /api/chat · gemma4:12b / qwen3.5:4b)"]
        Cloud["Gemini / OpenAI-compatible\n(Optional)"]
        Orch --> Demo
        Orch --> Ollama
        Orch --> Cloud
    end

    WSAdapter <-->|WebSocket JSON| WSHub
    WSAdapter --> REST
    WSHub <--> Engine
    Orch --> Engine
    Orch --> Tools
```

**Design invariants**:
- `backend/app/engine/` has **zero** imports from FastAPI, HTTP clients, or LLM SDKs.
- Backend Pydantic schemas and `frontend/src/types/simulation.ts` are kept strictly synchronized.
- Vite embeds `scenarios/replays/*.json` directly into `dist/replays/` with a generated `manifest.json` so GitHub Pages serves zero-backend static builds with **0 failed requests**.

---

## How It Works

### 1. Unified Pydantic Tool Calling (15 Allowlisted Tools)
Red Team agents, Blue Team agents, heuristic bots, and Human tactical overrides all execute through the **same** Pydantic v2 validated tool catalogue:

- **Red Team (8 tools)**: `scan_subnet`, `probe_service`, `exploit_vulnerability`, `harvest_credentials`, `lateral_move`, `exfiltrate_data`, `encrypt_node`, `cover_tracks` (mapped to MITRE ATT&CK `T1595`, `T1595.002`, `T1190`, `T1003`, `T1021`, `T1041`, `T1486`, `T1070`).
- **Blue Team & Human Override (7 tools)**: `inspect_node_logs`, `deploy_edr_rule`, `isolate_host`, `revoke_credentials`, `patch_service`, `restore_host`, `request_human_approval`.
- Invalid arguments, out-of-scope tools, or truncated generations trigger bounded retries (`LLM_MAX_RETRIES=2`); persistent failures or `SIM_MAX_LLM_CALLS` exhaustion safely fall back to `DemoHeuristicProvider` with a SIEM notice (`LLM-Guardrail` / `LLM-Budget`) instead of crashing the match.

### 2. Asymmetric Fog of War
Agents never see omniscient ground truth:
- **Red Team** only observes discovered hosts, revealed vulnerabilities, harvested credentials, and open adjacent links.
- **Blue Team** only sees network availability, active SIEM/EDR alerts, confirmed compromises, and business criticality. Stealthy footholds stay hidden until Blue runs `inspect_node_logs` or deploys an EDR rule.

### 3. Security vs. Business SLA Tension & HITL Gate
Blue Team cannot blindly isolate the entire enterprise. Every node carries a business criticality (`low` / `medium` / `high` / `critical`), an SLA weight, and a per-tick downtime cost (€/tick). When **HITL** is enabled, isolating a `high` or `critical` asset pauses the action into a **12-tick approval queue** where the human operator weighs containment speed against SLA loss. Dropping SLA below `35%` ends the crisis as a business-impact draw.

### 4. Single-Resident Ollama Model (VRAM Discipline)
Local live matches call Ollama's native `/api/chat` endpoint with `num_ctx=4096`, `num_predict=512`, and `keep_alive=10m` — extracting `message.thinking` separately from `message.tool_calls` and disabling `think` on token-limit retries. **Red and Blue share the exact same resident model in VRAM**, differentiated solely by system prompts, fog-of-war views, and role-scoped tool allowlists:

| Profile | Model | `num_ctx` | Est. VRAM | Role |
| :--- | :--- | :---: | :---: | :--- |
| **Primary** | `gemma4:12b` | `4096` | ~7.9 GiB | Tactical reasoning & reliable tool calling (~17.9 tok/s base) |
| **Eco Fallback** | `qwen3.5:4b` | `4096` | ~3.0 GiB | Lightweight local option (~9.2 s load time) |

---

## Built-in Scenarios & Embedded `gemma4:12b` Replays

Both replays below were recorded live against local Ollama `gemma4:12b` (single resident model confirmed via `/api/ps`) and are embedded inside the [Live Static Demo](https://marwane14.github.io/AEGIS-SOC/):

| Scenario | Win Condition | Winner | Score | SLA / Loss | LLM Turns (Fallback) | Events | MITRE Techniques |
| :--- | :--- | :---: | :---: | :---: | :---: | :---: | :--- |
| **Hospital — Ransomware via Phishing** (`hospital-ransomware.yaml`) | Encrypt `db-patients` / `backup-01` | `BLUE` | `82/100` | `100.0%` / `480 €` | `18/19` (1) | `136` | `T1003`, `T1021`, `T1190`, `T1566`, `T1595`, `T1595.002` |
| **Bank / Fintech — Web Intrusion & Exfiltration** (`fintech-exfiltration.yaml`) | Exfiltrate `db-vault` | `RED` | `28/100` | `80.0%` / `69,700 €` | `21/21` (0) | `127` | `T1003`, `T1021`, `T1041`, `T1190`, `T1595`, `T1595.002` |

---

## Quickstart (3 Commands)

### Option A — Instant Browser Demo (Zero Install)
Open **[https://marwane14.github.io/AEGIS-SOC/](https://marwane14.github.io/AEGIS-SOC/)** — explore both real `gemma4:12b` replays or launch an interactive standalone simulation immediately.

### Option B — Full Local Stack (1-Command Launch)

**Windows (PowerShell):**
```powershell
git clone https://github.com/marwane14/AEGIS-SOC.git
cd AEGIS-SOC
.\start.ps1
```
*(Optional live local AI: pull `gemma4:12b` in Ollama and run `.\start.ps1 -Provider ollama`.)*

**macOS / Linux:**
```bash
git clone https://github.com/marwane14/AEGIS-SOC.git
cd AEGIS-SOC
make setup && make dev
```

Open `http://127.0.0.1:5173`. Both `demo` and `replay` modes work out of the box with no API key or GPU.

### Option C — Docker Compose
```bash
git clone https://github.com/marwane14/AEGIS-SOC.git
cd AEGIS-SOC
docker compose up --build
```
The React UI is served at `http://localhost:5173` with Nginx proxying `/api/` and `/ws/` to FastAPI on port `8000` (and forwarding `host.docker.internal:11434` if you use host Ollama).

---

## Development & Verification

```bash
# Backend (from backend/)
uv run ruff check .
uv run pytest --cov=app/engine --cov-report=term-missing

# Frontend (from frontend/)
npm run typecheck
npm run test
npm run build
```

All checks run automatically on every push and pull request via [`.github/workflows/ci.yml`](.github/workflows/ci.yml). Static builds deploy automatically to GitHub Pages via [`.github/workflows/deploy-pages.yml`](.github/workflows/deploy-pages.yml).

---

## Repository Structure

```text
AEGIS-SOC/
├── .github/workflows/     # CI (ruff/pytest/typecheck/vitest/build) & GitHub Pages deploy
├── backend/               # Pure-Python engine, Pydantic tools, LLM providers, FastAPI & Dockerfile
├── frontend/              # React 19 + TS + Tailwind v4 HUD, standalone engine, Nginx & Dockerfile
├── scenarios/             # Declarative YAML scenarios & recorded gemma4:12b JSON replays
├── docs/                  # ARCHITECTURE.md, ROADMAP.md, STATE.md, RULES.md & 1080p media
├── start.ps1              # 1-command Windows launcher
├── Makefile               # macOS/Linux shortcuts
└── docker-compose.yml     # Full-stack containerized launch
```

## Documentation

- [Technical Architecture](docs/ARCHITECTURE.md)
- [Roadmap](docs/ROADMAP.md)
- [Live Project State](docs/STATE.md)
- [Engineering & Safety Rules](docs/RULES.md)

## License

Released under the [MIT License](LICENSE).
