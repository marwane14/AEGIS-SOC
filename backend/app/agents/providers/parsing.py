"""Parsing, validation, retry feedback, and secret sanitization helpers for LLM providers.

Architectural invariant: ZERO imports from FastAPI or HTTP clients.
"""

from __future__ import annotations

import json
import re
from typing import Any

from pydantic import ValidationError

from app.agents.providers.base import ToolCallRequest
from app.engine.models import Team
from app.engine.tools import validate_tool_call

_THINK_TAG_RE = re.compile(r"<(?:think|thought)>\s*(.*?)\s*</(?:think|thought)>", re.I | re.S)
_GEMMA_CTRL_TOKEN_RE = re.compile(
    r"<\|channel>(?:thought\b)?|<\|(?:turn|/?[a-z_]+)>|<[a-z_]+\|>",
    re.I,
)
_FENCED_JSON_RE = re.compile(r"```(?:json)?\s*(.*?)\s*```", re.I | re.S)
_BEARER_RE = re.compile(r"(Bearer\s+)[A-Za-z0-9._\-+/=]+", re.I)
_API_KEY_PARAM_RE = re.compile(r"([?&](?:key|api_key|token)=)[^&\s\"']+", re.I)
_GOOGLE_KEY_RE = re.compile(r"AIza[0-9A-Za-z_\-]{20,}")
_OPENAI_KEY_RE = re.compile(r"sk-[0-9A-Za-z_\-]{16,}")


def extract_thinking_and_content(
    raw_thinking: str | None,
    raw_content: str | None,
) -> tuple[str | None, str]:
    """Separate internal reasoning (`thinking`) from visible tactical `content`."""
    content = (raw_content or "").strip()
    thinking = (raw_thinking or "").strip() or None

    tag_matches = _THINK_TAG_RE.findall(content)
    if tag_matches:
        extracted = "\n".join(m.strip() for m in tag_matches if m.strip())
        if not thinking and extracted:
            thinking = extracted
        content = _THINK_TAG_RE.sub("", content).strip()

    content = _GEMMA_CTRL_TOKEN_RE.sub("", content).strip()
    if thinking:
        thinking = _GEMMA_CTRL_TOKEN_RE.sub("", thinking).strip() or None

    return thinking, content


def _decode_args(raw_args: Any, tool_name: str) -> tuple[dict[str, Any] | None, str | None]:
    if raw_args is None:
        return {}, None
    if isinstance(raw_args, dict):
        return raw_args, None
    if isinstance(raw_args, str):
        text = raw_args.strip()
        if not text:
            return {}, None
        try:
            parsed = json.loads(text)
        except json.JSONDecodeError as exc:
            return None, f"Malformed JSON arguments for tool '{tool_name}': {exc.msg}"
        if not isinstance(parsed, dict):
            return None, f"Arguments for tool '{tool_name}' must be a JSON object."
        return parsed, None
    return None, f"Unsupported arguments type for tool '{tool_name}': {type(raw_args).__name__}"


def _extract_json_tool_candidates_from_content(
    content: str,
) -> tuple[list[ToolCallRequest], list[str]]:
    if not content or "{" not in content:
        return [], []

    blocks: list[str] = [m.strip() for m in _FENCED_JSON_RE.findall(content) if m.strip()]
    if not blocks:
        start = content.find("{")
        end = content.rfind("}")
        if start != -1 and end > start:
            blocks.append(content[start : end + 1].strip())

    calls: list[ToolCallRequest] = []
    errors: list[str] = []
    for block in blocks:
        if not any(k in block for k in ('"tool"', '"name"', "'tool'", "'name'")):
            continue
        try:
            parsed = json.loads(block)
        except json.JSONDecodeError as exc:
            errors.append(f"Malformed JSON tool call in content: {exc.msg}")
            continue
        items = parsed if isinstance(parsed, list) else [parsed]
        for item in items:
            if not isinstance(item, dict):
                continue
            fn_obj = item.get("function") if isinstance(item.get("function"), dict) else item
            name = fn_obj.get("tool") or fn_obj.get("name")
            if not isinstance(name, str) or not name.strip():
                continue
            raw_args = fn_obj.get("args") if "args" in fn_obj else fn_obj.get("arguments")
            args, err = _decode_args(raw_args, name.strip())
            if err:
                errors.append(err)
            elif args is not None:
                calls.append(ToolCallRequest(tool=name.strip(), args=args))
    return calls, errors


def parse_raw_tool_calls(
    raw_tool_calls: Any,
    content: str,
) -> tuple[list[ToolCallRequest], list[str]]:
    """Parse native tool_calls array (Ollama or OpenAI format) with safe JSON content fallback."""
    calls: list[ToolCallRequest] = []
    errors: list[str] = []

    if isinstance(raw_tool_calls, list) and raw_tool_calls:
        for item in raw_tool_calls:
            if not isinstance(item, dict):
                errors.append(f"Tool call entry must be an object, got {type(item).__name__}.")
                continue
            fn_obj = item.get("function") if isinstance(item.get("function"), dict) else item
            raw_name = fn_obj.get("name") or fn_obj.get("tool")
            if not isinstance(raw_name, str) or not raw_name.strip():
                errors.append("Tool call missing valid function name.")
                continue
            name = raw_name.strip()
            raw_args = fn_obj.get("arguments") if "arguments" in fn_obj else fn_obj.get("args")
            args, err = _decode_args(raw_args, name)
            if err:
                errors.append(err)
                continue
            calls.append(ToolCallRequest(tool=name, args=args or {}))
        return calls, errors

    return _extract_json_tool_candidates_from_content(content)


def validate_decision_tool_calls(
    team: Team,
    calls: list[ToolCallRequest],
    *,
    max_calls: int = 2,
) -> tuple[list[ToolCallRequest], list[str]]:
    """Validate parsed tool calls against role allowlists and Pydantic schemas."""
    valid: list[ToolCallRequest] = []
    errors: list[str] = []

    for call in calls[:max_calls]:
        try:
            validated = validate_tool_call(team, call.tool, call.args)
            normalized_args = validated.model_dump(mode="json", exclude_none=True)
            valid.append(ToolCallRequest(tool=call.tool, args=normalized_args))
        except (PermissionError, ValueError, ValidationError) as exc:
            if isinstance(exc, ValidationError):
                first = exc.errors()[0]
                loc = ".".join(str(p) for p in first.get("loc", ()))
                msg = f"Invalid args for '{call.tool}' ({loc}): {first.get('msg', 'invalid')}"
            else:
                msg = str(exc)
            errors.append(msg)

    return valid, errors


def _format_allowed_tools(tool_definitions: list[dict[str, Any]]) -> str:
    parts: list[str] = []
    for entry in tool_definitions:
        fn = entry.get("function", {})
        name = fn.get("name")
        if not name:
            continue
        params = fn.get("parameters", {})
        required = params.get("required") or list((params.get("properties") or {}).keys())
        parts.append(f"{name}({', '.join(required)})")
    return ", ".join(parts)


def build_retry_feedback(
    team: Team,
    errors: list[str],
    tool_definitions: list[dict[str, Any]],
    *,
    hit_token_limit: bool = False,
) -> str:
    """Build a crisp corrective feedback message for a bounded retry attempt."""
    allowed = _format_allowed_tools(tool_definitions)
    error_line = "; ".join(errors) if errors else "No tool call was emitted."
    lines = [
        f"Correction required for {team.value.upper()} turn: {error_line}",
        f"Allowed tools and required arguments: {allowed}.",
        "Emit EXACTLY ONE valid tool call now using exact node IDs from the observation.",
    ]
    if hit_token_limit:
        lines.append(
            "Previous response hit the token limit during thinking. "
            "Skip lengthy reasoning and emit the tool call immediately."
        )
    return " ".join(lines)


def build_tactical_summary(
    content: str,
    calls: list[ToolCallRequest],
    team: Team,
) -> str:
    """Build a clean, concise 1-2 sentence summary without JSON blobs or think tags."""
    cleaned = _THINK_TAG_RE.sub("", content or "")
    cleaned = _FENCED_JSON_RE.sub("", cleaned).strip()
    if cleaned.startswith("{") and cleaned.endswith("}"):
        cleaned = ""
    cleaned = " ".join(cleaned.split())
    if cleaned:
        if len(cleaned) > 220:
            return cleaned[:217].rstrip() + "..."
        return cleaned

    if calls:
        first = calls[0]
        arg_text = ", ".join(f"{k}='{v}'" for k, v in first.args.items())
        return f"Executing {first.tool}({arg_text})."

    role = "Red Team" if team == Team.RED else "Blue Team"
    return f"{role} holding position; no immediate action emitted."


def sanitize_error_message(text: str, secrets: list[str] | None = None) -> str:
    """Redact API keys, bearer tokens, and truncate error strings safely."""
    sanitized = str(text or "")
    if secrets:
        for secret in secrets:
            if secret and len(secret) >= 6:
                sanitized = sanitized.replace(secret, "[REDACTED]")
    sanitized = _BEARER_RE.sub(r"\1[REDACTED]", sanitized)
    sanitized = _API_KEY_PARAM_RE.sub(r"\1[REDACTED]", sanitized)
    sanitized = _GOOGLE_KEY_RE.sub("[REDACTED]", sanitized)
    sanitized = _OPENAI_KEY_RE.sub("[REDACTED]", sanitized)
    sanitized = " ".join(sanitized.split())
    if len(sanitized) > 240:
        return sanitized[:237] + "..."
    return sanitized
