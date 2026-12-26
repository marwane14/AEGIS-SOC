import { useEffect } from 'react';
import { AlertCircle, X } from 'lucide-react';
import { AgentWarRoom } from './components/AgentWarRoom';
import { PostMortemModal } from './components/PostMortemModal';
import { SiemHitlPanel } from './components/SiemHitlPanel';
import { TopCommandBar } from './components/TopCommandBar';
import { TopologyCanvas } from './components/TopologyCanvas';
import { useSimulationStore } from './store/useSimulationStore';

export default function App() {
  const {
    fetchScenarios,
    fetchProviderStatus,
    fetchReplays,
    connectWebSocket,
    disconnectAdapter,
    lastError,
    clearError,
  } = useSimulationStore();

  useEffect(() => {
    void fetchScenarios();
    void fetchProviderStatus();
    void fetchReplays();
    connectWebSocket();
    return () => {
      disconnectAdapter();
    };
  }, [fetchScenarios, fetchProviderStatus, fetchReplays, connectWebSocket, disconnectAdapter]);

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-[#070B14] text-slate-100">
      <TopCommandBar />

      {lastError && (
        <div className="flex shrink-0 items-center justify-between border-b border-rose-500/40 bg-rose-500/15 px-4 py-1.5 text-xs text-rose-200">
          <div className="flex items-center gap-2">
            <AlertCircle className="h-3.5 w-3.5 shrink-0" />
            <span>{lastError}</span>
          </div>
          <button
            type="button"
            onClick={clearError}
            aria-label="Fermer l'alerte"
            className="rounded p-0.5 hover:bg-rose-500/20 cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      <div className="flex min-h-0 flex-1 overflow-hidden">
        <AgentWarRoom />
        <TopologyCanvas />
        <SiemHitlPanel />
      </div>

      <PostMortemModal />
    </div>
  );
}
