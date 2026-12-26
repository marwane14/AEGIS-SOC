"""FastAPI application entrypoint for AEGIS-SOC."""

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api.routes import router as api_router
from app.api.ws import ws_router


def create_app() -> FastAPI:
    app = FastAPI(
        title="AEGIS-SOC API",
        version="0.1.0",
        description="Real-time Autonomous Red vs Blue Cyber Defense Simulator",
    )
    app.add_middleware(
        CORSMiddleware,
        allow_origins=[
            "http://localhost:5173",
            "http://127.0.0.1:5173",
            "http://localhost:4173",
            "http://127.0.0.1:4173",
        ],
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )
    app.include_router(api_router)
    app.include_router(ws_router)
    return app


app = create_app()
