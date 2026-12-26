"""Optional OpenAI / OpenAI-compatible provider (OpenRouter, Groq, Mistral, etc.).

Architectural invariant: ZERO imports from FastAPI. API key is sent strictly via
HTTP Authorization header and redacted from any raised error message.
"""

from __future__ import annotations

import asyncio
import time
from typing import Any

import httpx

from app.agents.prompts import build_observation_digest, build_system_prompt
from app.agents.providers.base import (
    AgentDecision,
    LLMProvider,
    ProviderError,
    TokenUsage,
)
from app.agents.providers.parsing import (
    build_retry_feedback,
    build_tactical_summary,
    extract_thinking_and_content,
    parse_raw_tool_calls,
    sanitize_error_message,
    validate_decision_tool_calls,
)
from app.engine.models import Team


class OpenAICompatibleProvider(LLMProvider):
    """Calls `{base_url}/chat/completions` with OpenAI-compatible tool calling."""

    provider_name = "openai"

    def __init__(
        self,
        api_key: str,
        model: str = "gpt-4o-mini",
        base_url: str = "",
        timeout_seconds: float = 45.0,
        max_retries: int = 2,
        temperature: float = 0.2,
        transport: httpx.AsyncBaseTransport | None = None,
    ) -> None:
        self._api_key = api_key
        self.model_name = model
        self.base_url = (base_url.strip() or "https://api.openai.com/v1").rstrip("/")
        self.timeout_seconds = max(5.0, timeout_seconds)
        self.max_retries = max(0, max_retries)
        self.temperature = temperature
        self._client = httpx.AsyncClient(
            timeout=httpx.Timeout(
                connect=10.0,
                read=self.timeout_seconds,
                write=10.0,
                pool=10.0,
            ),
            transport=transport,
        )

    async def aclose(self) -> None:
        await self._client.aclose()

    def _safe_err(self, message: str) -> str:
        return sanitize_error_message(message, secrets=[self._api_key])

    async def decide(
        self,
        team: Team,
        observation: dict[str, Any],
        tool_definitions: list[dict[str, Any]],
    ) -> AgentDecision:
        agent_name = "RED-Operator" if team == Team.RED else "BLUE-Defender"
        messages: list[dict[str, Any]] = [
            {"role": "system", "content": build_system_prompt(team)},
            {"role": "user", "content": build_observation_digest(team, observation)},
        ]

        start_ts = time.perf_counter()
        prompt_tokens = 0
        completion_tokens = 0
        last_error = ""

        for attempt in range(self.max_retries + 1):
            payload = {
                "model": self.model_name,
                "messages": messages,
                "tools": tool_definitions,
                "tool_choice": "auto",
                "max_tokens": 512,
                "temperature": self.temperature,
            }
            try:
                response = await self._client.post(
                    f"{self.base_url}/chat/completions",
                    headers={"Authorization": f"Bearer {self._api_key}"},
                    json=payload,
                )
            except httpx.HTTPError as exc:
                last_error = f"OpenAI-compatible HTTP error: {self._safe_err(str(exc))}"
                if attempt < self.max_retries:
                    await asyncio.sleep(0.5 * (attempt + 1))
                    continue
                raise ProviderError(last_error, retryable=True) from exc

            if response.status_code >= 500:
                last_error = (
                    f"OpenAI-compatible server error {response.status_code}: "
                    f"{self._safe_err(response.text)}"
                )
                if attempt < self.max_retries:
                    await asyncio.sleep(0.5 * (attempt + 1))
                    continue
                raise ProviderError(last_error, retryable=True)

            if response.status_code >= 400:
                raise ProviderError(
                    f"OpenAI-compatible rejected request ({response.status_code}): "
                    f"{self._safe_err(response.text)}",
                    retryable=False,
                )

            try:
                data = response.json()
            except ValueError as exc:
                last_error = (
                    "OpenAI-compatible returned malformed JSON: "
                    f"{self._safe_err(str(exc))}"
                )
                if attempt < self.max_retries:
                    continue
                raise ProviderError(last_error, retryable=True) from exc

            usage = data.get("usage", {}) if isinstance(data, dict) else {}
            prompt_tokens += int(usage.get("prompt_tokens") or 0)
            completion_tokens += int(usage.get("completion_tokens") or 0)

            choices = data.get("choices", []) if isinstance(data, dict) else []
            message = (
                choices[0].get("message", {})
                if choices and isinstance(choices[0], dict)
                else {}
            )
            raw_thinking = message.get("reasoning_content") or message.get("reasoning")
            raw_content = message.get("content")
            thinking, content = extract_thinking_and_content(
                raw_thinking if isinstance(raw_thinking, str) else None,
                raw_content if isinstance(raw_content, str) else None,
            )

            parsed_calls, parse_errors = parse_raw_tool_calls(message.get("tool_calls"), content)
            valid_calls, val_errors = validate_decision_tool_calls(team, parsed_calls)
            all_errors = parse_errors + val_errors

            if valid_calls and not all_errors:
                latency_ms = max(1, int((time.perf_counter() - start_ts) * 1000))
                total_tokens = prompt_tokens + completion_tokens
                return AgentDecision(
                    team=team,
                    agent_name=agent_name,
                    thinking=thinking,
                    summary=build_tactical_summary(content, valid_calls, team),
                    tool_calls=valid_calls,
                    usage=TokenUsage(
                        prompt_tokens=prompt_tokens,
                        completion_tokens=completion_tokens,
                        total_tokens=total_tokens,
                        latency_ms=latency_ms,
                        generation_ms=latency_ms,
                    ),
                )

            if attempt < self.max_retries:
                last_error = "; ".join(all_errors) or "No tool call emitted."
                messages.append(
                    {"role": "assistant", "content": content or "(no tool call emitted)"}
                )
                messages.append(
                    {
                        "role": "user",
                        "content": build_retry_feedback(team, all_errors, tool_definitions),
                    }
                )
                continue

            if all_errors:
                raise ProviderError(
                    f"OpenAI-compatible ({self.model_name}) failed tool validation: "
                    f"{self._safe_err('; '.join(all_errors))}"
                )

            latency_ms = max(1, int((time.perf_counter() - start_ts) * 1000))
            return AgentDecision(
                team=team,
                agent_name=agent_name,
                thinking=thinking,
                summary=build_tactical_summary(content, [], team),
                tool_calls=[],
                usage=TokenUsage(
                    prompt_tokens=prompt_tokens,
                    completion_tokens=completion_tokens,
                    total_tokens=prompt_tokens + completion_tokens,
                    latency_ms=latency_ms,
                    generation_ms=latency_ms,
                ),
            )

        raise ProviderError(
            last_error or f"OpenAI-compatible ({self.model_name}) failed unexpectedly."
        )
