import type { ClientCommand, ReplayFile, ServerEvent } from '../types/simulation';
import type { DataSourceAdapter, ServerEventHandler, StatusHandler } from './DataSourceAdapter';

export interface ReplayProgress {
  currentIndex: number;
  totalEvents: number;
  playing: boolean;
  speed: number;
}

export type ReplayProgressHandler = (progress: ReplayProgress) => void;

export class ReplayAdapter implements DataSourceAdapter {
  readonly kind = 'replay' as const;
  private readonly replay: ReplayFile;
  private readonly onEvent: ServerEventHandler;
  private readonly onStatus: StatusHandler;
  private readonly onProgress?: ReplayProgressHandler;
  private readonly onResetState?: () => void;

  private currentIndex = 0;
  private playing = false;
  private speed = 1.0;
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    replay: ReplayFile,
    onEvent: ServerEventHandler,
    onStatus: StatusHandler,
    options?: {
      onProgress?: ReplayProgressHandler;
      onResetState?: () => void;
    },
  ) {
    this.replay = replay;
    this.onEvent = onEvent;
    this.onStatus = onStatus;
    this.onProgress = options?.onProgress;
    this.onResetState = options?.onResetState;
  }

  connect(): void {
    this.onStatus('connected');
    this.seek(0);
  }

  disconnect(): void {
    this.pause();
    this.onStatus('disconnected');
  }

  sendCommand(cmd: ClientCommand): void {
    if (cmd.type === 'pause') {
      this.pause();
    } else if (cmd.type === 'resume') {
      this.play();
    } else if (cmd.type === 'set_speed') {
      this.setSpeed(cmd.speed);
    } else if (cmd.type === 'reset') {
      this.pause();
      this.seek(0);
    }
  }

  play(): void {
    if (this.playing || this.replay.events.length === 0) return;
    if (this.currentIndex >= this.replay.events.length - 1) {
      this.seek(0);
    }
    this.playing = true;
    this.emitProgress();
    this.scheduleNext();
  }

  pause(): void {
    this.playing = false;
    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    this.emitProgress();
  }

  setSpeed(speed: number): void {
    this.speed = Math.min(4.0, Math.max(0.25, speed));
    this.emitProgress();
    if (this.playing) {
      if (this.timer !== null) clearTimeout(this.timer);
      this.scheduleNext();
    }
  }

  stepForward(): void {
    this.pause();
    if (this.currentIndex < this.replay.events.length - 1) {
      this.currentIndex += 1;
      this.emitEvent(this.replay.events[this.currentIndex].event);
      this.emitProgress();
    }
  }

  stepBackward(): void {
    this.pause();
    this.seek(Math.max(0, this.currentIndex - 1));
  }

  seek(targetIndex: number): void {
    const maxIdx = Math.max(0, this.replay.events.length - 1);
    const clamped = Math.min(maxIdx, Math.max(0, targetIndex));
    this.onResetState?.();
    for (let i = 0; i <= clamped && i < this.replay.events.length; i += 1) {
      this.emitEvent(this.replay.events[i].event);
    }
    this.currentIndex = clamped;
    this.emitProgress();
  }

  getProgress(): ReplayProgress {
    return {
      currentIndex: this.currentIndex,
      totalEvents: this.replay.events.length,
      playing: this.playing,
      speed: this.speed,
    };
  }

  private scheduleNext(): void {
    if (!this.playing) return;
    if (this.currentIndex >= this.replay.events.length - 1) {
      this.playing = false;
      this.emitProgress();
      return;
    }
    const curr = this.replay.events[this.currentIndex];
    const next = this.replay.events[this.currentIndex + 1];
    const rawDelta = Math.max(25, next.t_ms - curr.t_ms);
    const delayMs = Math.min(1200, Math.max(16, Math.round(rawDelta / this.speed)));

    this.timer = setTimeout(() => {
      this.timer = null;
      if (!this.playing) return;
      this.currentIndex += 1;
      this.emitEvent(this.replay.events[this.currentIndex].event);
      this.emitProgress();
      this.scheduleNext();
    }, delayMs);
  }

  private emitEvent(event: ServerEvent): void {
    this.onEvent(event);
  }

  private emitProgress(): void {
    this.onProgress?.(this.getProgress());
  }
}
