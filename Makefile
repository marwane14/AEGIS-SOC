.PHONY: help setup dev backend frontend test lint build-static docker-up docker-down

help:
	@echo "AEGIS-SOC commands:"
	@echo "  make setup         Install backend (uv) and frontend (npm) dependencies"
	@echo "  make dev           Start FastAPI backend + Vite frontend together"
	@echo "  make backend       Start FastAPI backend only (port 8000)"
	@echo "  make frontend      Start Vite frontend only (port 5173)"
	@echo "  make lint          Run ruff lint and TypeScript typecheck"
	@echo "  make test          Run pytest (backend) and vitest (frontend)"
	@echo "  make build-static  Build standalone static frontend (frontend/dist)"
	@echo "  make docker-up     Build and start full stack via docker compose"
	@echo "  make docker-down   Stop docker compose stack"

setup:
	cp -n .env.example .env || true
	cd backend && uv sync
	cd frontend && npm install

dev:
	@cp -n .env.example .env || true
	@trap 'kill 0' EXIT INT TERM; \
	(cd backend && uv run uvicorn app.main:app --host 127.0.0.1 --port 8000) & \
	(cd frontend && npm run dev -- --host 127.0.0.1 --port 5173) & \
	wait

backend:
	cd backend && uv run uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload

frontend:
	cd frontend && npm run dev -- --host 127.0.0.1 --port 5173

lint:
	cd backend && uv run ruff check .
	cd frontend && npm run typecheck

test:
	cd backend && uv run pytest --cov=app/engine --cov-report=term-missing
	cd frontend && npm run test

build-static:
	cd frontend && VITE_STANDALONE=true npm run build

docker-up:
	docker compose up --build

docker-down:
	docker compose down
