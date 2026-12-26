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

### 2.1 Topologie réseau simulée
- **Zones** : `dmz`, `internal`, `restricted`.
- **Nœuds typiques** :
  - `edge-fw` (Firewall / Passerelle périmétrique)
  - `web-01` (Portail Web public — DMZ)
  - `bastion-01` (Hôte de rebond SSH/RDP — DMZ/Interne)
  - `api-01` (Serveur d'application / API métier — Interne)
  - `ad-01` (Contrôleur d'identité Active Directory — Restreint)
  - `db-core` (Base de données critique / Coffre de données — Restreint)
- **Liens** : orientés ou bidirectionnels avec ports/protocoles autorisés (`443/HTTPS`, `22/SSH`, `5432/PostgreSQL`, `389/LDAP`, etc.) et état (`open`, `monitored`, `blocked`).
- **États d'un nœud** :
  - `healthy` : nominal
  - `probed` : ciblé par une reconnaissance active
  - `compromised` : accès attaquant établi (avec niveau de privilège : `none`, `user`, `admin`, `system`)
  - `isolated` : mis en quarantaine réseau (bloque la propagation latérale mais réduit la disponibilité métier)
  - `patched` : vulnérabilité corrigée

### 2.2 Boucle de simulation & métriques
- **Cadence** : tick toutes les `SIM_TICK_MS` ms (défaut `500` ms), modulée par le multiplicateur de vitesse (`0.5x`, `1x`, `2x`).
- **Reproductibilité** : support d'une graine aléatoire (`seed`) pour reproduire exactement un scénario de démonstration.
- **Indicateurs clés** :
  - **DEFCON (`5` → `1`)** : niveau de gravité calculé à partir des nœuds compromis, des privilèges obtenus et des alertes actives.
  - **Score de menace (`0` → `100`)** : progression globale de la Red Team.
  - **Disponibilité métier (`100` → `0`)** : pénalisée lorsqu'un serveur critique est isolé ou hors service. **Empêche la Blue Team d'isoler aveuglément tout le réseau.**
  - **MTTD / MTTR** : temps moyen de détection et de remédiation (en secondes simulées).
  - **Conditions de victoire** :
    - *Red Team* : exfiltration réussie depuis la cible critique (`db-core` ou objectif scénario).
    - *Blue Team* : tous les accès attaquants éradiqués et vulnérabilités critiques corrigées (ou survie complète à la fin du temps imparti).

### 2.3 Suivi MITRE ATT&CK
Chaque action offensive réussie ou tentée est associée à une phase de la kill chain :
1. `Reconnaissance`
2. `Initial Access`
3. `Execution`
4. `Credential Access`
5. `Lateral Movement`
6. `Exfiltration`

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
| `exfiltrate_data` | Transfère des données factices depuis le nœud critique vers l'extérieur | Exfiltration |
| `cover_tracks` | Efface partiellement les traces locales pour retarder la détection | Defense Evasion |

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

### 4.3 Garde-fous budget & latence
- `SIM_MAX_LLM_CALLS` : plafond strict par partie (défaut `60`). En cas d'atteinte, bascule propre en mode pause ou `demo` heuristique avec notification UI.
- **Compact State Digest** : chaque appel LLM reçoit un résumé JSON structuré (nœuds visibles, derniers événements, outils disponibles) au lieu d'un historique brut grandissant.
- `SIM_AGENT_INTERVAL_TICKS` : les agents délibèrent à cadence régulière indépendamment des animations fluides du frontend.

---

## 5. Contrats REST & WebSocket (`backend/app/api/`)

### Endpoints REST
- `GET /api/health` : état backend, provider actif, disponibilité Ollama.
- `GET /api/scenarios` : liste des scénarios YAML/JSON disponibles.
- `GET /api/replays` : liste des enregistrements JSON disponibles.
- `GET /api/replays/{id}` : contenu complet d'un replay.

### Commandes WebSocket (Client → Serveur)
```json
{ "type": "start", "scenario_id": "ransomware-spread", "mode": "demo", "seed": 42 }
{ "type": "pause" }
{ "type": "resume" }
{ "type": "set_speed", "speed": 2.0 }
{ "type": "set_hitl_gate", "enabled": true }
{ "type": "human_action", "tool": "isolate_host", "args": { "node_id": "web-01" } }
{ "type": "approval_decision", "request_id": "req-001", "approved": true }
{ "type": "inject_event", "event_type": "phishing_click", "target_node": "bastion-01" }
{ "type": "export_replay" }
```

### Événements WebSocket (Serveur → Client)
- `state_snapshot` : état complet à la connexion ou au démarrage.
- `state_diff` : mise à jour incrémentale (nœuds, liens, scores, kill chain).
- `siem_log` : journal horodaté avec sévérité (`info`, `low`, `medium`, `high`, `critical`), source et nœud cible.
- `agent_thought` : raisonnement concis (`team`, `agent_name`, `thinking`, `summary`, `latency_ms`, `tokens`).
- `agent_action` : appel d'outil validé + résultat structuré + étape MITRE.
- `approval_requested` : demande HITL en attente de décision humaine.
- `metrics_update` : DEFCON, menace, disponibilité métier, MTTD/MTTR, budget LLM consommé.
- `simulation_ended` : vainqueur (`red` | `blue` | `draw`), raison et résumé final.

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

Le frontend utilise un **`DataSourceAdapter`** découplé :
- `WebSocketAdapter` : connecté au backend FastAPI local (modes `demo` Live et `ollama`/`gemini`/`openai`).
- `ReplayAdapter` : lit directement les fichiers JSON embarqués (idéal pour **GitHub Pages / Vercel sans backend**, avec barre de lecture, vitesse et saut par étape clé).

---

## 7. Direction UI/UX — "Dark Tactical Command Center Premium"

- **Esthétique** : sobre, dense mais ultra-lisible à 1080p (inspiré CrowdStrike Falcon / Palantir / Linear Dark).
- **Palette sémantique stricte** :
  - Fond principal : `#070B14` / Surfaces : `#0B1120` / Bordures fines : `rgba(148,163,184,0.14)`
  - Red Team / Compromission : `#F43F5E`
  - Blue Team / Défense : `#06B6D4`
  - Alerte / En attente HITL : `#F59E0B`
  - Sain / Corrigé : `#10B981`
- **Typographie** : `Inter` (interface) + `JetBrains Mono` (logs SIEM, adresses, métriques, tool calls).
- **Layout 100vh sans scroll global** :
  1. **Top Command Bar** : logo AEGIS-SOC, badge DEFCON, disponibilité métier, score menace, sélecteur de scénario/mode, Play/Pause/Vitesse, budget tokens.
  2. **Colonne gauche (~24 %)** : *Agent War-Room* (onglets Red / Blue, flux `thinking`, tool calls compacts) + mini matrice MITRE ATT&CK.
  3. **Zone centrale (~52 %)** : *Carte topologique interactive animée* (zones réseau délimitées, paquets/flux animés, halo de compromission, clic sur nœud → panneau d'override tactique).
  4. **Colonne droite (~24 %)** : *Flux SIEM / EDR temps réel* filtrable + file *Approbations Humaines (HITL)*.
