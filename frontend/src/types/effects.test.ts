import { describe, expect, it } from 'vitest';
import {
  formatActionCaption,
  formatHitlPrompt,
  getShortScenarioLabel,
  isHeuristicMode,
  mapEventToEffects,
  mapEventToNodeBubbles,
  normalizeToolKind,
} from './effects';
import type { NetworkNode, ServerEvent, SimulationState } from './simulation';

const MOCK_NODES: Record<string, NetworkNode> = {
  'ws-reception': {
    id: 'ws-reception',
    label: 'Poste Accueil',
    role: 'Employee Workstation',
    zone: 'internal',
    ip: '10.20.1.14',
    os: 'Windows 11 Pro',
    status: 'compromised',
    privilege_level: 'user',
    business_criticality: 'low',
    downtime_cost_per_tick_eur: 80,
    sla_weight: 5,
    services: [],
    vulnerabilities: [],
    has_credentials_for: [],
    edr_rules: [],
    recent_logs: [],
    discovered_by_red: true,
    compromise_detected_by_blue: false,
    compromised_at_tick: 0,
    detected_at_tick: null,
    remediated_at_tick: null,
    is_critical_target: false,
    x: 0,
    y: 0,
  },
  'ad-01': {
    id: 'ad-01',
    label: 'Active Directory',
    role: 'Domain Controller',
    zone: 'internal',
    ip: '10.20.0.5',
    os: 'Windows Server 2022',
    status: 'healthy',
    privilege_level: 'none',
    business_criticality: 'critical',
    downtime_cost_per_tick_eur: 1400,
    sla_weight: 18,
    services: [],
    vulnerabilities: [],
    has_credentials_for: [],
    edr_rules: [],
    recent_logs: [],
    discovered_by_red: true,
    compromise_detected_by_blue: false,
    compromised_at_tick: null,
    detected_at_tick: null,
    remediated_at_tick: null,
    is_critical_target: false,
    x: 0,
    y: 0,
  },
};

function makeState(mode: SimulationState['mode']): SimulationState {
  return {
    scenario_id: 'hospital-ransomware',
    scenario_name: 'Hôpital — Ransomware via Phishing',
    sector: 'Santé / CHU',
    mode,
    seed: 42,
    tick: 1,
    max_ticks: 60,
    tick_ms: 500,
    speed: 1,
    running: true,
    paused: false,
    ended: false,
    winner: null,
    end_reason: null,
    hitl_gate_enabled: true,
    win_condition: 'encrypt_targets',
    red_targets: ['db-patients', 'backup-01'],
    exfiltrated_nodes: [],
    harvested_credentials: [],
    revoked_credentials: [],
    edr_global_rules: [],
    nodes: MOCK_NODES,
    links: [],
    siem_logs: [],
    pending_approvals: [],
    mitre_observations: [],
    key_decisions: [],
    metrics: {
      defcon: 4,
      threat_score: 20,
      sla_percent: 100,
      financial_loss_eur: 0,
      mttd_seconds: null,
      mttr_seconds: null,
      ransomware_countdown_ticks: null,
      llm_calls_used: 0,
      llm_calls_max: 60,
      total_tokens: 0,
      avg_tokens_per_sec: 0,
    },
    postmortem: null,
  };
}

describe('effects mapping & helpers', () => {
  it('normalizes tool aliases cleanly', () => {
    expect(normalizeToolKind('encrypt_data')).toBe('encrypt_node');
    expect(normalizeToolKind('restore_backup')).toBe('restore_host');
    expect(normalizeToolKind('scan_subnet')).toBe('scan_subnet');
    expect(normalizeToolKind('unknown_tool')).toBeNull();
  });

  it('maps scan_subnet, lateral_move, harvest_credentials, and GameMaster crisis events', () => {
    const state = makeState('demo');

    const scanEvt: ServerEvent = {
      type: 'agent_action',
      data: {
        ok: true,
        team: 'red',
        tool: 'scan_subnet',
        args: { source_node: 'ws-reception' },
        target_node: 'ws-reception',
        summary: 'Scanned subnet',
        pending_approval_id: null,
        mitre_phase: 'Reconnaissance',
        mitre_technique_id: 'T1595',
        mitre_technique_name: 'Active Scanning',
        details: { discovered: ['ad-01'], neighbors: ['ad-01', 'ws-radiology'] },
      },
    };
    const scanEffects = mapEventToEffects(scanEvt, state);
    expect(scanEffects).toHaveLength(1);
    expect(scanEffects[0].kind).toBe('scan_subnet');
    expect(scanEffects[0].sourceNodeId).toBe('ws-reception');
    expect(scanEffects[0].affectedNodeIds).toEqual(['ad-01', 'ws-radiology']);

    const lateralEvt: ServerEvent = {
      type: 'agent_action',
      data: {
        ok: true,
        team: 'red',
        tool: 'lateral_move',
        args: { source_node: 'ws-reception', target_node: 'ad-01' },
        target_node: 'ad-01',
        summary: 'Moved laterally',
        pending_approval_id: null,
        mitre_phase: 'Lateral Movement',
        mitre_technique_id: 'T1021',
        mitre_technique_name: 'Remote Services',
        details: {},
      },
    };
    const latEffects = mapEventToEffects(lateralEvt, state);
    expect(latEffects[0].kind).toBe('lateral_move');
    expect(latEffects[0].sourceNodeId).toBe('ws-reception');
    expect(latEffects[0].targetNodeId).toBe('ad-01');
    expect(formatActionCaption(lateralEvt.data, MOCK_NODES)).toContain('Poste Accueil → Active Directory');

    const crisisEvt: ServerEvent = {
      type: 'siem_log',
      data: {
        id: 'evt-gm-1',
        tick: 5,
        timestamp_s: 2.5,
        severity: 'critical',
        source: 'GameMaster / ThreatIntel',
        team: 'system',
        node_id: 'ad-01',
        message: 'CRISIS INJECTION: Critical Zero-Day disclosed!',
        mitre_phase: null,
        mitre_technique: null,
      },
    };
    const crisisEffects = mapEventToEffects(crisisEvt, state);
    expect(crisisEffects).toHaveLength(1);
    expect(crisisEffects[0].kind).toBe('crisis_injection');
    expect(crisisEffects[0].targetNodeId).toBe('ad-01');
  });

  it('maps all key Red/Blue tactical tools to visual effects', () => {
    const tools = [
      'probe_service',
      'harvest_credentials',
      'exploit_vulnerability',
      'encrypt_node',
      'exfiltrate_data',
      'cover_tracks',
      'inspect_node_logs',
      'isolate_host',
      'patch_service',
      'revoke_credentials',
      'deploy_edr_rule',
      'restore_host',
      'request_human_approval',
    ];
    for (const tool of tools) {
      const evt: ServerEvent = {
        type: 'agent_action',
        data: {
          ok: true,
          team: tool.startsWith('inspect') || tool.startsWith('isolate') || tool.startsWith('patch') || tool.startsWith('revoke') || tool.startsWith('deploy') || tool.startsWith('restore') ? 'blue' : 'red',
          tool,
          args: { node_id: 'ad-01', target_node: 'ad-01' },
          target_node: 'ad-01',
          summary: `Executed ${tool}`,
          pending_approval_id: null,
          mitre_phase: null,
          mitre_technique_id: null,
          mitre_technique_name: null,
          details: {},
        },
      };
      const fx = mapEventToEffects(evt, null);
      expect(fx).toHaveLength(1);
      expect(fx[0].kind).toBe(tool);
    }
  });

  it('formats HITL prompt, short scenario label, and heuristic telemetry guard', () => {
    expect(getShortScenarioLabel('hospital-ransomware')).toBe('Hôpital');
    expect(getShortScenarioLabel('fintech-exfiltration')).toBe('Fintech');
    expect(
      formatHitlPrompt(
        {
          id: 'req-1',
          tick: 2,
          expires_at_tick: 14,
          requested_by: 'blue',
          tool: 'isolate_host',
          args: {},
          target_node: 'ad-01',
          reason: 'Compromised',
          estimated_sla_impact: 18,
          estimated_cost_per_tick_eur: 1400,
          status: 'pending',
        },
        MOCK_NODES,
      ),
    ).toBe('Isoler Active Directory ?');

    expect(isHeuristicMode('standalone', makeState('demo'), null)).toBe(true);
    expect(isHeuristicMode('websocket', makeState('demo'), null)).toBe(true);
    expect(isHeuristicMode('websocket', makeState('ollama'), null)).toBe(false);
    expect(isHeuristicMode('replay', makeState('replay'), { provider: 'demo' })).toBe(true);
    expect(isHeuristicMode('replay', makeState('replay'), { provider: 'ollama' })).toBe(false);
  });

  it('maps key actions and crises to short French detection bubbles', () => {
    const state = makeState('demo');
    const makeAction = (
      tool: string,
      ok: boolean,
      details: Record<string, unknown> = {},
      targetNode = 'ad-01',
    ): ServerEvent => ({
      type: 'agent_action',
      data: {
        ok,
        team: ['inspect_node_logs', 'isolate_host', 'patch_service', 'revoke_credentials', 'deploy_edr_rule', 'restore_host'].includes(tool)
          ? 'blue'
          : 'red',
        tool,
        args: { node_id: targetNode, target_node: targetNode },
        target_node: targetNode,
        summary: tool,
        pending_approval_id: null,
        mitre_phase: null,
        mitre_technique_id: null,
        mitre_technique_name: null,
        details,
      },
    });

    expect(mapEventToNodeBubbles(makeAction('scan_subnet', true, { discovered: ['ad-01'] }), state)[0].text).toBe('📡 Scan détecté');
    expect(mapEventToNodeBubbles(makeAction('harvest_credentials', true), state)[0].text).toBe('🔓 Identifiants volés');
    expect(mapEventToNodeBubbles(makeAction('exploit_vulnerability', true), state)[0].text).toBe('⚠️ Faille exploitée !');
    expect(mapEventToNodeBubbles(makeAction('inspect_node_logs', true, { revealed_compromise: true }), state)[0].text).toBe('🔍 Intrusion trouvée !');
    expect(mapEventToNodeBubbles(makeAction('inspect_node_logs', true, { revealed_compromise: false, status: 'healthy' }), state)[0].text).toBe('✓ Ras / Sain');
    expect(mapEventToNodeBubbles(makeAction('isolate_host', true), state)[0].text).toBe('🛡️ Isolé');
    expect(mapEventToNodeBubbles(makeAction('deploy_edr_rule', true), state)[0].text).toBe('🛡️ Règle EDR');
    expect(mapEventToNodeBubbles(makeAction('patch_service', true), state)[0].text).toBe('✅ Patché');
    expect(mapEventToNodeBubbles(makeAction('revoke_credentials', true), state)[0].text).toBe('🔑 Accès révoqués');

    const crisisEvt: ServerEvent = {
      type: 'siem_log',
      data: {
        id: 'gm-1',
        tick: 3,
        timestamp_s: 1.5,
        severity: 'critical',
        source: 'GameMaster / ThreatIntel',
        team: 'system',
        node_id: null,
        message: 'CRISIS INJECTION: Countdown!',
        mitre_phase: null,
        mitre_technique: null,
      },
    };
    const gmBubbles = mapEventToNodeBubbles(crisisEvt, state);
    expect(gmBubbles).toHaveLength(1);
    expect(gmBubbles[0].nodeId).toBe('db-patients');
    expect(gmBubbles[0].text).toBe('⚡ Crise injectée !');
  });
});
