import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import App from './App';

describe('App smoke test', () => {
  it('renders TopCommandBar, War-Room, Topology, and SIEM panels cleanly', () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string) => {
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
        if (input.includes('/api/health')) {
          return {
            ok: true,
            json: async () => ({
              status: 'ok',
              service: 'aegis-soc-backend',
              default_provider: 'demo',
              ollama_model: 'gemma4:12b',
              scenarios_available: 2,
            }),
          };
        }
        if (input.includes('/api/replays')) {
          return {
            ok: true,
            json: async () => ({ replays: [] }),
          };
        }
        return {
          ok: true,
          json: async () => ({ scenarios: [] }),
        };
      }),
    );
    vi.stubGlobal(
      'WebSocket',
      class {
        static OPEN = 1;
        static CONNECTING = 0;
        readyState = 1;
        close() {}
        send() {}
      },
    );

    render(<App />);
    expect(screen.getByText('AEGIS-SOC')).toBeInTheDocument();
    expect(screen.getByText('Agent War-Room')).toBeInTheDocument();
    expect(screen.getByText('Flux SIEM / EDR')).toBeInTheDocument();
    expect(screen.getByText('AEGIS-SOC Command Center')).toBeInTheDocument();
  });
});
