import { describe, expect, it, vi } from 'vitest';
import { ReplayAdapter } from './ReplayAdapter';
import type { ReplayFile, ServerEvent } from '../types/simulation';

function makeReplay(): ReplayFile {
  return {
    schema_version: '1.0',
    id: 'replay-test-1',
    created_at: '2026-12-26T22:00:00Z',
    scenario_id: 'hospital-ransomware',
    scenario_name: 'Hôpital',
    provider: 'demo',
    model: 'heuristic-v1',
    seed: 42,
    winner: 'blue',
    events: [
      {
        t_ms: 0,
        event: {
          type: 'metrics_update',
          data: {
            defcon: 5,
            threat_score: 0,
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
        },
      },
      {
        t_ms: 500,
        event: {
          type: 'siem_log',
          data: {
            id: 'evt-1',
            tick: 1,
            timestamp_s: 0.5,
            severity: 'info',
            source: 'SOC',
            team: 'blue',
            node_id: null,
            message: 'Monitoring active',
            mitre_phase: null,
            mitre_technique: null,
          },
        },
      },
      {
        t_ms: 1000,
        event: {
          type: 'error',
          data: { message: 'End marker' },
        },
      },
    ],
  };
}

describe('ReplayAdapter', () => {
  it('connects at index 0, steps forward/backward, and seeks accurately', () => {
    const received: ServerEvent[] = [];
    const statuses: string[] = [];
    const resetSpy = vi.fn();
    const adapter = new ReplayAdapter(
      makeReplay(),
      (evt) => received.push(evt),
      (status) => statuses.push(status),
      { onResetState: resetSpy },
    );

    adapter.connect();
    expect(statuses).toContain('connected');
    expect(received).toHaveLength(1);
    expect(received[0].type).toBe('metrics_update');

    adapter.stepForward();
    expect(adapter.getProgress().currentIndex).toBe(1);
    expect(received[received.length - 1].type).toBe('siem_log');

    adapter.seek(2);
    expect(adapter.getProgress().currentIndex).toBe(2);
    expect(resetSpy).toHaveBeenCalled();

    adapter.stepBackward();
    expect(adapter.getProgress().currentIndex).toBe(1);
    adapter.disconnect();
  });
});
