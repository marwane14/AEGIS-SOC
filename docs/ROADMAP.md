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

## Phase 1 — Moteur de Simulation & Scénarios (Backend Core) — Terminée
- [x] Initialiser le projet Python `backend/` avec `uv` (`pyproject.toml`, FastAPI, Pydantic v2, pytest, ruff)
- [x] Implémenter le modèle de topologie réseau (7–10 nœuds, statuts `HEALTHY`/`SCANNED`/`COMPROMISED`/`CONTAINED`/`OFFLINE`/`ENCRYPTED`), liens, métriques Sécurité vs Business (DEFCON, menace 0–100, SLA %, pertes estimées €, MTTD/MTTR)
- [x] Implémenter le catalogue d'outils Pydantic unifié (Red incluant `encrypt_node` / Blue / Humain), le brouillard de guerre par équipe, les injections « Maître du Jeu » (`phishing_click`, `infected_usb`, `dmz_zero_day`, `ransomware_countdown`) et le rapport Post-Mortem (JSON & Markdown)
- [x] Créer **2 scénarios déclaratifs** (8 nœuds chacun) sous `scenarios/` :
  1. `hospital-ransomware.yaml` (*Hôpital — Ransomware via Phishing* : poste employé → AD → dossiers patients & sauvegardes)
  2. `fintech-exfiltration.yaml` (*Banque / Fintech — Intrusion Web & Exfiltration* : DMZ web → pivot interne → exfiltration base critique)
- [x] Implémenter `DemoHeuristicProvider` (agents Red & Blue intelligents et déterministes, 0 clé API)
- [x] Implémenter `ReplayRecorder` (export JSON structuré)
- [x] Exposer les endpoints REST + le hub WebSocket temps réel (`/ws/simulation`)
- [x] Suite de tests `pytest` (couverture moteur ≥ 85 %, reproductibilité par seed, garde-fous d'outils)

**Critères d'acceptation** : `uv run ruff check .` vert, `uv run pytest` vert, simulation complète jouable via WebSocket en mode `demo` avec export replay et Post-Mortem valides.

---

## Phase 2 — Interface SOC Tactique Temps Réel (Frontend Core) — Terminée
*Prérequis machine : Node.js installé et vérifié (`node v26.15.1`, `npm 11.21.3`).*
- [x] Initialiser `frontend/` avec React 19, TypeScript, Vite, Tailwind CSS, Zustand, Lucide Icons, Framer Motion, Vitest
- [x] Implémenter le design system *Dark Tactical Command Center Premium* (`Inter` + `JetBrains Mono`)
- [x] Implémenter le layout 100vh : Top Command Bar (SLA %, Menace, Pertes €, MTTD/MTTR, télémétrie LLM), Agent War-Room (gauche, filtrable), Carte topologique interactive animée (centre), Flux SIEM & Approbations HITL (droite)
- [x] Implémenter les interactions « Maître du Jeu » : injections de crise en 1 clic, inspection d'un nœud (services, logs récents, statut, boutons d'Override Tactique), validation HITL
- [x] Implémenter l'écran de **Débriefing Post-Mortem** (vainqueur, score global, frise des décisions clés, techniques MITRE ATT&CK observées, export JSON / Markdown)
- [x] Implémenter `WebSocketAdapter` et `ReplayAdapter` (avec barre de lecture timeline)
- [x] Synchroniser strictement les types TypeScript avec les schémas Pydantic backend
- [x] *(Bonus si fluide)* Filtre rapide SIEM/War-Room, sauvegarde 1 clic en Replay JSON, indicateurs/bruitages discrets désactivables
- [x] Tests `vitest`, `tsc --noEmit`, `npm run build` + inspection visuelle navigateur (1080p, 0 erreur console)

**Critères d'acceptation** : expérience fluide à 60 FPS en mode `demo` connecté au backend, captures visuelles validées sans débordement ni erreur console.

---

## Phase 3 — Orchestration Multi-Agents LLM Live — Terminée
- [x] Implémenter `OllamaProvider` natif (`/api/chat`) optimisé pour la machine locale :
  - `gemma4:12b` principal (`num_ctx=4096`, `num_predict=512`, `keep_alive="10m"`)
  - `qwen3.5:4b` en fallback éco (`num_ctx=4096`)
  - Extraction séparée de `message.thinking` et `message.tool_calls`
  - Un seul modèle résident chargé en VRAM pour Red & Blue
- [x] Implémenter `GeminiProvider` et `OpenAICompatibleProvider` (optionnels)
- [x] Intégrer la validation stricte des *tool calls* avec feedback d'erreur / retry borné (max 2)
- [x] Ajouter le coupe-circuit `SIM_MAX_LLM_CALLS` et la télémétrie tokens/latence dans le HUD
- [x] Enregistrer **1 à 2 replays JSON de référence** générés avec un vrai modèle LLM local (`gemma4:12b`) et les embarquer dans `scenarios/replays/`

**Critères d'acceptation** : partie complète Red vs Blue pilotée en direct par Ollama local sans thrashing VRAM, `thinking` affiché proprement dans l'Agent War-Room, replay réel exporté et rejouable sans clé API.

---

## Phase 4 — Mode Web Demo Standalone, Finitions & Vitrine GitHub — Terminée
- [x] Activer le mode frontend **100 % statique** (2 Replays réels `gemma4:12b` embarqués via `dist/replays/manifest.json` + moteur client interactif `StandaloneDemoAdapter`) déployable gratuitement sur **GitHub Pages** (`.github/workflows/deploy-pages.yml`)
- [x] Enregistrer le 2e Replay Live Ollama `gemma4:12b` sur `fintech-exfiltration.yaml` (`RED` win, 21/21 tours LLM, 0 fallback, 127 événements)
- [x] Ajouter un workflow GitHub Actions (`.github/workflows/ci.yml` : `ruff`, `pytest`, `typecheck`, `vitest`, `build`, vérification des replays embarqués)
- [x] Fournir un script de lancement local 1 commande (`start.ps1` + `Makefile`) + `docker-compose.yml` (`backend/Dockerfile`, `frontend/Dockerfile`, `frontend/nginx.conf`)
- [x] Polish final UI (`TopCommandBar` `whitespace-nowrap` sur 1 ligne 1080p, libellés MITRE compacts, écran d'accueil avec boutons 1-clic vers les 2 replays `gemma4:12b`)
- [x] Capturer 3 visuels 1080p dans `docs/media/` via le navigateur intégré et publier le `README.md` vitrine en anglais (prêt pour validation finale & push v1.0 ; vidéo Hero MP4 optionnelle)

**Critères d'acceptation** : CI verte, démo statique fonctionnelle sans backend (0 erreur console / 0 requête échouée), `README.md` vitrine complet avec captures 1080p, prêt pour validation finale avant commit/push.

---

## Phase 5 — Refonte UI "Canvas-First" & Animations Tactiques — Terminée
- [x] Carte topologique plein écran `100vw × 100vh` (`1600×900`), zones `DMZ`/`INTERNAL`/`RESTRICTED` aérées, câbles Bézier épurés et badges persistants (clé compromise, EDR, CVE, ransomware)
- [x] Barre supérieure remplacée par **3 îlots flottants** (`Contexte/Configuration`, `3 KPIs + Télémétrie`, `Pilotage/Crise/Bilan`) avec correctif `Heuristique (local)` sans `t/s` artificiel en Demo
- [x] 2 tiroirs escamotables en overlay Glassmorphism fermés par défaut (`IA` à gauche avec point d'activité + `SIEM` à droite avec badge compteur d'alertes non lues)
- [x] Couche d'animations vectorielles pilotée par événements (`scan_subnet`, `harvest_credentials`, `exploit_vulnerability`, `lateral_move`, `encrypt_node`, `exfiltrate_data`, `inspect_node_logs`, `isolate_host`, `patch_service`, `revoke_credentials`, `deploy_edr_rule`, `restore_host`, injections Maître du Jeu)
- [x] Couche « Réseau Vivant » (paquets continus SVG `<animateMotion>`, bulles de détection éphémères 1/nœud, LEDs matérielles, halo `ANALYSE`)
- [x] Inspection contextuelle flottante `NodeInspectorCard` + validation HITL ancrée directement sur le nœud (`NodeHitlBubble` avec anneau de compte à rebours)
- [x] Pilule « Sous-titre tactique » 1 ligne (onde d'attente LLM, bouton `💭` thinking sans chevauchement, barre Replay minimaliste intégrée sur 1 ligne)
- [x] Tests Vitest complétés (5 fichiers, 14/14 verts), vérification visuelle 1920×1080 sur build statique et mise à jour des 3 captures 1080p dans `docs/media/`

**Critères d'acceptation** : backend & contrats 100 % inchangés, `ruff`/`pytest`/`typecheck`/`vitest`/`build` verts, captures 1080p validées sans chevauchement, poussé sur `origin/main` (déploiement auto GitHub Pages).
