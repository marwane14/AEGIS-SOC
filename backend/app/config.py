"""Runtime settings loaded from environment variables (no hardcoded secrets)."""

from pathlib import Path
from typing import Literal

from pydantic_settings import BaseSettings, SettingsConfigDict

REPO_ROOT = Path(__file__).resolve().parents[2]


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=str(REPO_ROOT / ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    llm_provider: Literal["demo", "ollama", "gemini", "openai"] = "demo"

    ollama_base_url: str = "http://localhost:11434"
    ollama_model: str = "gemma4:12b"
    ollama_num_ctx: int = 4096
    ollama_num_predict: int = 512
    ollama_keep_alive: str = "10m"
    ollama_timeout_seconds: float = 60.0
    llm_max_retries: int = 2

    gemini_api_key: str = ""
    gemini_model: str = "gemini-2.5-flash"

    openai_api_key: str = ""
    openai_base_url: str = ""
    openai_model: str = "gpt-4o-mini"

    sim_max_llm_calls: int = 60
    sim_tick_ms: int = 500
    sim_agent_interval_ticks: int = 4

    backend_host: str = "127.0.0.1"
    backend_port: int = 8000
    frontend_port: int = 5173

    scenarios_dir: Path = REPO_ROOT / "scenarios"
    replays_dir: Path = REPO_ROOT / "scenarios" / "replays"


settings = Settings()
