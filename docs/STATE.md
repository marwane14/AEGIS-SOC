# AEGIS-SOC — État du Projet (Mémoire vivante)

> Mis à jour à la fin de chaque jalon pour assurer une continuité parfaite entre les sessions Antigravity.

---

## Phase active
- **Phase 1 : Moteur de Simulation & Scénarios (Backend Core)** → **Terminée, auditée et poussée sur GitHub (`8d3836b`)**
- **Phase 2 : Interface SOC Tactique Temps Réel (Frontend Core)** → **Terminée, vérifiée et poussée sur GitHub**
- **Phase 3 : Orchestration Multi-Agents Ollama Live (`gemma4:12b` / `qwen3.5:4b`)** → **Terminée, vérifiée et poussée sur GitHub (`origin/main`)**
- **Phase 4 : Mode Web Demo Standalone, CI/CD, Launchers & Vitrine GitHub** → **Terminée, vérifiée et poussée sur GitHub (`origin/main`)**
- **Phase 5 : Refonte UI "Canvas-First" & Animations Tactiques** → **Terminée, vérifiée et poussée sur GitHub (`origin/main`)**
- **Prochaine étape immédiate** : Vérifier le pipeline CI et le déploiement automatique GitHub Pages sur `https://marwane14.github.io/AEGIS-SOC/`.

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

## Ce qui a été livré en Phase 4 (Vérifié)
- **2e Replay Live Ollama (`gemma4:12b`)** sur `fintech-exfiltration.yaml` (`agent_interval_ticks=2`, `temperature=0.35`) :
  - **21/21 tours LLM réels** (**0 fallback**), modèle unique résident confirmé via `/api/ps=['gemma4:12b']`.
  - Victoire **`RED`** (*data exfiltration* sur `db-vault`), score **`28/100`**, `DEFCON 1`, menace **`100/100`**, SLA final **`80,0 %`**, pertes **`69 700 €`**, MTTD/MTTR **`1,67 s / 7,0 s`**, **`61 124` tokens**, **`62,3 t/s`**, **6 techniques MITRE ATT&CK** (`T1003`, `T1021`, `T1041`, `T1190`, `T1595`, `T1595.002`).
  - **127 événements** enregistrés et validés (`ReplayFile` v1.0) dans `scenarios/replays/replay-fintech-exfiltration-ollama-gemma4.json`.
  - Récapitulatif des 2 replays embarqués : `hospital-ransomware` (**`BLUE WIN`**, `82/100`, 136 evt, 18/19 LLM) + `fintech-exfiltration` (**`RED WIN`**, `28/100`, 127 evt, 21/21 LLM).
- **Mode Démo Statique 100 % autonome (GitHub Pages)** :
  - `frontend/vite.config.ts` : plugin `embedReplaysPlugin` embarquant automatiquement les 2 replays dans `dist/replays/` + `manifest.json` (et les servant aussi en dev) + `base` configurable via `VITE_BASE_PATH`.
  - `frontend/src/standalone/scenarios.ts` & `StandaloneEngine.ts` + `frontend/src/adapters/StandaloneDemoAdapter.ts` : port déterministe côté client des 2 scénarios, des 15 outils, du brouillard de guerre, des 4 injections Maître du Jeu, du garde-fou HITL (TTL 12 ticks), du Post-Mortem et de l'export Replay JSON v1.0.
  - `useSimulationStore.ts` : détection propre `isStandaloneBuild()`, zéro appel `/api/*` ni WebSocket en mode statique, sélection directe dans l'écran d'accueil des 2 replays `gemma4:12b` (`BLUE WIN` / `RED WIN`), mode `Demo · Autonome` actif par défaut avec options locales/cloud clairement marquées `(Local requis)`.
  - Polish UI : `TopCommandBar` sécurisé sur 1 ligne (`56px` à 1920×1080, `whitespace-nowrap shrink-0`), libellés MITRE compacts (`Lat.`, `Evas.`) lisibles sans troncature.
- **CI/CD GitHub Actions, Launchers 1-commande & Docker Compose** :
  - `.github/workflows/ci.yml` (`ruff`, `pytest --cov=app/engine`, `typecheck`, `vitest`, `build`, vérification des replays dans `dist/replays/`).
  - `.github/workflows/deploy-pages.yml` (`VITE_STANDALONE=true`, `VITE_BASE_PATH="/${{ github.event.repository.name }}/"`, `.nojekyll`, déploiement GitHub Pages).
  - `start.ps1` (Windows PowerShell 5.1+, validé au parser), `Makefile` (macOS/Linux), `.dockerignore`, `backend/Dockerfile`, `frontend/Dockerfile`, `frontend/nginx.conf`, `docker-compose.yml`.
- **README.md vitrine pro (anglais) & captures 1080p** :
  - `README.md` réécrit en anglais avec badges CI/Live Demo, CTA GitHub Pages, diagramme Mermaid, section *How It Works*, benchmarks Ollama, tableau des 2 replays `gemma4:12b`, Quickstart en 3 commandes.
  - 3 captures générées via le navigateur intégré dans `docs/media/` : `hero-war-room.png` (1920×1080, replay `fintech` à `121/127`, `TopCommandBar` 1 ligne, `thinking` Gemma 4 visible), `postmortem-report.png` (1920×1080, `Débriefing Post-Mortem` `BLUE TEAM 82/100`), `fintech-inspector-hitl.png` (mode `STATIC DEMO`, injection `Zero-Day DMZ`, `NodeInspectorDrawer` + override `Règle EDR`).
- **Vérifications finales** :
  - Backend : `uv run ruff check .` (0 erreur), `uv run pytest --cov=app/engine` (**28/28 verts**, couverture moteur **91 %**).
  - Frontend : `npm run typecheck` (0 erreur), `npm run test` (**4 fichiers, 8/8 verts** dont 3 nouveaux tests `StandaloneDemoAdapter`), `npm run build` OK (`dist/replays/` vérifié : `manifest.json` + 2 replays).
  - Syntaxe YAML (`ci.yml`, `deploy-pages.yml`, `docker-compose.yml`) et PowerShell (`start.ps1`) validée.
  - Inspection visuelle `vite preview` (sans backend) : **0 erreur console**, **0 requête réseau échouée**, lecture des 2 replays `gemma4:12b` + mode Demo interactif + injection de crise + Override Tactique vérifiés.

## Ce qui a été livré en Phase 5 (Vérifié)
- **Refonte UI complète "Canvas-First" (`100vw × 100vh`)** sans aucune modification du backend, des contrats WebSocket, de `StandaloneEngine.ts` ni des fichiers Replay :
  - **Scène plein écran 16:9 aérée** (`TopologyCanvas.tsx`, `utils/topologyLayout.ts`) : 3 zones espacées (`DMZ`, `INTERNAL`, `RESTRICTED`), liens Bézier propres avec icône `✕` discrète sur liens coupés (plus de tags `BLOCKED`), cartes de nœuds `228×84` avec micro-badges persistants (clé compromise, bouclier EDR, CVE ouverte, cadenas chiffré + texture hachurée).
  - **3 îlots flottants supérieurs** (`FloatingTopBar.tsx`) : îlot gauche (`AEGIS-SOC · Scénario · Mode` → popover **Configuration**), îlot central (`DEFCON`, `SLA %` + jauge, `Pertes €` → popover **Télémétrie**), îlot droit (`Play/Pause`, `Reset`, `1x/2x`, `⚡ Crise`, `Bilan`).
  - **Correctif télémétrie** (`isHeuristicMode` dans `types/effects.ts`) : en mode heuristique (`STATIC DEMO`), affiche **`Heuristique (local)`** sans débit `t/s` artificiel ; réserve `t/s` et tokens aux modes LLM / Replays LLM.
  - **2 tiroirs latéraux escamotables en overlay Glassmorphism** fermés par défaut : onglet gauche `IA` (point lumineux animé Red/Blue) dépliant `AgentWarRoom` + matrice MITRE ; onglet droit `SIEM` (badge compteur d'alertes non lues + pastille HITL ambre) dépliant `SiemHitlPanel`.
  - **Couche d'effets visuels pilotée par événements** (`types/effects.ts`, `TacticalEffectsLayer.tsx`, `useSimulationStore.ts`) : file éphémère auto-expirée et nettoyée sur `reset` / `replaySeek`, couvrant les 15 outils (radar ambre `scan_subnet`, cadenas brisé + clé rouge `harvest_credentials`, éclair + *shake* `exploit_vulnerability`, comète rouge sur câble `lateral_move`, anneau + cadenas `encrypt_node`, siphon `C2` continu `exfiltrate_data`, faisceau scanner cyan `inspect_node_logs`, crochets bouclier `isolate_host`, onde verte + bouclier ✓ `patch_service`, purge clé cyan `revoke_credentials`, onde `deploy_edr_rule`, barre `restore_host`, alerte éclair ambre Maître du Jeu).
  - **Inspection contextuelle & HITL ancrés sur le nœud** : `NodeInspectorCard.tsx` flottant à côté du nœud cliqué (6 overrides tactiques + badges actifs) et `NodeHitlBubble.tsx` ambre avec anneau de compte à rebours et boutons `[✓]` / `[✕]` directement au-dessus du nœud ciblé.
  - **Pilule « Sous-titre tactique » en bas au centre** (`TacticalCaptionBar.tsx`) : 1 ligne claire, onde animée `Red Team réfléchit…` / `Blue Team analyse…` pendant l'attente LLM live, bouton `💭` ouvrant le bloc `thinking` complet sans chevauchement (`50,85 px` d'écart mesuré sous `Active Directory`), et barre Replay minimaliste intégrée avec sélection rapide des 2 replays `gemma4:12b`.
  - **Suppressions propres** : `TopCommandBar.tsx`, `NodeInspectorDrawer.tsx`, `ReplayTimelineBar.tsx`.
  - **Correctifs issus de l'inspection 1920×1080** : zones légèrement relevées + bulle `thinking` horizontale (`w-[680px]`, `max-h-24`), `returnToLive()` réinitialise proprement vers l'écran d'accueil, `PostMortemModal` élargie (`max-w-4xl`, `Impact Nœuds` et `T1190` sur 1 ligne sans troncature), garde `replaySeek` pausant avant saut à l'index final pour éliminer une race `ReplayAdapter`.
- **Captures vitrine 1080p actualisées** dans `docs/media/` (`hero-war-room.png`, `fintech-inspector-hitl.png`, `postmortem-report.png`).
- **Couche polish « Réseau Vivant » ajoutée (100 % frontend, 60 FPS sans re-render par frame)** :
  - **Trafic continu natif SVG `<animateMotion>`** (`TopologyCanvas.tsx`, `TacticalEffectsLayer.tsx`) : micro-paquets cyan/émeraude variés sur liens sains, paquets rouges rapides sur liens `COMPROMISED` / `ENCRYPTED`, arrêt net sur tout lien bloqué / `CONTAINED` / `OFFLINE`, et flux `C2` continu en exfiltration.
  - **Micro-bulles flottantes de détection** (`NodeAlertBubbles.tsx`, `types/effects.ts`, `useSimulationStore.ts`) : strictement **1 bulle par nœud** (~4 s, pop + fondu GPU CSS) déclenchée par les actions clés (`📡 Scan détecté`, `🔓 Identifiants volés`, `⚠️ Faille exploitée !`, `🔍 Intrusion trouvée !`, `✓ Ras / Sain`, `🛡️ Isolé`, `🛡️ Règle EDR`, `✅ Patché`, `🔑 Accès révoqués`, `⚡ Crise injectée !`), masquée si une bulle HITL occupe le même nœud.
  - **Micro-vie matérielle & focus d'analyse** : 2 mini-LEDs d'activité par carte (vert lent / ambre moyen / rouge rapide / éteint si `OFFLINE` ou `CONTAINED`) + halo dashed animé et micro-pastille `RED ANALYSE` / `BLUE ANALYSE` sous le nœud actif en mode Live ou Replay.
  - **Correctif responsive Replay** (`TacticalCaptionBar.tsx`) : barre Replay forcée sur 1 seule ligne (`flex-nowrap` + slider adaptatif).
- **Vérifications finales** :
  - Backend (inchangé) : `uv run ruff check .` (0 erreur), `uv run pytest` (**28/28 verts**).
  - Frontend : `npm run typecheck` (0 erreur), `npm run test` (**5 fichiers, 14/14 verts**), `npm run build` OK (`dist/replays/` embarque `manifest.json` + 2 replays `gemma4:12b`).
  - Inspection visuelle 1920×1080 (`vite preview` sans backend) : **0 erreur console**, **0 requête réseau échouée**, **33** paquets `<animateMotion>` actifs au démarrage (0 sur liens coupés), bulles sans chevauchement (`156 px` sous `Active Directory` sur la nouvelle capture vitrine `docs/media/hero-war-room.png`).

## Points ouverts / Prérequis avant publication
1. Activer GitHub Pages sur le dépôt (`Settings → Pages → Build and deployment → Source: GitHub Actions`) si ce n'est pas encore activé.
2. *(Optionnel)* Ajouter ultérieurement une vidéo Hero MP4 dans `docs/media/` en complément des 3 captures 1080p.
