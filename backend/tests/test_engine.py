"""Unit tests for SimulationEngine, tools, HITL gate, crisis injections, and Post-Mortem."""

from __future__ import annotations

import ast
from pathlib import Path

import pytest
from pydantic import ValidationError

from app.config import settings
from app.engine.engine import SimulationEngine
from app.engine.models import CrisisEventType, NodeStatus, Team
from app.engine.scenarios import list_scenarios, load_scenario


def test_scenarios_load_both_8_node_topologies() -> None:
    listed = list_scenarios(settings.scenarios_dir)
    ids = {item["id"] for item in listed}
    assert {"hospital-ransomware", "fintech-exfiltration"} <= ids

    hospital = load_scenario("hospital-ransomware", settings.scenarios_dir)
    fintech = load_scenario("fintech-exfiltration", settings.scenarios_dir)
    assert len(hospital.nodes) == 8
    assert len(fintech.nodes) == 8
    assert hospital.red_targets == ["db-patients", "backup-01"]
    assert fintech.red_targets == ["db-vault"]


def test_tool_allowlists_and_pydantic_validation() -> None:
    scenario = load_scenario("hospital-ransomware", settings.scenarios_dir)
    engine = SimulationEngine(scenario, seed=42)

    with pytest.raises(PermissionError):
        engine.execute_tool(Team.RED, "isolate_host", {"node_id": "ws-reception"})

    with pytest.raises(PermissionError):
        engine.execute_tool(Team.BLUE, "encrypt_node", {"target_node": "db-patients"})

    with pytest.raises(PermissionError):
        engine.execute_tool(Team.HUMAN, "exfiltrate_data", {"target_node": "db-patients"})

    with pytest.raises(ValidationError):
        engine.execute_tool(Team.BLUE, "isolate_host", {})


def test_red_kill_chain_and_ransomware_win() -> None:
    scenario = load_scenario("hospital-ransomware", settings.scenarios_dir)
    engine = SimulationEngine(scenario, seed=42, hitl_gate_enabled=False)

    # Initial entry node ws-reception is compromised
    assert engine.state.nodes["ws-reception"].status == NodeStatus.COMPROMISED

    r_scan = engine.execute_tool(Team.RED, "scan_subnet", {"source_node": "ws-reception"})
    assert r_scan.ok
    assert engine.state.nodes["ad-01"].discovered_by_red

    r_harvest = engine.execute_tool(
        Team.RED, "harvest_credentials", {"target_node": "ws-reception"}
    )
    assert r_harvest.ok
    assert "ws-reception->ad-01" in engine.state.harvested_credentials

    r_lat_ad = engine.execute_tool(
        Team.RED, "lateral_move", {"source_node": "ws-reception", "target_node": "ad-01"}
    )
    assert r_lat_ad.ok
    assert engine.state.nodes["ad-01"].status == NodeStatus.COMPROMISED

    engine.execute_tool(Team.RED, "harvest_credentials", {"target_node": "ad-01"})
    r_lat_db = engine.execute_tool(
        Team.RED, "lateral_move", {"source_node": "ad-01", "target_node": "db-patients"}
    )
    assert r_lat_db.ok

    r_enc = engine.execute_tool(Team.RED, "encrypt_node", {"target_node": "db-patients"})
    assert r_enc.ok
    assert engine.state.ended is True
    assert engine.state.winner == "red"
    assert engine.state.postmortem is not None
    assert "T1486" in engine.state.postmortem.markdown_summary


def test_fintech_web_intrusion_and_exfiltration_win() -> None:
    scenario = load_scenario("fintech-exfiltration", settings.scenarios_dir)
    engine = SimulationEngine(scenario, seed=7)

    assert engine.state.nodes["web-dmz"].status == NodeStatus.SCANNED
    r_probe = engine.execute_tool(Team.RED, "probe_service", {"target_node": "web-dmz"})
    assert r_probe.ok

    r_exp = engine.execute_tool(Team.RED, "exploit_vulnerability", {"target_node": "web-dmz"})
    assert r_exp.ok
    assert engine.state.nodes["web-dmz"].status == NodeStatus.COMPROMISED

    engine.execute_tool(Team.RED, "harvest_credentials", {"target_node": "web-dmz"})
    engine.execute_tool(
        Team.RED, "lateral_move", {"source_node": "web-dmz", "target_node": "bastion-01"}
    )
    engine.execute_tool(Team.RED, "harvest_credentials", {"target_node": "bastion-01"})
    engine.execute_tool(
        Team.RED, "lateral_move", {"source_node": "bastion-01", "target_node": "ad-01"}
    )
    engine.execute_tool(Team.RED, "harvest_credentials", {"target_node": "ad-01"})
    engine.execute_tool(
        Team.RED, "lateral_move", {"source_node": "ad-01", "target_node": "db-vault"}
    )

    r_exfil = engine.execute_tool(Team.RED, "exfiltrate_data", {"target_node": "db-vault"})
    assert r_exfil.ok
    assert engine.state.ended is True
    assert engine.state.winner == "red"
    assert "db-vault" in engine.state.exfiltrated_nodes


def test_hitl_gate_and_business_sla_tension() -> None:
    scenario = load_scenario("hospital-ransomware", settings.scenarios_dir)
    engine = SimulationEngine(scenario, seed=42, hitl_gate_enabled=True)

    # Blue trying to isolate critical ad-01 must queue HITL approval
    res = engine.execute_tool(
        Team.BLUE, "isolate_host", {"node_id": "ad-01", "reason": "Suspected pivot"}
    )
    assert res.ok
    assert res.pending_approval_id is not None
    assert engine.state.nodes["ad-01"].status == NodeStatus.HEALTHY
    assert engine.state.metrics.sla_percent == 100.0

    # Rejecting preserves SLA
    engine.resolve_approval(res.pending_approval_id, approved=False)
    assert engine.state.nodes["ad-01"].status == NodeStatus.HEALTHY

    # Request again and approve -> isolates node and penalizes SLA & financial loss
    res2 = engine.execute_tool(
        Team.BLUE, "isolate_host", {"node_id": "ad-01", "reason": "Confirmed AD compromise"}
    )
    assert res2.pending_approval_id is not None
    engine.resolve_approval(res2.pending_approval_id, approved=True)
    assert engine.state.nodes["ad-01"].status == NodeStatus.CONTAINED
    assert engine.state.metrics.sla_percent < 100.0

    engine.step_tick()
    assert engine.state.metrics.financial_loss_eur > 0.0

    # Restoring recovers SLA back to 100%
    engine.execute_tool(Team.HUMAN, "restore_host", {"node_id": "ad-01"})
    assert engine.state.nodes["ad-01"].status == NodeStatus.HEALTHY
    assert engine.state.metrics.sla_percent == 100.0


def test_game_master_crisis_injections_and_countdown() -> None:
    scenario = load_scenario("fintech-exfiltration", settings.scenarios_dir)
    engine = SimulationEngine(scenario, seed=42)

    engine.inject_crisis_event(CrisisEventType.DMZ_ZERO_DAY, "web-dmz")
    assert any("0DAY" in v.id for v in engine.state.nodes["web-dmz"].vulnerabilities)

    engine.inject_crisis_event(CrisisEventType.PHISHING_CLICK, "ws-trader")
    assert engine.state.nodes["ws-trader"].status == NodeStatus.COMPROMISED

    engine.inject_crisis_event(CrisisEventType.INFECTED_USB, "bastion-01")
    assert engine.state.nodes["bastion-01"].status == NodeStatus.COMPROMISED

    engine.inject_crisis_event(CrisisEventType.RANSOMWARE_COUNTDOWN)
    assert engine.state.metrics.ransomware_countdown_ticks == 12
    for _ in range(12):
        engine.step_tick()
    assert any(n.status == NodeStatus.ENCRYPTED for n in engine.state.nodes.values())


def test_engine_has_zero_fastapi_or_llm_imports() -> None:
    engine_dir = Path(__file__).resolve().parents[1] / "app" / "engine"
    forbidden = {"fastapi", "starlette", "httpx", "openai", "google"}
    for py_file in engine_dir.glob("*.py"):
        tree = ast.parse(py_file.read_text(encoding="utf-8"))
        for node in ast.walk(tree):
            if isinstance(node, ast.Import):
                for alias in node.names:
                    assert alias.name.split(".")[0] not in forbidden, f"{py_file}: {alias.name}"
            elif isinstance(node, ast.ImportFrom) and node.module:
                assert node.module.split(".")[0] not in forbidden, f"{py_file}: {node.module}"


def test_hitl_approval_expires_after_ttl() -> None:
    scenario = load_scenario("hospital-ransomware", settings.scenarios_dir)
    engine = SimulationEngine(scenario, seed=42, hitl_gate_enabled=True)

    res = engine.execute_tool(
        Team.BLUE, "isolate_host", {"node_id": "ad-01", "reason": "Suspected pivot"}
    )
    assert res.pending_approval_id is not None
    req = engine.state.pending_approvals[0]
    assert req.status == "pending"
    assert req.expires_at_tick == engine.HITL_APPROVAL_TTL_TICKS

    for _ in range(engine.HITL_APPROVAL_TTL_TICKS):
        engine.step_tick()

    assert req.status == "expired"
    assert engine.state.nodes["ad-01"].status == NodeStatus.HEALTHY
    assert any("expired" in log.message.lower() for log in engine.state.siem_logs)
    assert engine.resolve_approval(res.pending_approval_id, approved=True) is None


def test_tools_on_unknown_nodes_fail_cleanly() -> None:
    scenario = load_scenario("fintech-exfiltration", settings.scenarios_dir)
    engine = SimulationEngine(scenario, seed=42)

    assert engine.execute_tool(Team.RED, "scan_subnet", {"source_node": "missing"}).ok is False
    assert engine.execute_tool(Team.RED, "probe_service", {"target_node": "missing"}).ok is False
    assert engine.execute_tool(Team.BLUE, "isolate_host", {"node_id": "missing"}).ok is False
    assert engine.execute_tool(Team.BLUE, "inspect_node_logs", {"node_id": "missing"}).ok is False
    assert engine.execute_tool(Team.HUMAN, "restore_host", {"node_id": "missing"}).ok is False

