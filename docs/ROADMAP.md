# AEGIS-SOC — Feuille de Route (Roadmap)

Développement structuré en 5 phases livrables et vérifiables. Aucune phase ne démarre sans que les critères de validation de la phase précédente soient verts.

---

## Phase 0 — Gouvernance, Architecture & Dépôt (Terminée)
- [x] Initialisation du dépôt Git (`main`) et `.gitignore` strict
- [x] Modèle d'environnement `.env.example` (sans secrets)
- [x] Règles projet Antigravity (`AGENTS.md`)
- [x] Blueprint technique (`docs/ARCHITECTURE.md`), règles (`docs/RULES.md`), état (`docs/STATE.md`)
- [x] README vitrine initial avec emplacement vidéo Hero

**Critères d'acceptation** : arborescence propre, aucun secret présent, `AGENTS.md` < 24 Ko, commit initial propre sur `main`.

---

## Phase 1 — Moteur de Simulation & Scénarios (Backend Core)
- [ ] Initialiser le projet Python `backend/` avec `uv` (`pyproject.toml`, FastAPI, Pydantic v2, pytest, ruff)
- [ ] Implémenter le modèle de topologie réseau, états des nœuds, liens, métriques (DEFCON, menace, disponibilité métier, MTTD/MTTR)
- [ ] Implémenter le catalogue d'outils Pydantic unifié (Red / Blue / Humain) et le brouillard de guerre par équipe
- [ ] Créer **2 scénarios déclaratifs** sous `scenarios/` :
  1. `ransomware-spread.yaml` (DMZ → Bastion → App → AD → Base de données)
  2. `api-vault-exfiltration.yaml` (Abus API → Harvest tokens → Exfiltration furtive)
- [ ] Implémenter `DemoHeuristicProvider` (agents Red & Blue intelligents et déterministes, 0 clé API)
- [ ] Implémenter `ReplayRecorder` (export JSON structuré)
- [ ] Exposer les endpoints REST + le hub WebSocket temps réel (`/ws/simulation`)
- [ ] Suite de tests `pytest` (couverture moteur ≥ 85 %, reproductibilité par seed, garde-fous d'outils)

**Critères d'acceptation** : `uv run ruff check .` vert, `uv run pytest` vert, simulation complète jouable via WebSocket en mode `demo` avec export replay valide.

---

## Phase 2 — Interface SOC Tactique Temps Réel (Frontend Core)
*Prérequis machine : installation de **Node.js LTS** (v22+).*
- [ ] Initialiser `frontend/` avec React 19, TypeScript, Vite, Tailwind CSS, Zustand, Lucide Icons, Framer Motion, Vitest
- [ ] Implémenter le design system *Dark Tactical Command Center Premium* (`Inter` + `JetBrains Mono`)
- [ ] Implémenter le layout 100vh : Top Command Bar, Agent War-Room (gauche), Carte topologique interactive animée (centre), Flux SIEM & Approbations HITL (droite)
- [ ] Implémenter `WebSocketAdapter` et `ReplayAdapter` (avec barre de lecture timeline)
- [ ] Implémenter le panneau d'override tactique (clic sur nœud) et la validation Human-in-the-Loop
- [ ] Synchroniser strictement les types TypeScript avec les schémas Pydantic backend
- [ ] Tests `vitest`, `tsc --noEmit`, `npm run build` + inspection visuelle navigateur (1080p, 0 erreur console)

**Critères d'acceptation** : expérience fluide à 60 FPS en mode `demo` connecté au backend, captures visuelles validées sans débordement ni erreur console.

---

## Phase 3 — Orchestration Multi-Agents LLM Live
- [ ] Implémenter `OllamaProvider` natif (`/api/chat`) optimisé pour la machine locale :
  - `gemma4:12b` principal (`num_ctx=4096`, `num_predict=512`, `keep_alive="10m"`)
  - `qwen3.5:4b` en fallback éco (`num_ctx=4096`)
  - Extraction séparée de `message.thinking` et `message.tool_calls`
  - Un seul modèle résident chargé en VRAM pour Red & Blue
- [ ] Implémenter `GeminiProvider` et `OpenAICompatibleProvider` (optionnels)
- [ ] Intégrer la validation stricte des *tool calls* avec feedback d'erreur / retry borné (max 2)
- [ ] Ajouter le coupe-circuit `SIM_MAX_LLM_CALLS` et la télémétrie tokens/latence dans le HUD
- [ ] Enregistrer **1 à 2 replays JSON de référence** générés avec un vrai modèle LLM local (`gemma4:12b`) et les embarquer dans `scenarios/replays/`

**Critères d'acceptation** : partie complète Red vs Blue pilotée en direct par Ollama local sans thrashing VRAM, `thinking` affiché proprement dans l'Agent War-Room, replay réel exporté et rejouable sans clé API.

---

## Phase 4 — Mode Web Demo Standalone, Finitions & Vitrine GitHub
- [ ] Activer le mode frontend **100 % statique** (Replay réel embarqué + démo interactive côté client) déployable gratuitement sur **GitHub Pages** ou **Vercel**
- [ ] Ajouter un workflow GitHub Actions (CI : `ruff`, `pytest`, `typecheck`, `vitest`, `build`)
- [ ] Fournir un script de lancement local 1 commande + `docker-compose.yml` optionnel
- [ ] Polish final des animations, micro-interactions, états vides et responsive
- [ ] Préparer le scénario de capture vidéo Hero (45–60 s, 1080p) pour l'en-tête du `README.md`
- [ ] Vérifier le `README.md` final et publier la version v1.0 sur GitHub

**Critères d'acceptation** : CI verte, démo statique fonctionnelle sans backend, vidéo Hero intégrée au README, dépôt prêt à partager publiquement.
