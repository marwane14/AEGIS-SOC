# AEGIS-SOC — État du Projet (Mémoire vivante)

> Mis à jour à la fin de chaque jalon pour assurer une continuité parfaite entre les sessions Antigravity.

---

## Phase active
- **Phase 0 : Gouvernance, Architecture & Dépôt** → **Terminée**
- **Prochaine étape immédiate** : Validation utilisateur (ou ajout du cahier des charges détaillé / nom final du projet), puis lancement de la **Phase 1 (Moteur de Simulation Backend)**.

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

## Points ouverts / Prérequis avant suite
1. **Optionnel** : préciser tout détail supplémentaire du cahier des charges (scénarios spécifiques, langue du README final : FR / EN / bilingue, nom définitif du projet).
2. *(Note Windows)* Une ancienne entrée mal formée `C:\Program Files\nodejs"` existe dans le `PATH` système ; `C:\Program Files\nodejs` a été ajouté au `PATH` utilisateur pour un fonctionnement immédiat dans tout nouveau terminal.
