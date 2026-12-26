import { afterEach, describe, expect, it, vi } from 'vitest';
import { StandaloneDemoAdapter } from './StandaloneDemoAdapter';
import type { ReplayFile, ServerEvent } from '../types/simulation';

describe('StandaloneDemoAdapter', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('runs hospital-ransomware end-to-end with crisis injection, human action, HITL, and replay export', () => {
    vi.useFakeTimers();
    const events: ServerEvent[] = [];
    const statuses: string[] = [];

    const adapter = new StandaloneDemoAdapter(
      (evt) => events.push(evt),
      (status) => statuses.push(status),
    );

    adapter.connect();
    expect(statuses).toContain('connected');

    adapter.sendCommand({
      type: 'start',
      scenario_id: 'hospital-ransomware',
      mode: 'demo',
      seed: 42,
      tick_ms: 50,
      agent_interval_ticks: 2,
      hitl_gate_enabled: true,
    });

    const snap = events.find((e) => e.type === 'state_snapshot');
    expect(snap?.type).toBe('state_snapshot');
    if (snap?.type === 'state_snapshot') {
      expect(snap.data.scenario_id).toBe('hospital-ransomware');
      expect(Object.keys(snap.data.nodes)).toHaveLength(8);
    }

    // Trigger a Game Master crisis injection and a Human override on a critical node
    adapter.sendCommand({
      type: 'inject_event',
      event_type: 'dmz_zero_day',
      target_node: 'web-portal',
    });
    adapter.sendCommand({
      type: 'human_action',
      tool: 'inspect_node_logs',
      args: { node_id: 'ws-reception' },
    });

    // Advance enough ticks for Red/Blue autonomous turns to execute
    vi.advanceTimersByTime(6000);

    expect(events.some((e) => e.type === 'agent_thought')).toBe(true);
    expect(events.some((e) => e.type === 'agent_action')).toBe(true);

    // Resolve any pending HITL approval requests if triggered
    const approvalEvts = events.filter(
      (e): e is Extract<ServerEvent, { type: 'approval_requested' }> =>
        e.type === 'approval_requested',
    );
    for (const evt of approvalEvts) {
      adapter.sendCommand({
        type: 'approval_decision',
        request_id: evt.data.id,
        approved: false,
      });
    }

    // Export replay before disconnecting
    adapter.sendCommand({ type: 'export_replay' });
    const exported = events.find(
      (e): e is Extract<ServerEvent, { type: 'replay_exported' }> =>
        e.type === 'replay_exported',
    );
    expect(exported).toBeDefined();
    const replay: ReplayFile | undefined = exported?.data.replay;
    expect(replay?.schema_version).toBe('1.0');
    expect(replay?.provider).toBe('demo');
    expect(replay?.events.length).toBeGreaterThan(5);

    const ended = events.find(
      (e): e is Extract<ServerEvent, { type: 'simulation_ended' }> =>
        e.type === 'simulation_ended',
    );
    if (ended) {
      expect(ended.data.postmortem.overall_score).toBeGreaterThanOrEqual(0);
      expect(ended.data.postmortem.overall_score).toBeLessThanOrEqual(100);
    }

    adapter.disconnect();
    expect(statuses[statuses.length - 1]).toBe('disconnected');
  });

  it('completes fintech-exfiltration cleanly and generates a valid PostMortemReport', () => {
    vi.useFakeTimers();
    const events: ServerEvent[] = [];

    const adapter = new StandaloneDemoAdapter(
      (evt) => events.push(evt),
      () => {},
    );
    adapter.connect();
    adapter.sendCommand({
      type: 'start',
      scenario_id: 'fintech-exfiltration',
      mode: 'demo',
      seed: 42,
      tick_ms: 40,
      agent_interval_ticks: 2,
      hitl_gate_enabled: false,
    });

    vi.advanceTimersByTime(4000);

    const ended = events.find(
      (e): e is Extract<ServerEvent, { type: 'simulation_ended' }> =>
        e.type === 'simulation_ended',
    );
    expect(ended).toBeDefined();
    expect(['red', 'blue', 'draw']).toContain(ended?.data.winner);
    expect(ended?.data.postmortem.scenario_id).toBe('fintech-exfiltration');
    expect(ended?.data.postmortem.markdown_summary).toContain('AEGIS-SOC Post-Mortem');

    adapter.disconnect();
  });

  it('queues and resolves HITL approvals for high-criticality nodes', () => {
    vi.useFakeTimers();
    const events: ServerEvent[] = [];

    const adapter = new StandaloneDemoAdapter(
      (evt) => events.push(evt),
      () => {},
    );
    adapter.connect();
    adapter.sendCommand({
      type: 'start',
      scenario_id: 'hospital-ransomware',
      mode: 'demo',
      seed: 7,
      tick_ms: 500,
      agent_interval_ticks: 4,
      hitl_gate_enabled: true,
    });

    adapter.sendCommand({
      type: 'human_action',
      tool: 'request_human_approval',
      args: {
        target_node: 'db-patients',
        tool: 'isolate_host',
        reason: 'Suspicious encryption attempt detected',
      },
    });

    const reqEvt = events.find(
      (e): e is Extract<ServerEvent, { type: 'approval_requested' }> =>
        e.type === 'approval_requested',
    );
    expect(reqEvt).toBeDefined();
    expect(reqEvt?.data.target_node).toBe('db-patients');

    adapter.sendCommand({
      type: 'approval_decision',
      request_id: reqEvt!.data.id,
      approved: true,
    });

    const isolateAction = events.find(
      (e): e is Extract<ServerEvent, { type: 'agent_action' }> =>
        e.type === 'agent_action' && e.data.tool === 'isolate_host',
    );
    expect(isolateAction?.data.ok).toBe(true);
    expect(isolateAction?.data.target_node).toBe('db-patients');

    adapter.disconnect();
  });
});
