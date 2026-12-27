import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useSimulationStore } from './useSimulationStore';
import type { SimulationState } from '../types/simulation';

function makeBaseState(): SimulationState {
  return {
    scenario_id: 'hospital-ransomware',
    scenario_name: 'Hôpital — Ransomware via Phishing',
    sector: 'Santé / CHU',
    mode: 'demo',
    seed: 42,
    tick: 0,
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
    red_targets: ['db-patients'],
    exfiltrated_nodes: [],
    harvested_credentials: [],
    revoked_credentials: [],
    edr_global_rules: [],
    nodes: {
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
        x: 260,
        y: 320,
      },
    },
    links: [],
    siem_logs: [],
    pending_approvals: [],
    mitre_observations: [],
    key_decisions: [],
    metrics: {
      defcon: 4,
      threat_score: 15,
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

describe('useSimulationStore', () => {
  beforeEach(() => {
    useSimulationStore.setState({
      state: null,
      thoughts: [],
      actions: [],
      siemFilter: 'all',
      warRoomTab: 'all',
      selectedNodeId: null,
      showPostMortem: false,
      lastError: null,
    });
  });

  it('applies snapshot, SIEM log, agent thought, action, approval, and simulation_ended', () => {
    const store = useSimulationStore.getState();

    store.applyServerEvent({ type: 'state_snapshot', data: makeBaseState() });
    expect(useSimulationStore.getState().state?.scenario_id).toBe('hospital-ransomware');

    store.applyServerEvent({
      type: 'siem_log',
      data: {
        id: 'evt-1',
        tick: 1,
        timestamp_s: 0.5,
        severity: 'high',
        source: 'EDR',
        team: 'red',
        node_id: 'ws-reception',
        message: 'Phishing macro triggered',
        mitre_phase: 'Initial Access',
        mitre_technique: 'T1566',
      },
    });
    expect(useSimulationStore.getState().state?.siem_logs).toHaveLength(1);

    store.applyServerEvent({
      type: 'agent_thought',
      data: {
        tick: 2,
        team: 'red',
        agent_name: 'RED-Operator',
        thinking: 'Checking adjacent hosts',
        summary: 'Scanning subnet',
        latency_ms: 15,
        tokens: 80,
      },
    });
    expect(useSimulationStore.getState().thoughts).toHaveLength(1);

    store.applyServerEvent({
      type: 'agent_action',
      data: {
        ok: true,
        team: 'red',
        tool: 'scan_subnet',
        args: { source_node: 'ws-reception' },
        target_node: 'ws-reception',
        summary: 'Discovered 2 nodes',
        pending_approval_id: null,
        mitre_phase: 'Reconnaissance',
        mitre_technique_id: 'T1595',
        mitre_technique_name: 'Active Scanning',
        details: {},
      },
    });
    expect(useSimulationStore.getState().actions).toHaveLength(1);

    store.applyServerEvent({
      type: 'approval_requested',
      data: {
        id: 'req-001',
        tick: 3,
        expires_at_tick: 15,
        requested_by: 'blue',
        tool: 'isolate_host',
        args: { node_id: 'ws-reception' },
        target_node: 'ws-reception',
        reason: 'Containment',
        estimated_sla_impact: 5,
        estimated_cost_per_tick_eur: 80,
        status: 'pending',
      },
    });
    expect(useSimulationStore.getState().state?.pending_approvals).toHaveLength(1);

    store.applyServerEvent({
      type: 'simulation_ended',
      data: {
        winner: 'blue',
        reason: 'Defended successfully',
        postmortem: {
          scenario_id: 'hospital-ransomware',
          scenario_name: 'Hôpital — Ransomware via Phishing',
          winner: 'blue',
          reason: 'Defended successfully',
          overall_score: 90,
          ticks_elapsed: 40,
          duration_seconds: 20,
          final_metrics: makeBaseState().metrics,
          nodes_compromised_total: 1,
          nodes_encrypted_total: 0,
          nodes_contained_total: 1,
          mitre_techniques: [],
          key_decisions: [],
          markdown_summary: '# Post-Mortem',
        },
      },
    });

    const after = useSimulationStore.getState();
    expect(after.state?.ended).toBe(true);
    expect(after.state?.winner).toBe('blue');
    expect(after.showPostMortem).toBe(true);
  });

  it('updates filters and error banner cleanly', () => {
    const store = useSimulationStore.getState();
    store.setSiemFilter('tools');
    store.setWarRoomTab('blue');
    store.applyServerEvent({ type: 'error', data: { message: 'Invalid command' } });

    const st = useSimulationStore.getState();
    expect(st.siemFilter).toBe('tools');
    expect(st.warRoomTab).toBe('blue');
    expect(st.lastError).toBe('Invalid command');

    st.clearError();
    expect(useSimulationStore.getState().lastError).toBeNull();
  });

  it('tracks mode/model selection, Ollama status, and replay library loading', async () => {
    const store = useSimulationStore.getState();
    store.setSelectedModeAndModel('ollama', 'qwen3.5:4b');
    expect(useSimulationStore.getState().selectedMode).toBe('ollama');
    expect(useSimulationStore.getState().selectedModel).toBe('qwen3.5:4b');

    const sent: string[] = [];
    vi.stubGlobal(
      'WebSocket',
      class {
        static OPEN = 1;
        static CONNECTING = 0;
        readyState = 1;
        close() {}
        send(payload: string) {
          sent.push(payload);
        }
      },
    );
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string) => {
        if (input.includes('/api/health')) {
          return {
            ok: true,
            json: async () => ({
              status: 'ok',
              service: 'aegis-soc-backend',
              default_provider: 'ollama',
              ollama_model: 'gemma4:12b',
              scenarios_available: 2,
            }),
          };
        }
        if (input.includes('/api/providers/ollama/status')) {
          return {
            ok: true,
            json: async () => ({
              available: true,
              base_url: 'http://localhost:11434',
              configured_model: 'gemma4:12b',
              installed_models: ['gemma4:12b', 'qwen3.5:4b'],
              error: null,
            }),
          };
        }
        if (input.endsWith('/api/replays')) {
          return {
            ok: true,
            json: async () => ({
              replays: [
                {
                  id: 'rep-1',
                  scenario_id: 'hospital-ransomware',
                  scenario_name: 'Hôpital',
                  provider: 'ollama',
                  model: 'gemma4:12b',
                  winner: 'blue',
                  created_at: '2026-12-27T00:00:00Z',
                  event_count: 1,
                },
              ],
            }),
          };
        }
        return {
          ok: true,
          json: async () => ({
            schema_version: '1.0',
            id: 'rep-1',
            created_at: '2026-12-27T00:00:00Z',
            scenario_id: 'hospital-ransomware',
            scenario_name: 'Hôpital',
            provider: 'ollama',
            model: 'gemma4:12b',
            seed: 42,
            winner: 'blue',
            events: [{ t_ms: 0, event: { type: 'state_snapshot', data: makeBaseState() } }],
          }),
        };
      }),
    );

    store.connectWebSocket();
    store.startSimulation('hospital-ransomware');
    const startCmd = JSON.parse(sent[0]) as { mode: string; model?: string };
    expect(startCmd.mode).toBe('ollama');
    expect(startCmd.model).toBe('qwen3.5:4b');

    await store.fetchProviderStatus();
    expect(useSimulationStore.getState().ollamaStatus?.available).toBe(true);
    expect(useSimulationStore.getState().selectedModel).toBe('gemma4:12b');

    await store.fetchReplays();
    expect(useSimulationStore.getState().availableReplays).toHaveLength(1);

    await store.loadReplayById('rep-1');
    expect(useSimulationStore.getState().adapterMode).toBe('replay');
    expect(useSimulationStore.getState().replayMeta?.model).toBe('gemma4:12b');
    vi.unstubAllGlobals();
  });

  it('tracks Phase 5 visualEffects, compromisedCredNodes, exfiltratedNodes, unreadSiemCount, and clears on reset/seek', () => {
    const store = useSimulationStore.getState();
    store.setSiemOpen(false);
    store.applyServerEvent({ type: 'state_snapshot', data: makeBaseState() });

    // Unread SIEM counter increments when drawer is closed, resets when opened
    store.applyServerEvent({
      type: 'siem_log',
      data: {
        id: 'evt-unread-1',
        tick: 1,
        timestamp_s: 0.5,
        severity: 'high',
        source: 'EDR',
        team: 'red',
        node_id: 'ws-reception',
        message: 'Suspicious process',
        mitre_phase: null,
        mitre_technique: null,
      },
    });
    expect(useSimulationStore.getState().unreadSiemCount).toBe(1);
    store.setSiemOpen(true);
    expect(useSimulationStore.getState().unreadSiemCount).toBe(0);

    // Harvest credentials adds persistent compromised badge & ephemeral effect
    store.applyServerEvent({
      type: 'agent_action',
      data: {
        ok: true,
        team: 'red',
        tool: 'harvest_credentials',
        args: { target_node: 'ws-reception' },
        target_node: 'ws-reception',
        summary: 'Harvested creds',
        pending_approval_id: null,
        mitre_phase: 'Credential Access',
        mitre_technique_id: 'T1003',
        mitre_technique_name: 'OS Credential Dumping',
        details: { harvested: ['ws-reception->ad-01'] },
      },
    });
    expect(useSimulationStore.getState().compromisedCredNodes).toContain('ws-reception');
    expect(useSimulationStore.getState().visualEffects).toHaveLength(1);
    expect(useSimulationStore.getState().nodeBubbles['ws-reception']?.text).toBe('🔓 Identifiants volés');
    expect(useSimulationStore.getState().tacticalCaption?.text).toContain("Vol d'identifiants");

    // Exfiltration records persistent exfiltrated node
    store.applyServerEvent({
      type: 'agent_action',
      data: {
        ok: true,
        team: 'red',
        tool: 'exfiltrate_data',
        args: { target_node: 'ws-reception' },
        target_node: 'ws-reception',
        summary: 'Exfiltrated data',
        pending_approval_id: null,
        mitre_phase: 'Exfiltration',
        mitre_technique_id: 'T1041',
        mitre_technique_name: 'Exfiltration Over C2 Channel',
        details: {},
      },
    });
    expect(useSimulationStore.getState().exfiltratedNodes).toContain('ws-reception');

    // Revoke credentials clears compromised badge
    store.applyServerEvent({
      type: 'agent_action',
      data: {
        ok: true,
        team: 'blue',
        tool: 'revoke_credentials',
        args: { node_id: 'ws-reception' },
        target_node: 'ws-reception',
        summary: 'Revoked creds',
        pending_approval_id: null,
        mitre_phase: null,
        mitre_technique_id: null,
        mitre_technique_name: null,
        details: { revoked: ['ws-reception->ad-01'] },
      },
    });
    expect(useSimulationStore.getState().compromisedCredNodes).not.toContain('ws-reception');
    // Strictly 1 bubble per node — latest action replaces previous bubble cleanly
    expect(useSimulationStore.getState().nodeBubbles['ws-reception']?.text).toBe('🔑 Accès révoqués');

    // Reset clears effects, bubbles, and exfiltration state
    store.resetSimulation();
    expect(useSimulationStore.getState().visualEffects).toHaveLength(0);
    expect(Object.keys(useSimulationStore.getState().nodeBubbles)).toHaveLength(0);
    expect(useSimulationStore.getState().exfiltratedNodes).toHaveLength(0);
    expect(useSimulationStore.getState().tacticalCaption).toBeNull();

    // Replay seek suppresses stale burst of effects
    store.loadReplay({
      schema_version: '1.0',
      id: 'rep-fx',
      created_at: '2026-12-27T00:00:00Z',
      scenario_id: 'hospital-ransomware',
      scenario_name: 'Hôpital',
      provider: 'ollama',
      model: 'gemma4:12b',
      seed: 42,
      winner: null,
      events: [
        { t_ms: 0, event: { type: 'state_snapshot', data: makeBaseState() } },
        {
          t_ms: 500,
          event: {
            type: 'agent_action',
            data: {
              ok: true,
              team: 'red',
              tool: 'harvest_credentials',
              args: { target_node: 'ws-reception' },
              target_node: 'ws-reception',
              summary: 'Harvested creds',
              pending_approval_id: null,
              mitre_phase: 'Credential Access',
              mitre_technique_id: 'T1003',
              mitre_technique_name: 'OS Credential Dumping',
              details: { harvested: ['ws-reception->ad-01'] },
            },
          },
        },
      ],
    });
    store.replaySeek(1);
    expect(useSimulationStore.getState().compromisedCredNodes).toContain('ws-reception');
    expect(useSimulationStore.getState().visualEffects).toHaveLength(0);
    expect(useSimulationStore.getState().tacticalCaption?.text).toContain("Vol d'identifiants");
  });
});
