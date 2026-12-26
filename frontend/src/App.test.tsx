import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import App from './App';

describe('App smoke test', () => {
  it('renders TopCommandBar, War-Room, Topology, and SIEM panels cleanly', () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: true,
        json: async () => ({ scenarios: [] }),
      })),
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
