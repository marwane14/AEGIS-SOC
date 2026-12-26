"""Abstract LLMProvider interface and structured decision models."""

from __future__ import annotations

from abc import ABC, abstractmethod
from typing import Any

from pydantic import BaseModel, Field

from app.engine.models import Team


class ToolCallRequest(BaseModel):
    tool: str
    args: dict[str, Any] = Field(default_factory=dict)


class TokenUsage(BaseModel):
    prompt_tokens: int = 0
    completion_tokens: int = 0
    total_tokens: int = 0
    latency_ms: int = 0
    estimated_cost_usd: float = 0.0


class AgentDecision(BaseModel):
    team: Team
    agent_name: str
    thinking: str | None = None
    summary: str
    tool_calls: list[ToolCallRequest] = Field(default_factory=list)
    usage: TokenUsage = Field(default_factory=TokenUsage)


class LLMProvider(ABC):
    """Unified async interface implemented by Demo, Ollama, Gemini, and OpenAI providers."""

    provider_name: str = "base"
    model_name: str = "unknown"

    @abstractmethod
    async def decide(
        self,
        team: Team,
        observation: dict[str, Any],
        tool_definitions: list[dict[str, Any]],
    ) -> AgentDecision:
        """Produce a structured tactical decision from a fog-of-war observation."""
