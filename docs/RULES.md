# AEGIS-SOC — Règles d'Ingénierie & Qualité

Standards applicables à l'ensemble du dépôt (complètent `AGENTS.md`).

---

## 1. Sécurité & Éthique (Non négociable)
- **Simulation 100 % virtuelle** : aucun code offensif réel, aucun scan réseau externe, aucun paquet forgé, aucune commande système ciblant la machine hôte ou des tiers.
- **Hygiène des secrets** :
  - Ne jamais committer `.env`, clés API ou jetons.
  - Garder `.env.example` synchronisé avec chaque nouvelle variable de configuration.
  - Ne jamais logger de secrets ou d'en-têtes `Authorization` dans les logs backend ou les replays JSON.

---

## 2. Principes d'architecture
- **Découplage strict** :
  - `backend/app/engine/` : logique pure de simulation (aucun import FastAPI, réseau ou LLM).
  - `backend/app/agents/providers/` : adaptateurs LLM uniquement (aucun import FastAPI ou d'état interne mutable).
  - `frontend/src/` : accès aux données exclusivement via `DataSourceAdapter` (`WebSocketAdapter` ou `ReplayAdapter`).
- **Source de vérité unique** : les contrats Pydantic (backend) font foi. Toute évolution de message WebSocket entraîne la mise à jour immédiate des types TypeScript et de `docs/ARCHITECTURE.md`.
- **Optimisation IA locale** : toute exécution Ollama doit spécifier `num_ctx` (`4096` par défaut), `num_predict` (`512` par défaut), `keep_alive` (`10m`) et ne jamais charger simultanément deux modèles locaux distincts.

---

## 3. Politique de tests & qualité
- **Backend (`backend/`)** :
  - `uv run ruff check .` : zéro erreur de lint.
  - `uv run pytest` : tests unitaires et d'intégration verts (cible : ≥ 85 % de couverture sur `engine/`).
  - Les scénarios et outils critiques doivent être testés avec une graine (`seed`) déterministe.
- **Frontend (`frontend/`)** :
  - `npm run typecheck` (`tsc --noEmit`) : zéro erreur de typage.
  - `npm run test` (`vitest`) : tests unitaires des stores, adaptateurs et utilitaires verts.
  - `npm run build` : build de production Vite sans erreur.
  - **Vérification visuelle** : contrôle dans le navigateur intégré / Chrome DevTools en 1080p (console propre, flux WebSocket sain, lisibilité).

---

## 4. Conventions Git
- Branche principale : `main` (toujours propre et compilable).
- Messages de commit au format **Conventional Commits** :
  - `feat(engine): ...`
  - `fix(ws): ...`
  - `docs(architecture): ...`
  - `test(agents): ...`
  - `chore(phase-0): ...`

---

## 5. Définition du « Done » (par jalon)
Un jalon ou une phase n'est considéré comme terminé que lorsque :
1. Les critères d'acceptation dans `docs/ROADMAP.md` sont remplis et cochés.
2. Les commandes de lint, typage, tests et build concernées passent sans erreur.
3. Aucun fichier sensible ou temporaire n'est suivi par Git.
4. `docs/STATE.md` est mis à jour avec le résultat vérifié et la prochaine étape.
