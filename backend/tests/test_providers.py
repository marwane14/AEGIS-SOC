"""Unit and integration tests for LLM providers, parsing, retry/fallback, and status route."""

from __future__ import annotations

import ast
import json
from pathlib import Path
from typing import Any

import httpx
import pytest
from fastapi.testclient import TestClient

from app.agents.orchestrator import AgentOrchestrator
from app.agents.providers import (
    DemoHeuristicProvider,
    GeminiProvider,
    OllamaProvider,
    OpenAICompatibleProvider,
    ProviderError,
    check_ollama_status,
)
from app.agents.providers.parsing import sanitize_error_message
from app.api.schemas import OllamaStatusResponse
from app.config import settings
from app.engine.engine import SimulationEngine
from app.engine.models import Team
from app.engine.scenarios import load_scenario
from app.engine.tools import get_tool_definitions_for_team
from app.main import app


def test_providers_have_zero_fastapi_imports() -> None:
    providers_dir = Path(__file__).resolve().parents[1] / "app" / "agents" / "providers"
    forbidden = {"fastapi", "starlette"}
    for py_file in providers_dir.glob("*.py"):
        tree = ast.parse(py_file.read_text(encoding="utf-8"))
        for node in ast.walk(tree):
            if isinstance(node, ast.Import):
                for alias in node.names:
                    assert alias.name.split(".")[0] not in forbidden, f"{py_file}: {alias.name}"
            elif isinstance(node, ast.ImportFrom) and node.module:
                assert node.module.split(".")[0] not in forbidden, f"{py_file}: {node.module}"


def _hospital_obs(team: Team) -> tuple[dict[str, Any], list[dict[str, Any]]]:
    scenario = load_scenario("hospital-ransomware", settings.scenarios_dir)
    engine = SimulationEngine(scenario, mode="ollama", seed=42)
    obs = engine.get_red_observation() if team == Team.RED else engine.get_blue_observation()
    return obs, get_tool_definitions_for_team(team)


@pytest.mark.asyncio
async def test_ollama_native_payload_single_model_and_thinking_separation() -> None:
    captured_requests: list[dict[str, Any]] = []

    def handler(request: httpx.Request) -> httpx.Response:
        assert request.url.path == "/api/chat"
        body = json.loads(request.content.decode("utf-8"))
        captured_requests.append(body)
        if len(captured_requests) == 1:
            return httpx.Response(
                200,
                json={
                    "done_reason": "stop",
                    "prompt_eval_count": 320,
                    "eval_count": 48,
                    "message": {
                        "role": "assistant",
                        "thinking": "We hold ws-reception; harvest credentials next.",
                        "content": "Harvesting cached tokens on ws-reception.",
                        "tool_calls": [
                            {
                                "function": {
                                    "name": "harvest_credentials",
                                    "arguments": {"target_node": "ws-reception"},
                                }
                            }
                        ],
                    },
                },
            )
        return httpx.Response(
            200,
            json={
                "done_reason": "stop",
                "prompt_eval_count": 340,
                "eval_count": 42,
                "message": {
                    "role": "assistant",
                    "content": (
                        "<think>Suspicious alert on ws-reception; inspect logs.</think>\n"
                        "Inspecting forensic logs on ws-reception."
                    ),
                    "tool_calls": [
                        {
                            "function": {
                                "name": "inspect_node_logs",
                                "arguments": json.dumps({"node_id": "ws-reception"}),
                            }
                        }
                    ],
                },
            },
        )

    provider = OllamaProvider(
        base_url="http://localhost:11434",
        model="gemma4:12b",
        num_ctx=4096,
        num_predict=512,
        keep_alive="10m",
        transport=httpx.MockTransport(handler),
    )
    try:
        red_obs, red_tools = _hospital_obs(Team.RED)
        red_dec = await provider.decide(Team.RED, red_obs, red_tools)
        blue_obs, blue_tools = _hospital_obs(Team.BLUE)
        blue_dec = await provider.decide(Team.BLUE, blue_obs, blue_tools)
    finally:
        await provider.aclose()

    assert len(captured_requests) == 2
    for req in captured_requests:
        assert req["model"] == "gemma4:12b"
        assert req["stream"] is False
        assert req["keep_alive"] == "10m"
        assert req["options"]["num_ctx"] == 4096
        assert req["options"]["num_predict"] == 512
        assert req["think"] is True

    assert red_dec.thinking == "We hold ws-reception; harvest credentials next."
    assert red_dec.tool_calls[0].tool == "harvest_credentials"
    assert red_dec.tool_calls[0].args == {"target_node": "ws-reception"}
    assert red_dec.usage.total_tokens == 368

    assert blue_dec.thinking == "Suspicious alert on ws-reception; inspect logs."
    assert "<think>" not in blue_dec.summary
    assert blue_dec.tool_calls[0].tool == "inspect_node_logs"
    assert blue_dec.tool_calls[0].args == {"node_id": "ws-reception"}


@pytest.mark.asyncio
async def test_ollama_retries_on_malformed_json_and_out_of_scope_tool() -> None:
    calls = {"n": 0}

    def handler(request: httpx.Request) -> httpx.Response:
        calls["n"] += 1
        if calls["n"] == 1:
            return httpx.Response(
                200,
                json={
                    "done_reason": "stop",
                    "message": {
                        "role": "assistant",
                        "content": "",
                        "tool_calls": [
                            {"function": {"name": "scan_subnet", "arguments": "{broken json"}}
                        ],
                    },
                },
            )
        if calls["n"] == 2:
            # Red illegally asks for Blue tool `isolate_host`
            return httpx.Response(
                200,
                json={
                    "done_reason": "stop",
                    "message": {
                        "role": "assistant",
                        "content": "Isolating host",
                        "tool_calls": [
                            {
                                "function": {
                                    "name": "isolate_host",
                                    "arguments": {"node_id": "ad-01"},
                                }
                            }
                        ],
                    },
                },
            )
        return httpx.Response(
            200,
            json={
                "done_reason": "stop",
                "prompt_eval_count": 200,
                "eval_count": 25,
                "message": {
                    "role": "assistant",
                    "content": "Scanning adjacent subnet from ws-reception.",
                    "tool_calls": [
                        {
                            "function": {
                                "name": "scan_subnet",
                                "arguments": {"source_node": "ws-reception"},
                            }
                        }
                    ],
                },
            },
        )

    provider = OllamaProvider(max_retries=2, transport=httpx.MockTransport(handler))
    try:
        obs, tools = _hospital_obs(Team.RED)
        decision = await provider.decide(Team.RED, obs, tools)
    finally:
        await provider.aclose()

    assert calls["n"] == 3
    assert decision.tool_calls[0].tool == "scan_subnet"
    assert decision.tool_calls[0].args == {"source_node": "ws-reception"}


@pytest.mark.asyncio
async def test_ollama_retries_on_token_length_limit_and_drops_think_on_first_retry() -> None:
    payloads: list[dict[str, Any]] = []

    def handler(request: httpx.Request) -> httpx.Response:
        body = json.loads(request.content.decode("utf-8"))
        payloads.append(body)
        if len(payloads) == 1:
            return httpx.Response(
                200,
                json={
                    "done_reason": "length",
                    "eval_count": 512,
                    "message": {
                        "role": "assistant",
                        "thinking": "Long internal monologue truncated...",
                        "content": "",
                    },
                },
            )
        return httpx.Response(
            200,
            json={
                "done_reason": "stop",
                "eval_count": 22,
                "message": {
                    "role": "assistant",
                    "content": "Scanning subnet.",
                    "tool_calls": [
                        {
                            "function": {
                                "name": "scan_subnet",
                                "arguments": {"source_node": "ws-reception"},
                            }
                        }
                    ],
                },
            },
        )

    provider = OllamaProvider(max_retries=2, transport=httpx.MockTransport(handler))
    try:
        obs, tools = _hospital_obs(Team.RED)
        decision = await provider.decide(Team.RED, obs, tools)
    finally:
        await provider.aclose()

    assert len(payloads) == 2
    assert payloads[0].get("think") is True
    assert payloads[1].get("think") is False
    assert decision.tool_calls[0].tool == "scan_subnet"


@pytest.mark.asyncio
async def test_ollama_auto_disables_think_when_model_returns_400() -> None:
    payloads: list[dict[str, Any]] = []

    def handler(request: httpx.Request) -> httpx.Response:
        body = json.loads(request.content.decode("utf-8"))
        payloads.append(body)
        if body.get("think"):
            return httpx.Response(400, json={"error": "model does not support think parameter"})
        return httpx.Response(
            200,
            json={
                "done_reason": "stop",
                "eval_count": 20,
                "message": {
                    "role": "assistant",
                    "content": "Probing web portal.",
                    "tool_calls": [
                        {
                            "function": {
                                "name": "probe_service",
                                "arguments": {"target_node": "ws-reception"},
                            }
                        }
                    ],
                },
            },
        )

    provider = OllamaProvider(max_retries=1, transport=httpx.MockTransport(handler))
    try:
        obs, tools = _hospital_obs(Team.RED)
        decision = await provider.decide(Team.RED, obs, tools)
    finally:
        await provider.aclose()

    assert len(payloads) == 2
    assert payloads[0].get("think") is True
    assert "think" not in payloads[1]
    assert decision.tool_calls[0].tool == "probe_service"


@pytest.mark.asyncio
async def test_orchestrator_fallback_on_timeout_and_budget_exhaustion() -> None:
    def timeout_handler(request: httpx.Request) -> httpx.Response:
        raise httpx.ReadTimeout("simulated read timeout")

    failing_provider = OllamaProvider(
        max_retries=0,
        transport=httpx.MockTransport(timeout_handler),
    )
    scenario = load_scenario("hospital-ransomware", settings.scenarios_dir)
    engine = SimulationEngine(scenario, mode="ollama", seed=42, max_llm_calls=2)
    orch = AgentOrchestrator(
        engine,
        failing_provider,
        agent_interval_ticks=1,
        fallback_provider=DemoHeuristicProvider(seed=42),
    )

    try:
        engine.step_tick()
        events = await orch.maybe_step_agents()
    finally:
        await failing_provider.aclose()

    assert any(
        e["type"] == "siem_log" and e["data"]["source"] == "LLM-Guardrail" for e in events
    )
    assert any(
        e["type"] == "agent_thought" and "(Fallback)" in e["data"]["agent_name"]
        for e in events
    )
    assert engine.state.metrics.llm_calls_used == 0
    assert engine.state.ended is False

    # Now test budget exhaustion switching cleanly to heuristic fallback
    budget_engine = SimulationEngine(scenario, mode="ollama", seed=7, max_llm_calls=2)
    budget_orch = AgentOrchestrator(
        budget_engine,
        DemoHeuristicProvider(seed=7),
        agent_interval_ticks=1,
        fallback_provider=DemoHeuristicProvider(seed=7),
    )
    all_events: list[dict[str, Any]] = []
    for _ in range(4):
        if budget_engine.state.ended:
            break
        budget_engine.step_tick()
        all_events.extend(await budget_orch.maybe_step_agents())

    assert budget_engine.state.metrics.llm_calls_used == 2
    budget_notices = [
        e for e in all_events if e["type"] == "siem_log" and e["data"]["source"] == "LLM-Budget"
    ]
    assert len(budget_notices) == 1


@pytest.mark.asyncio
async def test_gemini_and_openai_providers_and_secret_redaction() -> None:
    secret_gemini = "AIzaSySecretTestKey1234567890"
    secret_openai = "sk-testSecretOpenAiKey1234567890"

    def gemini_ok(request: httpx.Request) -> httpx.Response:
        assert request.headers.get("x-goog-api-key") == secret_gemini
        assert secret_gemini not in str(request.url)
        return httpx.Response(
            200,
            json={
                "usageMetadata": {"promptTokenCount": 120, "candidatesTokenCount": 30},
                "candidates": [
                    {
                        "content": {
                            "parts": [
                                {"text": "Mapping network neighbors.", "thought": True},
                                {"text": "Scanning from ws-reception."},
                                {
                                    "functionCall": {
                                        "name": "scan_subnet",
                                        "args": {"source_node": "ws-reception"},
                                    }
                                },
                            ]
                        }
                    }
                ],
            },
        )

    gemini = GeminiProvider(api_key=secret_gemini, transport=httpx.MockTransport(gemini_ok))
    try:
        obs, tools = _hospital_obs(Team.RED)
        dec = await gemini.decide(Team.RED, obs, tools)
        assert dec.thinking == "Mapping network neighbors."
        assert dec.tool_calls[0].tool == "scan_subnet"
        assert dec.usage.total_tokens == 150
    finally:
        await gemini.aclose()

    def gemini_fail(request: httpx.Request) -> httpx.Response:
        return httpx.Response(401, text=f"Invalid API key {secret_gemini}")

    bad_gemini = GeminiProvider(api_key=secret_gemini, transport=httpx.MockTransport(gemini_fail))
    try:
        obs, tools = _hospital_obs(Team.RED)
        with pytest.raises(ProviderError) as exc_info:
            await bad_gemini.decide(Team.RED, obs, tools)
        assert secret_gemini not in str(exc_info.value)
        assert "[REDACTED]" in str(exc_info.value)
    finally:
        await bad_gemini.aclose()

    def openai_ok(request: httpx.Request) -> httpx.Response:
        assert request.headers.get("authorization") == f"Bearer {secret_openai}"
        return httpx.Response(
            200,
            json={
                "usage": {"prompt_tokens": 110, "completion_tokens": 25},
                "choices": [
                    {
                        "message": {
                            "reasoning_content": "Inspecting alert host.",
                            "content": "Checking logs on ws-reception.",
                            "tool_calls": [
                                {
                                    "function": {
                                        "name": "inspect_node_logs",
                                        "arguments": json.dumps({"node_id": "ws-reception"}),
                                    }
                                }
                            ],
                        }
                    }
                ],
            },
        )

    openai_p = OpenAICompatibleProvider(
        api_key=secret_openai,
        transport=httpx.MockTransport(openai_ok),
    )
    try:
        obs, tools = _hospital_obs(Team.BLUE)
        dec = await openai_p.decide(Team.BLUE, obs, tools)
        assert dec.thinking == "Inspecting alert host."
        assert dec.tool_calls[0].tool == "inspect_node_logs"
        assert dec.usage.total_tokens == 135
    finally:
        await openai_p.aclose()

    redacted = sanitize_error_message(
        f"Authorization: Bearer {secret_openai} https://x.test?key={secret_gemini}"
    )
    assert secret_openai not in redacted
    assert secret_gemini not in redacted


def test_extract_thinking_strips_gemma_control_tokens() -> None:
    from app.agents.providers.parsing import extract_thinking_and_content

    thinking, content = extract_thinking_and_content(
        "Plan pivot next.<|channel>thought",
        "<|turn>Executing lateral move.<channel|>",
    )
    assert thinking == "Plan pivot next."
    assert content == "Executing lateral move."


@pytest.mark.asyncio
async def test_avg_tokens_per_sec_uses_generation_only_not_prompt_tokens() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(
            200,
            json={
                "done_reason": "stop",
                "prompt_eval_count": 1200,
                "eval_count": 48,
                "eval_duration": 2_400_000_000,
                "message": {
                    "role": "assistant",
                    "thinking": "Short thought.",
                    "content": "Scanning subnet.",
                    "tool_calls": [
                        {
                            "function": {
                                "name": "scan_subnet",
                                "arguments": {"source_node": "ws-reception"},
                            }
                        }
                    ],
                },
            },
        )

    provider = OllamaProvider(transport=httpx.MockTransport(handler))
    scenario = load_scenario("hospital-ransomware", settings.scenarios_dir)
    engine = SimulationEngine(scenario, mode="ollama", seed=42)
    orch = AgentOrchestrator(engine, provider, agent_interval_ticks=1)

    try:
        engine.step_tick()
        await orch.maybe_step_agents()
    finally:
        await provider.aclose()

    assert engine.state.metrics.total_tokens == 1248
    assert engine.state.metrics.avg_tokens_per_sec == 20.0


@pytest.mark.asyncio
async def test_ollama_status_helper_and_rest_route(monkeypatch) -> None:
    def ok_handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(
            200,
            json={"models": [{"name": "gemma4:12b"}, {"name": "qwen3.5:4b"}]},
        )

    ok_status = await check_ollama_status(
        "http://localhost:11434",
        "gemma4:12b",
        transport=httpx.MockTransport(ok_handler),
    )
    assert ok_status["available"] is True
    assert "gemma4:12b" in ok_status["installed_models"]

    def err_handler(request: httpx.Request) -> httpx.Response:
        raise httpx.ConnectError("connection refused")

    err_status = await check_ollama_status(
        "http://localhost:11434",
        "gemma4:12b",
        transport=httpx.MockTransport(err_handler),
    )
    assert err_status["available"] is False
    assert err_status["installed_models"] == []

    async def fake_status(base_url: str, configured_model: str):
        return {
            "available": True,
            "base_url": base_url,
            "configured_model": configured_model,
            "installed_models": ["gemma4:12b", "qwen3.5:4b"],
            "error": None,
        }

    monkeypatch.setattr("app.api.routes.check_ollama_status", fake_status)
    client = TestClient(app)
    resp = client.get("/api/providers/ollama/status")
    assert resp.status_code == 200
    parsed = OllamaStatusResponse.model_validate(resp.json())
    assert parsed.available is True
    assert parsed.installed_models == ["gemma4:12b", "qwen3.5:4b"]
