# AEGIS-SOC — Architecture Technique

Document de référence technique (source de vérité pour le backend, le frontend, l'orchestration multi-agents et les contrats réseau).

---

## 1. Vue d'ensemble du système

```mermaid
flowchart TB
    subgraph UI["Frontend — React 19 / TypeScript / Vite / Tailwind"]
        Store["Zustand Store\n(État réseau, SIEM, Agents, Métriques)"]
        Topology["Carte Topologique Animée\n(DMZ → Bastion → App/API → AD → DB)"]
        WarRoom["Agent War-Room\n(Thinking stream, Tool calls, MITRE ATT&CK)"]
        SIEM["Flux SIEM / EDR & File d'approbation HITL"]
        Adapter["DataSourceAdapter\n(WebSocket Live | Replay JSON | Demo Standalone)"]
        Adapter --> Store
        Store --> Topology
        Store --> WarRoom
        Store --> SIEM
    end

    subgraph API["Backend API — FastAPI + WebSocket"]
        REST["Routes REST\n(/health, /scenarios, /replays)"]
        WS["Hub WebSocket\n(/ws/simulation)"]
    end

    subgraph Core["Moteur de Simulation (Pur Python, 0 dépendance HTTP/LLM)"]
        Engine["SimulationEngine\n(Tick loop, Seed, DEFCON, Disponibilité métier)"]
        Graph["Modèle Graphe Réseau\n(Zones, Nœuds, Liens, Vulnérabilités)"]
        Tools["Catalogue d'Outils Pydantic\n(Exécuteur unique Red / Blue / Humain)"]
        Recorder["ReplayRecorder\n(Export JSON horodaté)"]
        Engine --> Graph
        Engine --> Tools
        Engine --> Recorder
    end

    subgraph Agents["Orchestrateur Multi-Agents"]
        Orch["AgentOrchestrator\n(Cadence, Budget SIM_MAX_LLM_CALLS, Compact Digest)"]
        DemoProv["DemoHeuristicProvider"]
        OllamaProv["OllamaProvider\n(/api/chat natif, num_ctx=4096, thinking)"]
        GeminiProv["GeminiProvider"]
        OpenAIProv["OpenAICompatibleProvider"]
        Orch --> DemoProv
        Orch --> OllamaProv
        Orch --> GeminiProv
        Orch --> OpenAIProv
    end

    Adapter <--> WS
    Adapter --> REST
    WS <--> Engine
    Orch --> Engine
    Orch --> Tools
```

**Principe clé d'isolation** :
- `backend/app/engine/` n'importe jamais FastAPI, httpx ni aucun SDK LLM.
- `backend/app/agents/providers/` n'importe jamais FastAPI.
- Tous les acteurs (Red LLM, Blue LLM, Demo heuristique, Opérateur humain) passent par le même exécuteur d'outils validé par Pydantic.

---

## 2. Moteur de simulation déterministe (`backend/app/engine/`)

### 2.1 Topologie réseau simulée (7 à 10 nœuds)
- **Zones** : `dmz`, `internal`, `restricted`.
- **Nœuds typiques** (8 nœuds par scénario) :
  - *Hôpital — Ransomware via Phishing* (`hospital-ransomware.yaml`) : `edge-fw`, `web-portal`, `ws-reception`, `ws-radiology`, `ad-01`, `app-ehr`, `db-patients`, `backup-01`.
  - *Banque / Fintech — Intrusion Web & Exfiltration* (`fintech-exfiltration.yaml`) : `edge-fw`, `web-dmz`, `api-gw`, `bastion-01`, `ws-trader`, `ad-01`, `app-ledger`, `db-vault`.
- **Liens** : orientés ou bidirectionnels avec ports/protocoles autorisés (`443/HTTPS`, `22/SSH`, `5432/PostgreSQL`, `389/LDAP`, `445/SMB`, etc.) et état (`open`, `monitored`, `blocked`).
- **États d'un nœud** :
  - `healthy` (`HEALTHY`) : nominal
  - `scanned` (`SCANNED`) : ciblé par une reconnaissance active
  - `compromised` (`COMPROMISED`) : accès attaquant établi (avec niveau de privilège : `none`, `user`, `admin`, `system`)
  - `contained` (`CONTAINED`) : mis en quarantaine réseau (bloque la propagation latérale mais pénalise le SLA et génère des pertes financières)
  - `offline` (`OFFLINE`) : hors service / redémarrage en cours
  - `encrypted` (`ENCRYPTED`) : données chiffrées par un ransomware (impact critique)
- **Métadonnées d'inspection** : chaque nœud expose ses services actifs, ses vulnérabilités (corrigées ou non), ses journaux récents (`recent_logs`), sa criticité métier (`low` | `medium` | `high` | `critical`) et son coût d'indisponibilité par tick (`downtime_cost_per_tick_eur`).

### 2.2 Boucle de simulation, tension Sécurité vs Business & métriques
- **Cadence** : tick toutes les `SIM_TICK_MS` ms (défaut `500` ms), modulée par le multiplicateur de vitesse (`0.5x`, `1x`, `2x`).
- **Reproductibilité** : support d'une graine aléatoire (`seed`) pour reproduire exactement un scénario de démonstration.
- **Tension Sécurité vs Business (déterministe, sans 3e LLM lourd)** :
  - **DEFCON (`5` → `1`)** : niveau de gravité calculé à partir des nœuds compromis/chiffrés, des privilèges obtenus et des alertes actives.
  - **Niveau de Menace (`0` → `100`)** : progression globale de la Red Team.
  - **Disponibilité / SLA (`100` → `0` %)** : pénalisée lorsqu'un serveur critique est `contained`, `offline` ou `encrypted`. **Empêche la Blue Team d'isoler aveuglément tout le réseau.**
  - **Pertes financières estimées (€)** : accumulées à chaque tick selon les services critiques indisponibles, les nœuds chiffrés ou les données exfiltrées.
  - **MTTD / MTTR** : temps moyen de détection et de remédiation (en secondes simulées).
  - **Garde-fou HITL** : si le mode HITL est activé, isoler un nœud de criticité `high`/`critical` génère une demande d'approbation humaine.
  - **Injections « Maître du Jeu » (1 clic)** : `phishing_click`, `infected_usb`, `dmz_zero_day`, `ransomware_countdown`.
  - **Conditions de victoire** :
    - *Red Team* : objectif scénario atteint (ex. chiffrement de la base critique `db-patients` / `backup-01`, ou exfiltration réussie depuis `db-vault`).
    - *Blue Team* : tous les accès attaquants éradiqués et vulnérabilités critiques corrigées (ou maintien du SLA et survie complète à la fin du temps imparti).

### 2.3 Suivi MITRE ATT&CK & Débriefing Post-Mortem
Chaque action offensive réussie ou tentée est associée à une phase et une technique inspirée de MITRE ATT&CK :
1. `Reconnaissance` (`T1595` — Active Scanning)
2. `Initial Access` (`T1566` — Phishing, `T1190` — Exploit Public-Facing Application)
3. `Execution` (`T1059` — Command & Scripting)
4. `Credential Access` (`T1003` — OS Credential Dumping)
5. `Lateral Movement` (`T1021` — Remote Services)
6. `Defense Evasion` (`T1070` — Indicator Removal)
7. `Exfiltration` (`T1041` — Exfiltration Over C2 Channel)
8. `Impact` (`T1486` — Data Encrypted for Impact)

En fin de partie, le moteur génère un **rapport Post-Mortem structuré** (vainqueur, score global 0–100, frise des décisions clés, techniques MITRE observées, bilan SLA / pertes € / MTTD / MTTR), exportable en JSON ou Markdown.

---

## 3. Catalogue d'outils unifié (Tool Calling)

Toutes les entrées sont validées par des modèles Pydantic v2 avant exécution. Les agents n'ont accès qu'aux outils de leur rôle (`allowlist`).

### Outils Red Team
| Outil | Description (100 % virtuelle) | Phase MITRE |
| :--- | :--- | :--- |
| `scan_subnet` | Cartographie les nœuds et ports exposés depuis un nœud contrôlé | Reconnaissance |
| `probe_service` | Identifie une vulnérabilité simulée sur un nœud voisin | Reconnaissance |
| `exploit_vulnerability` | Tente l'exploitation d'une faille connue pour obtenir un accès `user` | Initial Access / Execution |
| `harvest_credentials` | Extrait des jetons/identifiants simulés sur un nœud compromis | Credential Access |
| `lateral_move` | Progresse vers un nœud adjacent via un lien autorisé et des droits acquis | Lateral Movement |
| `exfiltrate_data` | Transfère des données factices depuis le nœud critique vers l'extérieur | Exfiltration (`T1041`) |
| `encrypt_node` | Déploie un chiffrement ransomware simulé sur un nœud critique compromis | Impact (`T1486`) |
| `cover_tracks` | Efface partiellement les traces locales pour retarder la détection | Defense Evasion (`T1070`) |

### Outils Blue Team (et Override Humain)
| Outil | Description (100 % virtuelle) | Impact métier |
| :--- | :--- | :--- |
| `inspect_node_logs` | Analyse les journaux EDR/SIEM d'un nœud pour révéler une compromission | Nul |
| `deploy_edr_rule` | Ajoute une signature de détection sur un service ou sous-réseau | Nul |
| `isolate_host` | Place un nœud en quarantaine réseau immédiate | Élevé (soumis à approbation HITL si activé sur nœud critique) |
| `revoke_credentials` | Invalide les identifiants volés associés à un nœud ou compte | Faible/Moyen |
| `patch_service` | Corrige une vulnérabilité simulée sur un nœud | Faible (bref redémarrage) |
| `restore_host` | Restaure un nœud isolé/compromis vers un état sain | Moyen |
| `request_human_approval` | Soumet une action à fort impact métier à l'opérateur humain | Nul (attente validation) |

---

## 4. Orchestration multi-agents & optimisation IA locale

### 4.1 Abstraction `LLMProvider`
Tous les providers implémentent la même interface asynchrone retournant :
- `thinking: str | None` (raisonnement interne capturé sans polluer le flux d'action)
- `content: str` (résumé tactique court)
- `tool_calls: list[ToolCall]` (actions structurées validées)
- `usage: TokenUsage` (tokens prompt/completion, latence ms, coût estimé USD)

### 4.2 Optimisations Ollama locales (benchmarks matériels validés)
- **Modèle principal** : `gemma4:12b` avec `num_ctx=4096` (~7,9 Gio VRAM, ~17,9 tok/s).
- **Modèle éco (fallback)** : `qwen3.5:4b` avec `num_ctx=4096` (~3,0 Gio VRAM, chargement ~9,2 s).
- **Règle anti-thrashing VRAM** : un **seul modèle résident** est chargé à la fois (`keep_alive="10m"`). La Red Team et la Blue Team partagent le même modèle et sont différenciées par :
  - leur prompt système aux objectifs contradictoires,
  - leur vue d'observation (brouillard de guerre : la Blue Team ne voit que les alertes/logs, la Red Team ne voit que les nœuds découverts),
  - leur sous-ensemble d'outils autorisés.
- **Support natif `thinking`** : utilisation de l'endpoint natif Ollama `/api/chat` (plutôt que le wrapper compatible OpenAI) pour séparer proprement `message.thinking` de `message.tool_calls` et plafonner `num_predict=512`.

### 4.3 Garde-fous budget, retry & latence
- `SIM_MAX_LLM_CALLS` : plafond strict par partie (défaut `60`). En cas d'atteinte, bascule propre vers `DemoHeuristicProvider` avec notification SIEM `LLM-Budget` unique et sans dépasser le plafond de compteur.
- `LLM_MAX_RETRIES` : tentatives bornées (défaut `2`) avec feedback d'erreur précis (JSON mal formé, outil hors périmètre, dépassement `num_predict`). Si un modèle Ollama rejette `think: true` (HTTP 400), le provider désactive automatiquement le flag pour la session.
- `OLLAMA_TIMEOUT_SECONDS` : timeout HTTP explicite (défaut `60.0` s) ; en cas d'indisponibilité ou d'échec persistant, `AgentOrchestrator` émet une alerte SIEM `LLM-Guardrail` et exécute un tour heuristique de secours pour empêcher tout freeze ou crash.
- **Inférence WebSocket non bloquante** : `SimulationSession._run_loop` libère `self._lock` pendant l'appel `await decide_for_turn(...)`, garantissant une réactivité immédiate sur `pause`, `human_action` et `approval_decision`.
- **Compact State Digest** : chaque appel LLM reçoit un résumé JSON structuré (nœuds visibles, derniers événements, `recent_actions` borné à 5, outils compacts) au lieu d'un historique brut grandissant.
- `SIM_AGENT_INTERVAL_TICKS` : les agents délibèrent à cadence régulière indépendamment des animations fluides du frontend.

---

## 5. Contrats REST & WebSocket (`backend/app/api/schemas.py`)

Source de vérité Pydantic v2 strictement synchronisée avec `frontend/src/types/simulation.ts`.

### Endpoints REST (`response_model` strict)
- `GET /api/health` → `HealthResponse` (`status`, `service`, `default_provider`, `ollama_model`, `scenarios_available`).
- `GET /api/providers/ollama/status` → `OllamaStatusResponse` (`available`, `base_url`, `configured_model`, `installed_models`, `error`).
- `GET /api/scenarios` → `ScenariosResponse` (`scenarios: ScenarioSummary[]`).
- `GET /api/replays` → `ReplaysResponse` (`replays: ReplaySummary[]`).
- `GET /api/replays/{id}` → `ReplayFile` (`schema_version: "1.0"`, métadonnées + `events[]`).

### Commandes WebSocket (Client → Serveur, union discriminée `ClientCommand`)
```json
{ "type": "start", "scenario_id": "hospital-ransomware", "mode": "demo", "model": null, "seed": 42, "hitl_gate_enabled": true }
{ "type": "pause" }
{ "type": "resume" }
{ "type": "reset" }
{ "type": "set_speed", "speed": 2.0 }
{ "type": "set_hitl_gate", "enabled": true }
{ "type": "human_action", "tool": "isolate_host", "args": { "node_id": "ws-reception" } }
{ "type": "approval_decision", "request_id": "req-001", "approved": true }
{ "type": "inject_event", "event_type": "phishing_click", "target_node": "ws-reception" }
{ "type": "export_replay" }
```

### Événements WebSocket (Serveur → Client, union discriminée `ServerEvent`)
- `state_snapshot` : état complet (`SimulationState`) à la connexion, au démarrage, sur `pause`/`resume`/`set_speed`/`set_hitl_gate`/`reset`.
- `state_diff` : mise à jour incrémentale (`tick`, `nodes`, `links`, `pending_approvals`, `metrics`, `mitre_observations`).
- `siem_log` : journal horodaté (`SIEMEvent` : `id`, `tick`, `timestamp_s`, `severity`, `source`, `team`, `node_id`, `message`, `mitre_phase`, `mitre_technique`).
- `agent_thought` : raisonnement concis (`tick`, `team`, `agent_name`, `thinking`, `summary`, `latency_ms`, `tokens`).
- `agent_action` : résultat structuré d'outil (`ToolExecutionResult` : `ok`, `team`, `tool`, `args`, `target_node`, `summary`, `pending_approval_id`, `mitre_*`, `details`).
- `approval_requested` : demande HITL en attente (`ApprovalRequest` avec `expires_at_tick` et `status: "pending" | "approved" | "rejected" | "expired"` ; expiration automatique après `12` ticks sans décision).
- `metrics_update` : `SimulationMetrics` (DEFCON, menace, SLA %, pertes €, MTTD/MTTR, `ransomware_countdown_ticks`, télémétrie LLM).
- `simulation_ended` : `winner` (`red` | `blue` | `draw`), `reason`, et `postmortem` (`PostMortemReport`).
- `replay_exported` : confirmation d'export (`id`, `filename`, `replay: ReplayFile`).
- `error` : erreur de validation ou d'exécution (`message`) sans fermer la connexion WebSocket.

---

## 6. Format Replay & Mode Web Demo Autonome

Chaque simulation peut être exportée en JSON versionné (`schema_version: "1.0"`) :
```json
{
  "schema_version": "1.0",
  "id": "replay-ransomware-gemma4-20261227",
  "scenario_id": "ransomware-spread",
  "provider": "ollama",
  "model": "gemma4:12b",
  "winner": "blue",
  "events": [
    { "t_ms": 0, "event": { "type": "state_snapshot", "...": "..." } }
  ]
}
```

Le frontend utilise un **`DataSourceAdapter`** découplé (3 implémentations) :
- `WebSocketAdapter` : connecté au backend FastAPI local (modes `demo` Live et `ollama`/`gemini`/`openai`).
- `ReplayAdapter` : lit directement les fichiers JSON embarqués ou importés (avec barre de lecture, vitesse, pas-à-pas et seek).
- `StandaloneDemoAdapter` (adossé à `frontend/src/standalone/StandaloneEngine.ts` et `scenarios.ts`) : port TypeScript déterministe du moteur et des heuristiques `demo` pour exécuter des parties interactives complètes (incluant injections Maître du Jeu, overrides tactiques, file HITL, Post-Mortem et export Replay) **100 % côté client sans aucun backend**.

**Build statique GitHub Pages** :
- Le plugin Vite `embedReplaysPlugin` (`frontend/vite.config.ts`) copie automatiquement tous les fichiers `scenarios/replays/*.json` dans `dist/replays/` et génère `dist/replays/manifest.json` au build (et les sert aussi en dev sans backend).
- Lorsque `VITE_STANDALONE=true` (ou automatiquement en build production sans `VITE_BACKEND_MODE=true` ni `VITE_WS_URL`), le frontend démarre directement en mode `STATIC DEMO` avec **zéro appel `/api/*` ni tentative WebSocket** (0 erreur console).

---

## 7. Direction UI/UX — "Canvas-First Tactical Command Center" (Phase 5)

- **Esthétique** : *Linear Dark* ultra-aéré, **100 % lisible par l'animation** sans mur de texte permanent.
- **Palette sémantique stricte** :
  - Fond principal : `#070B14` (grille tactique subtile) / Surfaces glassmorphism : `#0B1120`/78–94% + `backdrop-blur-xl/2xl` / Bordures fines : `rgba(148,163,184,0.14)`
  - Red Team / Compromission / Ransomware : `#F43F5E`
  - Blue Team / Défense / Confinement : `#06B6D4`
  - Alerte / Scan / Validation HITL : `#F59E0B`
  - Sain / Correctif / Restauration : `#10B981`
- **Typographie** : `Inter` (interface) + `JetBrains Mono` (métriques, IP, logs SIEM, tool calls, MITRE).
- **Architecture plein écran (`100vw × 100vh`)** :
  1. **Carte topologique plein écran (`TopologyCanvas.tsx` + `TacticalEffectsLayer.tsx`)** : repère `1600×900` centré avec zones `DMZ`, `INTERNAL`, `RESTRICTED` espacées, liens Bézier épurés (icône circulaire `✕` sur liens isolés), cartes `228×84` à micro-badges persistants (clé compromise, bouclier EDR, CVE, cadenas chiffré) et couche d'animations vectorielles éphémères synchronisée avec `SimulationEvent`.
  2. **3 îlots flottants supérieurs (`FloatingTopBar.tsx`)** : *Contexte & Configuration* (gauche), *3 KPIs vitaux (`DEFCON`, `SLA %`, `Pertes €`) + popover `Télémétrie`* (centre, affiche `Heuristique (local)` sans `t/s` hors mode LLM), *Pilotage direct (`Play/Pause`, `Reset`, `1x/2x`, `⚡ Crise`, `Bilan`)* (droite).
  3. **2 tiroirs latéraux escamotables fermés par défaut** : onglet discret `IA` à gauche (`AgentWarRoom.tsx`, point lumineux d'activité Red/Blue + matrice MITRE) et onglet discret `SIEM` à droite (`SiemHitlPanel.tsx`, badge d'alertes non lues + filtre `Tout/Red/Blue/Tools`), ouverts en overlay translucide sans comprimer la carte.
  4. **Interactions contextuelles ancrées sur le nœud** : `NodeInspectorCard.tsx` (carte compacte flottante à côté du nœud avec 6 overrides tactiques) et `NodeHitlBubble.tsx` (bulle ambre `[✓]`/`[✕]` avec anneau de compte à rebours au-dessus du nœud ciblé).
  5. **Pilule « Sous-titre tactique » en bas au centre (`TacticalCaptionBar.tsx`)** : 1 ligne claire + micro-onde d'attente LLM (`Red Team réfléchit…` / `Blue Team analyse…`) + bouton `💭` ouvrant le bloc `thinking` complet + barre de lecture Replay minimaliste intégrée.
