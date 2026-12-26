import type { ClientCommand, ConnectionStatus, ServerEvent } from '../types/simulation';

export type ServerEventHandler = (event: ServerEvent) => void;
export type StatusHandler = (status: ConnectionStatus) => void;

export interface DataSourceAdapter {
  readonly kind: 'websocket' | 'replay' | 'standalone';
  connect(): void;
  disconnect(): void;
  sendCommand(cmd: ClientCommand): void;
}
