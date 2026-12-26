import type { ClientCommand, ServerEvent } from '../types/simulation';
import type { DataSourceAdapter, ServerEventHandler, StatusHandler } from './DataSourceAdapter';

function defaultWsUrl(): string {
  const custom = import.meta.env?.VITE_WS_URL as string | undefined;
  if (custom) return custom;
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${protocol}//${window.location.host}/ws/simulation`;
}

export class WebSocketAdapter implements DataSourceAdapter {
  readonly kind = 'websocket' as const;
  private socket: WebSocket | null = null;
  private readonly url: string;
  private readonly onEvent: ServerEventHandler;
  private readonly onStatus: StatusHandler;

  constructor(
    onEvent: ServerEventHandler,
    onStatus: StatusHandler,
    url: string = defaultWsUrl(),
  ) {
    this.onEvent = onEvent;
    this.onStatus = onStatus;
    this.url = url;
  }

  connect(): void {
    if (this.socket && (this.socket.readyState === WebSocket.OPEN || this.socket.readyState === WebSocket.CONNECTING)) {
      return;
    }
    this.onStatus('connecting');
    try {
      const ws = new WebSocket(this.url);
      this.socket = ws;

      ws.onopen = () => {
        this.onStatus('connected');
      };

      ws.onmessage = (msg) => {
        try {
          const parsed = JSON.parse(String(msg.data)) as ServerEvent;
          if (parsed && typeof parsed === 'object' && 'type' in parsed) {
            this.onEvent(parsed);
          }
        } catch {
          this.onEvent({ type: 'error', data: { message: 'Received malformed WebSocket payload.' } });
        }
      };

      ws.onerror = () => {
        this.onStatus('error');
      };

      ws.onclose = () => {
        if (this.socket === ws) {
          this.socket = null;
          this.onStatus('disconnected');
        }
      };
    } catch {
      this.onStatus('error');
    }
  }

  disconnect(): void {
    if (this.socket) {
      const ws = this.socket;
      this.socket = null;
      ws.close();
    }
    this.onStatus('disconnected');
  }

  sendCommand(cmd: ClientCommand): void {
    if (!this.socket || this.socket.readyState !== WebSocket.OPEN) {
      this.onEvent({
        type: 'error',
        data: { message: 'Backend WebSocket non connecté. Vérifiez que FastAPI est démarré.' },
      });
      return;
    }
    this.socket.send(JSON.stringify(cmd));
  }
}
