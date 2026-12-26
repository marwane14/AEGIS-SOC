"""Factory for instantiating the configured AEGIS-SOC LLMProvider.

Architectural invariant: ZERO imports from FastAPI.
"""

from __future__ import annotations

from app.agents.providers.base import LLMProvider
from app.agents.providers.demo import DemoHeuristicProvider
from app.agents.providers.gemini import GeminiProvider
from app.agents.providers.ollama import OllamaProvider
from app.agents.providers.openai_compat import OpenAICompatibleProvider
from app.config import Settings


def create_provider(
    mode: str,
    seed: int,
    cfg: Settings,
    model_override: str | None = None,
) -> LLMProvider:
    """Instantiate the provider for `mode`, enforcing config/key checks cleanly."""
    normalized = (mode or "demo").lower()
    if normalized in ("demo", "replay"):
        return DemoHeuristicProvider(seed=seed)

    if normalized == "ollama":
        selected_model = (model_override or "").strip() or cfg.ollama_model
        return OllamaProvider(
            base_url=cfg.ollama_base_url,
            model=selected_model,
            num_ctx=cfg.ollama_num_ctx,
            num_predict=cfg.ollama_num_predict,
            keep_alive=cfg.ollama_keep_alive,
            timeout_seconds=cfg.ollama_timeout_seconds,
            max_retries=cfg.llm_max_retries,
        )

    if normalized == "gemini":
        if not cfg.gemini_api_key.strip():
            raise ValueError("GEMINI_API_KEY is not configured in environment.")
        selected_model = (model_override or "").strip() or cfg.gemini_model
        return GeminiProvider(
            api_key=cfg.gemini_api_key.strip(),
            model=selected_model,
            max_retries=cfg.llm_max_retries,
        )

    if normalized == "openai":
        if not cfg.openai_api_key.strip():
            raise ValueError("OPENAI_API_KEY is not configured in environment.")
        selected_model = (model_override or "").strip() or cfg.openai_model
        return OpenAICompatibleProvider(
            api_key=cfg.openai_api_key.strip(),
            model=selected_model,
            base_url=cfg.openai_base_url,
            max_retries=cfg.llm_max_retries,
        )

    raise ValueError(f"Unsupported simulation mode/provider: '{mode}'.")
