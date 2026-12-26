import type {
  ClientCommand,
  ReplayFile,
  ServerEvent,
} from '../types/simulation';
import type { DataSourceAdapter, ServerEventHandler, StatusHandler } from './DataSourceAdapter';
import { STANDALONE_SCENARIOS } from '../standalone/scenarios';
import { StandaloneEngine } from '../standalone/StandaloneEngine';

export class StandaloneDemoAdapter implements DataSourceAdapter {
  readonly kind = 'standalone' as const;

  private readonly onEvent: ServerEventHandler;
  private readonly onStatus: StatusHandler;

  private engine: StandaloneEngine | null = null;
  private lastStart: Extract<ClientCommand, { type: 'start' }> | null = null;
  private agentIntervalTicks = 4;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private recordedReplay: ReplayFile | null = null;

  constructor(onEvent: ServerEventHandler, onStatus: StatusHandler) {
    this.onEvent = onEvent;
    this.onStatus = onStatus;
  }

  connect(): void {
    this.onStatus('connected');
  }

  disconnect(): void {
    this.stopTimer();
    this.engine = null;
    this.onStatus('disconnected');
  }

  sendCommand(cmd: ClientCommand): void {
    if (cmd.type === 'start') {
      this.start(cmd);
      return;
    }

    if (cmd.type === 'reset') {
      if (!this.lastStart) {
        this.onEvent({
          type: 'error',
          data: { message: "No previous simulation to reset. Send 'start' first." },
        });
        return;
      }
      this.start(this.lastStart);
      return;
    }

    if (!this.engine) {
      this.onEvent({
        type: 'error',
        data: { message: "No active simulation. Send 'start' first." },
      });
      return;
    }

    switch (cmd.type) {
      case 'pause':
        this.engine.state.paused = true;
        this.stopTimer();
        this.emitAndRecord(this.engine.snapshotEvent());
        break;

      case 'resume':
        this.engine.state.paused = false;
        this.emitAndRecord(this.engine.snapshotEvent());
        this.scheduleNext();
        break;

      case 'set_speed':
        this.engine.state.speed = Math.min(4, Math.max(0.25, cmd.speed));
        this.emitAndRecord(this.engine.snapshotEvent());
        if (!this.engine.state.paused && !this.engine.state.ended) {
          this.stopTimer();
          this.scheduleNext();
        }
        break;

      case 'set_hitl_gate':
        this.engine.state.hitl_gate_enabled = cmd.enabled;
        this.emitAndRecord(this.engine.snapshotEvent());
        break;

      case 'human_action':
        try {
          this.engine.executeTool('human', cmd.tool, cmd.args, { bypassHitl: true });
          this.flushEngineEvents();
        } catch (err) {
          this.onEvent({
            type: 'error',
            data: { message: err instanceof Error ? err.message : String(err) },
          });
        }
        break;

      case 'approval_decision':
        this.engine.resolveApproval(cmd.request_id, cmd.approved);
        this.flushEngineEvents();
        break;

      case 'inject_event':
        this.engine.injectCrisisEvent(cmd.event_type, cmd.target_node);
        this.flushEngineEvents();
        break;

      case 'export_replay':
        if (this.recordedReplay) {
          this.recordedReplay.winner = this.engine.state.winner;
          const filename = `${this.recordedReplay.id}.json`;
          this.onEvent({
            type: 'replay_exported',
            data: {
              id: this.recordedReplay.id,
              filename,
              replay: JSON.parse(JSON.stringify(this.recordedReplay)) as ReplayFile,
            },
          });
        }
        break;
    }
  }

  private start(cmd: Extract<ClientCommand, { type: 'start' }>): void {
    this.stopTimer();
    const scenario = STANDALONE_SCENARIOS[cmd.scenario_id];
    if (!scenario) {
      this.onEvent({
        type: 'error',
        data: { message: `Unknown scenario '${cmd.scenario_id}'.` },
      });
      return;
    }

    this.lastStart = { ...cmd };
    this.agentIntervalTicks = Math.max(1, cmd.agent_interval_ticks ?? 4);
    this.engine = new StandaloneEngine(scenario, {
      seed: cmd.seed ?? 42,
      tickMs: cmd.tick_ms ?? 500,
      hitlGateEnabled: cmd.hitl_gate_enabled ?? true,
    });

    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    this.recordedReplay = {
      schema_version: '1.0',
      id: `replay-${scenario.id}-standalone-${stamp}`,
      created_at: new Date().toISOString(),
      scenario_id: scenario.id,
      scenario_name: scenario.name,
      provider: 'demo',
      model: 'standalone-heuristic-v1',
      seed: cmd.seed ?? 42,
      winner: null,
      events: [],
    };

    // Initial boot SIEM log is already embedded inside state_snapshot (matches ws.py)
    this.emitAndRecord(this.engine.snapshotEvent());
    this.engine.drainEvents();
    this.scheduleNext();
  }

  private flushEngineEvents(): void {
    if (!this.engine) return;
    for (const evt of this.engine.drainEvents()) {
      this.emitAndRecord(evt);
    }
    if (this.engine.state.ended) {
      this.stopTimer();
    }
  }

  private emitAndRecord(event: ServerEvent): void {
    if (this.recordedReplay && this.engine) {
      const tMs = this.engine.state.tick * this.engine.state.tick_ms;
      this.recordedReplay.events.push({
        t_ms: Math.max(0, tMs),
        event: JSON.parse(JSON.stringify(event)) as ServerEvent,
      });
      if (event.type === 'simulation_ended') {
        this.recordedReplay.winner = event.data.winner;
      }
    }
    this.onEvent(event);
  }

  private stopTimer(): void {
    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }

  private scheduleNext(): void {
    this.stopTimer();
    if (!this.engine || this.engine.state.ended || this.engine.state.paused) return;
    const delayMs = Math.max(16, Math.round(this.engine.state.tick_ms / Math.max(0.25, this.engine.state.speed)));
    this.timer = setTimeout(() => {
      this.timer = null;
      if (!this.engine || this.engine.state.ended || this.engine.state.paused) return;
      this.engine.stepTick();
      this.flushEngineEvents();
      if (!this.engine.state.ended) {
        this.engine.maybeStepAgents(this.agentIntervalTicks);
        this.flushEngineEvents();
      }
      if (!this.engine.state.ended && !this.engine.state.paused) {
        this.scheduleNext();
      }
    }, delayMs);
  }
}
