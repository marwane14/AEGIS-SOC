"""Optional Google Gemini REST provider for AEGIS-SOC.

Architectural invariant: ZERO imports from FastAPI. API key is sent strictly via
HTTP header (`x-goog-api-key`) and redacted from any raised error message.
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
    ToolCallRequest,
)
from app.agents.providers.parsing import (
    build_retry_feedback,
    build_tactical_summary,
    extract_thinking_and_content,
    sanitize_error_message,
    validate_decision_tool_calls,
)
from app.engine.models import Team


def _clean_gemini_schema(schema: dict[str, Any]) -> dict[str, Any]:
    cleaned: dict[str, Any] = {}
    for key, value in schema.items():
        if key in ("title", "additionalProperties", "default"):
            continue
        if key == "properties" and isinstance(value, dict):
            cleaned["properties"] = {
                k: _clean_gemini_schema(v) for k, v in value.items() if isinstance(v, dict)
            }
        elif key == "items" and isinstance(value, dict):
            cleaned["items"] = _clean_gemini_schema(value)
        else:
            cleaned[key] = value
    return cleaned


def _to_gemini_tools(tool_definitions: list[dict[str, Any]]) -> list[dict[str, Any]]:
    declarations: list[dict[str, Any]] = []
    for item in tool_definitions:
        fn = item.get("function", {})
        name = fn.get("name")
        if not name:
            continue
        params = fn.get("parameters", {"type": "object", "properties": {}})
        declarations.append(
            {
                "name": name,
                "description": fn.get("description", ""),
                "parameters": _clean_gemini_schema(params),
            }
        )
    return [{"functionDeclarations": declarations}]


class GeminiProvider(LLMProvider):
    """Calls Gemini `generateContent` REST endpoint with function calling."""

    provider_name = "gemini"

    def __init__(
        self,
        api_key: str,
        model: str = "gemini-2.5-flash",
        timeout_seconds: float = 45.0,
        max_retries: int = 2,
        temperature: float = 0.2,
        transport: httpx.AsyncBaseTransport | None = None,
    ) -> None:
        self._api_key = api_key
        self.model_name = model
        self.timeout_seconds = max(5.0, timeout_seconds)
        self.max_retries = max(0, max_retries)
        self.temperature = temperature
        self._endpoint = (
            f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"
        )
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
        system_prompt = build_system_prompt(team)
        contents: list[dict[str, Any]] = [
            {
                "role": "user",
                "parts": [{"text": build_observation_digest(team, observation)}],
            }
        ]
        gemini_tools = _to_gemini_tools(tool_definitions)

        start_ts = time.perf_counter()
        prompt_tokens = 0
        completion_tokens = 0
        last_error = ""

        for attempt in range(self.max_retries + 1):
            payload = {
                "systemInstruction": {"parts": [{"text": system_prompt}]},
                "contents": contents,
                "tools": gemini_tools,
                "generationConfig": {
                    "temperature": self.temperature,
                    "maxOutputTokens": 512,
                },
            }
            try:
                response = await self._client.post(
                    self._endpoint,
                    headers={"x-goog-api-key": self._api_key},
                    json=payload,
                )
            except httpx.HTTPError as exc:
                last_error = f"Gemini HTTP error: {self._safe_err(str(exc))}"
                if attempt < self.max_retries:
                    await asyncio.sleep(0.5 * (attempt + 1))
                    continue
                raise ProviderError(last_error, retryable=True) from exc

            if response.status_code >= 500:
                last_error = (
                    f"Gemini server error {response.status_code}: "
                    f"{self._safe_err(response.text)}"
                )
                if attempt < self.max_retries:
                    await asyncio.sleep(0.5 * (attempt + 1))
                    continue
                raise ProviderError(last_error, retryable=True)

            if response.status_code >= 400:
                raise ProviderError(
                    f"Gemini rejected request ({response.status_code}): "
                    f"{self._safe_err(response.text)}",
                    retryable=False,
                )

            try:
                data = response.json()
            except ValueError as exc:
                last_error = f"Gemini returned malformed JSON: {self._safe_err(str(exc))}"
                if attempt < self.max_retries:
                    continue
                raise ProviderError(last_error, retryable=True) from exc

            usage_meta = data.get("usageMetadata", {}) if isinstance(data, dict) else {}
            prompt_tokens += int(usage_meta.get("promptTokenCount") or 0)
            completion_tokens += int(usage_meta.get("candidatesTokenCount") or 0)

            candidates = data.get("candidates", []) if isinstance(data, dict) else []
            parts = (
                candidates[0].get("content", {}).get("parts", [])
                if candidates and isinstance(candidates[0], dict)
                else []
            )

            thought_chunks: list[str] = []
            text_chunks: list[str] = []
            parsed_calls: list[ToolCallRequest] = []
            for part in parts:
                if not isinstance(part, dict):
                    continue
                if "functionCall" in part and isinstance(part["functionCall"], dict):
                    fc = part["functionCall"]
                    name = fc.get("name")
                    args = fc.get("args") if isinstance(fc.get("args"), dict) else {}
                    if isinstance(name, str) and name.strip():
                        parsed_calls.append(ToolCallRequest(tool=name.strip(), args=args))
                elif isinstance(part.get("text"), str):
                    if part.get("thought") is True:
                        thought_chunks.append(part["text"])
                    else:
                        text_chunks.append(part["text"])

            thinking, content = extract_thinking_and_content(
                "\n".join(thought_chunks) or None,
                "\n".join(text_chunks) or None,
            )
            valid_calls, val_errors = validate_decision_tool_calls(team, parsed_calls)

            if valid_calls and not val_errors:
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
                last_error = "; ".join(val_errors) or "No tool call emitted."
                contents.append(
                    {"role": "model", "parts": [{"text": content or "(no tool call emitted)"}]}
                )
                contents.append(
                    {
                        "role": "user",
                        "parts": [
                            {
                                "text": build_retry_feedback(
                                    team, val_errors, tool_definitions
                                )
                            }
                        ],
                    }
                )
                continue

            if val_errors:
                raise ProviderError(
                    f"Gemini ({self.model_name}) failed tool validation: "
                    f"{self._safe_err('; '.join(val_errors))}"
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

        raise ProviderError(last_error or f"Gemini ({self.model_name}) failed unexpectedly.")
