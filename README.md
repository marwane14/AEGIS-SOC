<div align="center">

# AEGIS-SOC

**Simulateur interactif de Centre de Cyberdéfense (SOC) multi-agents en temps réel**

*Red Team vs Blue Team pilotés par des agents IA autonomes — Supervision temps réel & Human-in-the-Loop*

[![Python 3.13](https://img.shields.io/badge/Python-3.13-3776AB?logo=python&logoColor=white)](https://www.python.org/)
[![FastAPI](https://img.shields.io/badge/FastAPI-009688?logo=fastapi&logoColor=white)](https://fastapi.tiangolo.com/)
[![React](https://img.shields.io/badge/React_19-61DAFB?logo=react&logoColor=black)](https://react.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Ollama](https://img.shields.io/badge/Ollama-Local_AI-000000?logo=ollama&logoColor=white)](https://ollama.com/)
[![License: MIT](https://img.shields.io/badge/License-MIT-10B981.svg)](LICENSE)

> **Statut du projet** : **Phase 0 terminée** (gouvernance, architecture et dépôt prêts). Le code du moteur (Phase 1) et de l'interface tactique (Phase 2) arrive prochainement.

</div>

---

<!-- HERO VIDEO PLACEHOLDER
Pour afficher la vidéo de démonstration (45–60s, 1080p) en tête de README sur GitHub :
1. Enregistrer le rendu et placer le fichier dans `docs/media/demo.mp4` (ou `.webm`).
2. Sur GitHub, glisser-déposer la vidéo dans l'éditeur du README pour obtenir une URL CDN GitHub native, ou utiliser la balise ci-dessous :

<p align="center">
  <video src="docs/media/demo.mp4" controls autoplay muted loop playsinline width="100%"></video>
</p>
-->

> **Aperçu vidéo** — *Emplacement réservé pour la vidéo de démonstration HD (45–60 s) : `docs/media/demo.mp4` (ajoutée en Phase 4).*

---

## À propos

**AEGIS-SOC** met en scène une crise cyber dans une infrastructure d'entreprise **100 % simulée** (DMZ → Bastion → App/API → Active Directory → Base de données critique) :

- **Red Team IA** : reconnaît la topologie, exploite des vulnérabilités simulées, récolte des identifiants, progresse latéralement et tente l'exfiltration selon la kill chain MITRE ATT&CK.
- **Blue Team IA** : surveille les journaux SIEM/EDR, déploie des règles de détection, révoque des accès compromis, applique des correctifs et demande une validation humaine avant toute action à fort impact métier.
- **Opérateur Humain (Double mode)** :
  - *Mode Supervision* (par défaut, idéal pour l'observation et la démo) : Play/Pause, vitesse (`0.5x` / `1x` / `2x`), choix du scénario et injection d'événements.
  - *Mode Override Tactique (Human-in-the-Loop)* : clic sur un nœud pour agir directement ou approuver/refuser les isolations critiques proposées par la Blue Team.

> **Avertissement sécurité** : AEGIS-SOC est un simulateur purement virtuel à visée pédagogique et de démonstration. Aucun scan réseau réel, exploit ou commande système offensive n'est exécuté.

---

## Architecture

```mermaid
flowchart LR
    subgraph Frontend["Frontend — React 19 / TS / Vite"]
        HUD["Salle de contrôle Dark Tactical\n(Topologie animée · War-Room · SIEM)"]
        Adapter["DataSourceAdapter\n(WebSocket Live / Replay autonome)"]
        HUD <--> Adapter
    end

    subgraph Backend["Backend — FastAPI / Python 3.13 (uv)"]
        API["API REST & WebSocket"]
        Engine["Moteur de Simulation Déterministe\n(Graphe · Ticks · MITRE · Scores)"]
        Tools["Catalogue d'Outils Pydantic\n(Red / Blue / Humain)"]
        Orch["Orchestrateur Multi-Agents\n(Budget · Thinking stream)"]
        API <--> Engine
        Engine <--> Tools
        Orch --> Tools
    end

    subgraph Providers["Providers IA interchangeables"]
        Demo["Demo Heuristique\n(0 clé API)"]
        Ollama["Ollama Local\ngemma4:12b / qwen3.5:4b"]
        Cloud["Gemini / OpenAI-compatible\n(Optionnel)"]
    end

    Adapter <-->|WebSocket JSON| API
    Orch --> Demo
    Orch --> Ollama
    Orch --> Cloud
```

---

## 3 modes d'accès (zéro barrière)

| Mode | Clé API / GPU | Public cible | Description |
| :--- | :---: | :--- | :--- |
| **Web Demo (Replay / Standalone)** | Non | Visiteurs GitHub | Interface déployable gratuitement (GitHub Pages / Vercel) rejouant de vraies crises LLM et le mode Démo sans backend. |
| **Local Démo** | Non | Développeurs | Stack complète en local avec agents heuristiques déterministes utilisant exactement les mêmes outils et événements. |
| **Local Live AI** | Ollama / Cloud | Passionnés IA | Agents LLM autonomes avec flux de raisonnement (`thinking`) et *tool calling* validé. |

### Optimisation IA locale (Ollama)

D'après les benchmarks matériels locaux intégrés au projet, tous les agents Red/Blue partagent **le même modèle résident** (`keep_alive=10m`, `num_ctx=4096`) afin d'éviter tout rechargement VRAM entre deux tours :

| Profil | Modèle | Contexte (`num_ctx`) | VRAM estimée | Rôle |
| :--- | :--- | :---: | :---: | :--- |
| **Principal** | `gemma4:12b` | `4096` | ~7,9 Gio | Raisonnement tactique avancé et *tool calling* fiable (~17,9 tok/s) |
| **Éco** | `qwen3.5:4b` | `4096` | ~3,0 Gio | Alternative légère et rapide (chargement ~9,2 s) |

---

## Démarrage rapide (cible Phase 1–2)

> *Les commandes ci-dessous seront actives dès la finalisation des Phases 1 et 2.*

```powershell
# 1. Configurer l'environnement (optionnel pour le mode Demo)
Copy-Item .env.example .env

# 2. Backend (FastAPI + uv)
cd backend
uv sync
uv run uvicorn app.main:app --reload

# 3. Frontend (React + Vite — nécessite Node.js LTS)
cd ..\frontend
npm install
npm run dev
```

---

## Structure du dépôt

```text
AEGIS-SOC/
├── AGENTS.md              # Règles de projet chargées par Antigravity
├── .env.example           # Modèle de configuration (sans secrets)
├── LICENSE                # Licence MIT
├── docs/
│   ├── ARCHITECTURE.md    # Blueprint technique, outils, contrats WebSocket
│   ├── ROADMAP.md         # Feuille de route P0 → P4 et critères d'acceptation
│   ├── STATE.md           # Mémoire vivante entre sessions
│   ├── RULES.md           # Standards de qualité, tests et sécurité
│   └── media/             # Vidéo et captures de démonstration README
├── scenarios/             # Scénarios de crise YAML/JSON & Replays enregistrés
├── backend/               # Moteur temps réel, orchestrateur LLM, API & pytest
└── frontend/              # Interface tactique SOC React/TS & vitest
```

---

## Documentation de pilotage

- [Architecture technique](docs/ARCHITECTURE.md)
- [Feuille de route (Roadmap)](docs/ROADMAP.md)
- [État courant du projet](docs/STATE.md)
- [Règles d'ingénierie et sécurité](docs/RULES.md)

## Licence

Distribué sous licence [MIT](LICENSE).
