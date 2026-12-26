"""Native Ollama `/api/chat` provider optimized for single-resident-model VRAM discipline.

Architectural invariant: ZERO imports from FastAPI.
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


class OllamaProvider(LLMProvider):
    """Uses Ollama native `/api/chat` to separate `thinking` and `tool_calls` cleanly.

    Both Red Team and Blue Team share the single resident `model` kept in VRAM via
    `keep_alive` and capped to `num_ctx`/`num_predict` to eliminate VRAM thrashing.
    """

    provider_name = "ollama"

    def __init__(
        self,
        base_url: str = "http://localhost:11434",
        model: str = "gemma4:12b",
        num_ctx: int = 4096,
        num_predict: int = 512,
        keep_alive: str = "10m",
        timeout_seconds: float = 60.0,
        max_retries: int = 2,
        temperature: float = 0.2,
        enable_thinking: bool = True,
        transport: httpx.AsyncBaseTransport | None = None,
    ) -> None:
        self.base_url = base_url.rstrip("/")
        self.model_name = model
        self.num_ctx = max(512, num_ctx)
        self.num_predict = max(64, num_predict)
        self.keep_alive = keep_alive
        self.timeout_seconds = max(5.0, timeout_seconds)
        self.max_retries = max(0, max_retries)
        self.temperature = temperature
        self._thinking_supported = enable_thinking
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
        eval_duration_ns = 0
        last_error = ""
        use_think_override: bool | None = None
        connect_attempts = 0
        attempt = 0

        while attempt <= self.max_retries:
            use_think = (
                self._thinking_supported if use_think_override is None else use_think_override
            )
            payload: dict[str, Any] = {
                "model": self.model_name,
                "messages": messages,
                "tools": tool_definitions,
                "stream": False,
                "keep_alive": self.keep_alive,
                "options": {
                    "num_ctx": self.num_ctx,
                    "num_predict": self.num_predict,
                    "temperature": self.temperature,
                },
            }
            if self._thinking_supported:
                payload["think"] = use_think

            try:
                response = await self._client.post(f"{self.base_url}/api/chat", json=payload)
            except httpx.ConnectError as exc:
                connect_attempts += 1
                last_error = (
                    f"Ollama unreachable at {self.base_url}: "
                    f"{sanitize_error_message(str(exc))}"
                )
                if connect_attempts <= 1:
                    await asyncio.sleep(0.3)
                    continue
                raise ProviderError(last_error, retryable=False) from exc
            except httpx.TimeoutException as exc:
                last_error = (
                    f"Ollama request timed out after {self.timeout_seconds:.0f}s "
                    f"({self.model_name})"
                )
                if attempt < self.max_retries:
                    await asyncio.sleep(0.5 * (attempt + 1))
                    attempt += 1
                    continue
                raise ProviderError(last_error, retryable=True) from exc
            except httpx.HTTPError as exc:
                last_error = f"Ollama HTTP error: {sanitize_error_message(str(exc))}"
                if attempt < self.max_retries:
                    await asyncio.sleep(0.5 * (attempt + 1))
                    attempt += 1
                    continue
                raise ProviderError(last_error, retryable=True) from exc

            # Graceful fallback if a model rejects `think: true` with HTTP 400
            if response.status_code == 400 and use_think:
                body_lower = response.text.lower()
                if "think" in body_lower:
                    self._thinking_supported = False
                    use_think_override = False
                    continue

            if response.status_code >= 500:
                last_error = (
                    f"Ollama server error {response.status_code}: "
                    f"{sanitize_error_message(response.text)}"
                )
                if attempt < self.max_retries:
                    await asyncio.sleep(0.5 * (attempt + 1))
                    attempt += 1
                    continue
                raise ProviderError(last_error, retryable=True)

            if response.status_code >= 400:
                raise ProviderError(
                    f"Ollama rejected request ({response.status_code}): "
                    f"{sanitize_error_message(response.text)}",
                    retryable=False,
                )

            try:
                data = response.json()
            except ValueError as exc:
                last_error = f"Ollama returned malformed JSON response: {exc}"
                if attempt < self.max_retries:
                    attempt += 1
                    continue
                raise ProviderError(last_error, retryable=True) from exc

            if not isinstance(data, dict):
                last_error = "Ollama returned a non-object JSON payload."
                if attempt < self.max_retries:
                    attempt += 1
                    continue
                raise ProviderError(last_error, retryable=True)

            prompt_tokens += int(data.get("prompt_eval_count") or 0)
            completion_tokens += int(data.get("eval_count") or 0)
            eval_duration_ns += int(data.get("eval_duration") or 0)
            done_reason = str(data.get("done_reason") or "").lower()

            message = data.get("message")
            if not isinstance(message, dict):
                last_error = "Ollama response missing 'message' object."
                if attempt < self.max_retries:
                    attempt += 1
                    continue
                raise ProviderError(last_error, retryable=True)

            raw_thinking = message.get("thinking")
            raw_content = message.get("content")
            thinking, content = extract_thinking_and_content(
                raw_thinking if isinstance(raw_thinking, str) else None,
                raw_content if isinstance(raw_content, str) else None,
            )

            parsed_calls, parse_errors = parse_raw_tool_calls(message.get("tool_calls"), content)
            valid_calls, val_errors = validate_decision_tool_calls(team, parsed_calls)
            all_errors = parse_errors + val_errors

            hit_limit = done_reason == "length" and not valid_calls
            needs_retry = bool(all_errors) or (
                not valid_calls and (hit_limit or attempt == 0)
            )

            if valid_calls and not all_errors:
                latency_ms = max(1, int((time.perf_counter() - start_ts) * 1000))
                generation_ms = (
                    max(1, eval_duration_ns // 1_000_000) if eval_duration_ns > 0 else latency_ms
                )
                total_tokens = prompt_tokens + completion_tokens
                if total_tokens == 0:
                    total_tokens = max(1, len(content) // 4)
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
                        generation_ms=generation_ms,
                        estimated_cost_usd=0.0,
                    ),
                )

            if needs_retry and attempt < self.max_retries:
                last_error = "; ".join(all_errors) if all_errors else (
                    "Hit token limit before tool call." if hit_limit else "No tool call emitted."
                )
                assistant_msg: dict[str, Any] = {
                    "role": "assistant",
                    "content": content or "(no tool call emitted)",
                }
                messages.append(assistant_msg)
                messages.append(
                    {
                        "role": "user",
                        "content": build_retry_feedback(
                            team,
                            all_errors,
                            tool_definitions,
                            hit_token_limit=hit_limit,
                        ),
                    }
                )
                if hit_limit:
                    # Dedicate retry num_predict=512 budget directly to emitting the tool call
                    use_think_override = False
                attempt += 1
                continue

            if all_errors:
                raise ProviderError(
                    f"Ollama ({self.model_name}) failed tool validation after retries: "
                    + sanitize_error_message("; ".join(all_errors))
                )

            if hit_limit:
                raise ProviderError(
                    f"Ollama ({self.model_name}) exhausted num_predict={self.num_predict} "
                    "without emitting a tool call."
                )

            # Clean hold-position turn (done_reason == "stop", zero errors, zero tool calls)
            latency_ms = max(1, int((time.perf_counter() - start_ts) * 1000))
            generation_ms = (
                max(1, eval_duration_ns // 1_000_000) if eval_duration_ns > 0 else latency_ms
            )
            total_tokens = prompt_tokens + completion_tokens
            if total_tokens == 0:
                total_tokens = max(1, len(content) // 4)
            return AgentDecision(
                team=team,
                agent_name=agent_name,
                thinking=thinking,
                summary=build_tactical_summary(content, [], team),
                tool_calls=[],
                usage=TokenUsage(
                    prompt_tokens=prompt_tokens,
                    completion_tokens=completion_tokens,
                    total_tokens=total_tokens,
                    latency_ms=latency_ms,
                    generation_ms=generation_ms,
                    estimated_cost_usd=0.0,
                ),
            )

        raise ProviderError(last_error or f"Ollama ({self.model_name}) failed unexpectedly.")


async def check_ollama_status(
    base_url: str,
    configured_model: str,
    timeout_s: float = 2.0,
    transport: httpx.AsyncBaseTransport | None = None,
) -> dict[str, Any]:
    """Probe Ollama `/api/tags` with a short timeout and return safe status metadata."""
    clean_url = base_url.rstrip("/")
    try:
        async with httpx.AsyncClient(
            timeout=httpx.Timeout(
                connect=timeout_s, read=timeout_s, write=timeout_s, pool=timeout_s
            ),
            transport=transport,
        ) as client:
            resp = await client.get(f"{clean_url}/api/tags")
            resp.raise_for_status()
            payload = resp.json()
            models_raw = payload.get("models", []) if isinstance(payload, dict) else []
            installed = [
                str(entry.get("name"))
                for entry in models_raw
                if isinstance(entry, dict) and entry.get("name")
            ]
            return {
                "available": True,
                "base_url": clean_url,
                "configured_model": configured_model,
                "installed_models": installed,
                "error": None,
            }
    except (httpx.HTTPError, ValueError) as exc:
        return {
            "available": False,
            "base_url": clean_url,
            "configured_model": configured_model,
            "installed_models": [],
            "error": sanitize_error_message(str(exc)),
        }
