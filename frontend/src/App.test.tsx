import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import App from './App';
import { useSimulationStore } from './store/useSimulationStore';

describe('App Canvas-First shell', () => {
  afterEach(() => {
    useSimulationStore.setState({
      warRoomOpen: false,
      siemOpen: false,
      selectedNodeId: null,
      state: null,
    });
    vi.unstubAllGlobals();
  });

  it('renders 3 floating top islands, closed-by-default IA/SIEM tabs, and opens drawers on click', async () => {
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

    await act(async () => {
      render(<App />);
      await Promise.resolve();
      await Promise.resolve();
    });

    // 3 floating top islands visible
    expect(screen.getByLabelText('Contexte et configuration')).toBeInTheDocument();
    expect(screen.getByLabelText('Indicateurs vitaux et télémétrie')).toBeInTheDocument();
    expect(screen.getByLabelText('Lancer la simulation')).toBeInTheDocument();
    expect(screen.getByText('AEGIS-SOC Command Center')).toBeInTheDocument();

    // Drawers closed by default — only edge tabs visible
    expect(screen.queryByRole('complementary', { name: 'Agent War-Room' })).not.toBeInTheDocument();
    expect(screen.queryByRole('complementary', { name: 'Flux SIEM / EDR' })).not.toBeInTheDocument();

    const iaTab = screen.getByLabelText('Ouvrir le tiroir IA');
    const siemTab = screen.getByLabelText('Ouvrir le tiroir SIEM');
    expect(iaTab).toBeInTheDocument();
    expect(siemTab).toBeInTheDocument();

    // Open both glassmorphism overlay drawers on demand
    fireEvent.click(iaTab);
    fireEvent.click(siemTab);
    expect(screen.getByText('Agent War-Room')).toBeInTheDocument();
    expect(screen.getByText('Flux SIEM / EDR')).toBeInTheDocument();

    // Close them cleanly
    fireEvent.click(screen.getByLabelText('Fermer le tiroir IA'));
    fireEvent.click(screen.getByLabelText('Fermer le tiroir SIEM'));
    expect(screen.queryByText('Agent War-Room')).not.toBeInTheDocument();
    expect(screen.queryByText('Flux SIEM / EDR')).not.toBeInTheDocument();
  });
});
