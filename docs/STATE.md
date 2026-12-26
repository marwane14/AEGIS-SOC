# AEGIS-SOC — État du Projet (Mémoire vivante)

> Mis à jour à la fin de chaque jalon pour assurer une continuité parfaite entre les sessions Antigravity.

---

## Phase active
- **Phase 1 : Moteur de Simulation & Scénarios (Backend Core)** → **Terminée, auditée et poussée sur GitHub (`8d3836b`)**
- **Phase 2 : Interface SOC Tactique Temps Réel (Frontend Core)** → **Terminée, vérifiée et poussée sur GitHub**
- **Phase 3 : Orchestration Multi-Agents Ollama Live (`gemma4:12b` / `qwen3.5:4b`)** → **Terminée, vérifiée et poussée sur GitHub (`origin/main`)**
- **Prochaine étape immédiate** : Ouvrir un nouveau tchat propre pour la **Phase 4 (Mode Web Demo Standalone, Finitions & Vitrine GitHub)**.

---

## Décisions verrouillées (Phase 0)

| Sujet | Décision retenue | Justification |
| :--- | :--- | :--- |
| **Nom de code** | `AEGIS-SOC` | Renommable facilement si l'utilisateur fournit un autre nom |
| **Rôle humain** | **Double mode** : Supervision par défaut + Override tactique (HITL) optionnel | Idéal pour la vidéo de démo en mode autonome tout en offrant une vraie profondeur interactive |
| **Modèle IA local principal** | `gemma4:12b` (`num_ctx=4096`, `num_predict=512`, `keep_alive=10m`) | ~7,9 Gio VRAM (au lieu de ~12,1 Gio à 262k), ~17,9 tok/s, meilleur raisonnement et *tool calling* |
| **Modèle IA local éco** | `qwen3.5:4b` (`num_ctx=4096`) | ~3,0 Gio VRAM, chargement rapide (~9,2 s) |
| **Gestion VRAM** | **Modèle unique résident** partagé entre Red et Blue via `/api/chat` natif | Zéro thrashing VRAM entre deux tours + extraction séparée des tokens `thinking` |
| **Modes sans clé API** | `demo` (heuristique temps réel) + `replay` (JSON enregistrés de vraies parties LLM) | Testable immédiatement par n'importe quel visiteur GitHub |
| **Direction visuelle** | *Dark Tactical Command Center Premium* (`#070B14`, `#F43F5E`, `#06B6D4`, `#F59E0B`, `#10B981`) | Sobriété pro, lisibilité maximale en vidéo 1080p |
| **Cible vitrine GitHub** | **Triple accès** : vidéo Hero en tête de README + démo web statique (Replay/Demo) + lancement local complet | Impact maximal pour un visiteur sans coût d'hébergement backend |

---

## État de l'environnement local (Windows)

| Outil | Statut | Version / Détail | Remarque |
| :--- | :--- | :--- | :--- |
| **Git** | OK | `2.55.0.windows.3` | Configuré (`Marwane14`) |
| **Python** | OK | `3.13.17` | Prêt pour la Phase 1 |
| **uv** | OK | `0.12.5` | Gestionnaire Python retenu |
| **Ollama** | OK | Installé | Modèles `gemma4:12b` et `qwen3.5:4b` benchmarkés localement |
| **GitHub CLI (`gh`)** | OK | Installé | Plugin GitHub activé dans Antigravity |
| **Node.js / npm** | OK | `node v26.15.1` / `npm 11.21.3` | Ajouté au `PATH` utilisateur (`C:\Program Files\nodejs`) |
| **Docker** | Absent | Optionnel | Non requis pour le dev local |

---

## Ce qui a été livré en Phase 0
- Dépôt Git initialisé sur `main`
- Fichiers racine : `.gitignore`, `.env.example`, `LICENSE` (MIT), `AGENTS.md`, `README.md`
- Documentation de pilotage : `docs/ARCHITECTURE.md`, `docs/ROADMAP.md`, `docs/STATE.md`, `docs/RULES.md`
- Dossiers réservés : `backend/`, `frontend/`, `scenarios/`, `docs/media/`

---

## Ce qui a été livré en Phase 1 (Vérifié)
- **Projet Python `backend/`** initialisé avec `uv` (`pyproject.toml`, FastAPI, Pydantic v2, PyYAML, pytest, ruff).
- **Moteur déterministe pur Python (`backend/app/engine/`)** (0 import FastAPI/LLM vérifié par test AST) :
  - Topologies 8 nœuds, 6 statuts visuels (`HEALTHY`, `SCANNED`, `COMPROMISED`, `CONTAINED`, `OFFLINE`, `ENCRYPTED`), liens réseau, brouillard de guerre Red/Blue.
  - Tension Sécurité vs Business : DEFCON, niveau de menace (0–100), SLA (%), pertes financières (€), MTTD/MTTR, garde-fou HITL sur nœuds critiques.
  - Catalogue unifié de 15 outils Pydantic v2 (Red incluant `encrypt_node` / Blue / Humain) avec mapping MITRE ATT&CK.
  - Injections « Maître du Jeu » (`phishing_click`, `infected_usb`, `dmz_zero_day`, `ransomware_countdown`) et rapport Post-Mortem (JSON + Markdown).
  - `ReplayRecorder` versionné (`schema_version: "1.0"`).
- **2 scénarios déclaratifs** : `scenarios/hospital-ransomware.yaml` et `scenarios/fintech-exfiltration.yaml`.
- **Agents & Orchestrateur (`backend/app/agents/`)** : interface `LLMProvider`, `DemoHeuristicProvider` (0 clé API, reproductible par `seed`), `AgentOrchestrator` avec budget et télémétrie tokens.
- **API FastAPI (`backend/app/api/`)** : contrats Pydantic v2 stricts (`schemas.py`), routes `GET /api/health`, `GET /api/scenarios`, `GET /api/replays`, `GET /api/replays/{id}` et hub temps réel `WS /ws/simulation` (avec `reset`, `replay_exported`, `error`, expiration HITL `expires_at_tick` / `expired` après 12 ticks).
- **Mini-audit de robustesse validé** :
  - Dry-run complet vérifié sur `hospital-ransomware` et `fintech-exfiltration` (≥ 14 actions Red/Blue, score cohérent, Post-Mortem Markdown + Replay JSON 1.0 valides).
  - Correctifs ciblés : TTL/expiration HITL, anti-boucle `revoke_credentials` côté Blue en attente HITL, rejet propre des tool calls invalides/hors périmètre dans `AgentOrchestrator`, priorité cible interne côté Red.
- **Tests & Qualité vérifiés** : `ruff check .` (0 erreur), `pytest` (**17/17 verts**, **91 %** de couverture sur `app/engine/`).

## Ce qui a été livré en Phase 2 (Vérifié)
- **Frontend `frontend/`** : React 19, TypeScript strict, Vite 6, Tailwind CSS v4, Zustand 5, Lucide Icons, Framer Motion, Vitest 3.
- **Contrat strict & adaptateurs découplés** : `src/types/simulation.ts` aligné 1-pour-1 sur `backend/app/api/schemas.py`, `WebSocketAdapter` (Live FastAPI), `ReplayAdapter` (lecture JSON autonome avec timeline play/pause/seek/vitesse) et store centralisé `useSimulationStore`.
- **Interface *Dark Tactical Command Center Premium* 100vh** :
  - `TopCommandBar` : sélecteur de scénario, Lancer/Pause/Reprendre/Reset, vitesse (`0.5x`/`1x`/`2x`), bascule `HITL`, KPIs temps réel (DEFCON, SLA %, Menace, Pertes €, MTTD/MTTR, télémétrie LLM), menu **Maître du Jeu** (4 injections 1 clic), export/import Replay JSON et alertes sonores optionnelles.
  - `AgentWarRoom` : onglets `Tous / Red / Blue`, blocs `thinking` dépliables, appels d'outils structurés, matrice MITRE ATT&CK Kill Chain.
  - `TopologyCanvas` & `NodeInspectorDrawer` : topologie 8 nœuds alignée par zone (`ZONE DMZ`, `ZONE INTERNAL`, `ZONE RESTRICTED`), liens animés, 6 statuts visuels, inspection services/vulns/logs et 6 boutons d'Override Tactique.
  - `SiemHitlPanel` : file d'approbation HITL avec compte à rebours d'expiration + flux SIEM/EDR filtrable (`Tout / Red / Blue / Tools`).
  - `PostMortemModal` : score global, métriques finales, techniques MITRE observées, frise des décisions et export Markdown/JSON.
- **Correctifs issus de l'inspection navigateur 1080p** : dédoublonnage `evt-0001` (backend `ws.py` + store frontend), alignement automatique des nœuds dans leur zone dédiée, élargissement du sélecteur de scénario, et élargissement des cartes SVG (`188×68`, seuil 25 car.) pour afficher intégralement les 8 libellés sans troncature.
- **Vérifications finales** :
  - Backend : `ruff check .` (0 erreur), `pytest` (**17/17 verts**, couverture moteur **91 %**).
  - Frontend : `npm.cmd run typecheck` (0 erreur), `npm.cmd run test` (**4/4 verts**), `npm.cmd run build` (build `dist/` OK).
  - Inspection visuelle 1920×1080 : **0 erreur console**, WebSocket sain, toutes les interactions validées.

## Ce qui a été livré en Phase 3 (Vérifié)
- **Intégration Ollama native (`/api/chat`)** (`backend/app/agents/providers/ollama.py`, `prompts.py`, `parsing.py`) :
  - Paramètres verrouillés : `num_ctx=4096`, `num_predict=512`, `keep_alive="10m"`, `stream=False`, et partage strict du **même modèle résident** en VRAM entre Red et Blue.
  - Séparation propre de `message.thinking` et `message.tool_calls` (avec fallback `<think>...</think>` et nettoyage des jetons de contrôle Gemma 4 comme `<|channel>thought`, `<channel|>`).
  - Correctif réel découvert sur Ollama v0.40.26 : envoi explicite de `"think": false` dès le **1er retry** après `done_reason="length"` (l'omission laissait le *thinking* actif par défaut), réduisant fortement fallbacks (**5/15 → 1/19**) et latence des retries.
  - Télémétrie `avg_tokens_per_sec` calculée uniquement sur la **génération** (`eval_count / eval_duration` côté Ollama via `TokenUsage.generation_ms`, tokens de sortie / latence côté cloud) au lieu d'inclure `prompt_eval_count`.
  - Sonde de disponibilité `check_ollama_status` exposée via `GET /api/providers/ollama/status`.
- **Providers cloud optionnels & Factory** (`gemini.py`, `openai_compat.py`, `factory.py`) :
  - `GeminiProvider` (clé via en-tête `x-goog-api-key`) et `OpenAICompatibleProvider` (`Authorization: Bearer`), tous deux avec masquage automatique des secrets dans les erreurs (`sanitize_error_message`) et 0 import FastAPI.
  - `httpx>=0.28.0` déplacé dans les dépendances principales (`backend/pyproject.toml`), nouvelles variables `OLLAMA_TIMEOUT_SECONDS=60.0` et `LLM_MAX_RETRIES=2` synchronisées dans `config.py` et `.env.example`.
  - Docstrings tactiques ajoutées aux 15 schémas `*Args` et génération de schémas JSON compacts dans `backend/app/engine/tools.py`.
- **Robustesse anti-crash & WebSocket non bloquant** (`orchestrator.py`, `engine.py`, `ws.py`) :
  - `AgentOrchestrator` découpé en `prepare_turn` / `decide_for_turn` / `execute_prepared_decision`, suivi `recent_actions` (5 dernières actions par équipe), fallback heuristique sécurisé (`LLM-Guardrail`) en cas de timeout/crash/JSON invalide, et coupe-circuit budget `SIM_MAX_LLM_CALLS` (`LLM-Budget`).
  - `ws.py` libère `self._lock` pendant `await decide_for_turn(...)` : `pause`, `human_action` et `approval_decision` restent immédiatement réactifs même pendant une inférence LLM lente.
- **Synchronisation Frontend & HUD** (`types/simulation.ts`, `useSimulationStore.ts`, `TopCommandBar.tsx`, `App.tsx`, `docs/ARCHITECTURE.md`) :
  - Sélecteur Mode/Modèle (`Demo · Heuristique`, `Ollama · gemma4:12b`, `Ollama · qwen3.5:4b`, `Gemini · Cloud`, `OpenAI · Compat`) avec témoin vert Ollama en ligne.
  - Menu **Replays** (lecture en 1 clic des replays serveur + import `.json`) et affichage `avg_tokens_per_sec` dans le badge LLM.
- **Tests en conditions réelles Ollama** :
  - `gemma4:12b` (partie complète `hospital-ransomware`, 60 ticks) : **18/19 tours LLM réels** (1 seul fallback), victoire **`BLUE`**, SLA final **`100,0 %`**, pertes **`480 €`**, MTTD/MTTR **`3,75 s / 9,0 s`**, **136 événements** enregistrés dans `scenarios/replays/replay-hospital-ransomware-ollama-gemma4.json` (modèle unique résident confirmé via `/api/ps=['gemma4:12b']`).
  - `qwen3.5:4b` (smoke test 2 tours séquentiel) : Red `15,77 s` (`scan_subnet`, `ok=True`), Blue `3,13 s` (`inspect_node_logs`, `ok=True`), ~`3,0 Gio` VRAM (`size_vram_mb=3047`).
- **Vérifications finales** :
  - Backend : `ruff check .` (0 erreur), `pytest` (**28/28 verts**, couverture moteur **91 %**).
  - Frontend : `npm.cmd run typecheck` (0 erreur), `npm.cmd run test` (**5/5 verts**), `npm.cmd run build` (build `dist/` OK).
  - Inspection visuelle 1920×1080 : **0 erreur console**, barre supérieure sur 1 seule ligne, témoin Ollama vert, lecture du replay réel `gemma4:12b` (`136/136`) avec blocs `thinking` réels et modale `Débriefing Post-Mortem` (`BLUE TEAM`, `82/100`, SLA `100.0%`).

## Points ouverts / Prérequis avant suite
1. Lancement de la **Phase 4** dans un nouveau tchat propre : mode Web Demo 100 % statique, CI GitHub Actions, script de lancement 1 commande et vidéo Hero pour le `README.md`.
