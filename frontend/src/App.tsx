import { useEffect } from 'react';
import { AlertCircle, X } from 'lucide-react';
import { AgentWarRoom } from './components/AgentWarRoom';
import { FloatingTopBar } from './components/FloatingTopBar';
import { PostMortemModal } from './components/PostMortemModal';
import { SiemHitlPanel } from './components/SiemHitlPanel';
import { TacticalCaptionBar } from './components/TacticalCaptionBar';
import { TopologyCanvas } from './components/TopologyCanvas';
import { useSimulationStore } from './store/useSimulationStore';

export default function App() {
  const {
    initializeSession,
    disconnectAdapter,
    lastError,
    clearError,
    setSelectedNodeId,
    setCaptionThinkingOpen,
  } = useSimulationStore();

  useEffect(() => {
    void initializeSession();
    return () => {
      disconnectAdapter();
    };
  }, [initializeSession, disconnectAdapter]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setSelectedNodeId(null);
        setCaptionThinkingOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [setSelectedNodeId, setCaptionThinkingOpen]);

  return (
    <div className="relative h-screen w-screen overflow-hidden bg-[#070B14] text-slate-100">
      {/* Full-screen 100vw × 100vh Network Topology Canvas */}
      <TopologyCanvas />

      {/* 3 Floating Top Islands */}
      <FloatingTopBar />

      {/* Dismissible floating error toast */}
      {lastError && (
        <div className="fixed left-1/2 top-20 z-50 flex max-w-[90vw] -translate-x-1/2 items-center gap-3 rounded-full border border-rose-500/50 bg-[#1B0B13]/92 px-4 py-1.5 text-xs text-rose-200 shadow-2xl backdrop-blur-xl">
          <div className="flex items-center gap-2">
            <AlertCircle className="h-3.5 w-3.5 shrink-0" />
            <span>{lastError}</span>
          </div>
          <button
            type="button"
            onClick={clearError}
            aria-label="Fermer l'alerte"
            className="rounded-full p-0.5 hover:bg-rose-500/20 cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Collapsible Floating Glassmorphism Side Drawers */}
      <AgentWarRoom />
      <SiemHitlPanel />

      {/* Bottom-center 1-line Tactical Caption & Integrated Replay Dock */}
      <TacticalCaptionBar />

      {/* Post-Mortem Debriefing Modal */}
      <PostMortemModal />
    </div>
  );
}
