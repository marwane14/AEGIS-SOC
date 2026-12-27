import type { NodeBubbleTone } from '../types/effects';
import { useSimulationStore } from '../store/useSimulationStore';
import { computeHitlAnchor, type NodePosition } from '../utils/topologyLayout';

interface NodeAlertBubblesProps {
  positions: Record<string, NodePosition>;
}

const TONE_CLASSES: Record<NodeBubbleTone, string> = {
  danger:
    'border-rose-500/60 bg-[#230B14]/92 text-rose-100 shadow-[0_6px_20px_rgba(244,63,94,0.32)]',
  warning:
    'border-amber-500/60 bg-[#211608]/92 text-amber-100 shadow-[0_6px_20px_rgba(245,158,11,0.28)]',
  info:
    'border-cyan-500/55 bg-[#071D29]/92 text-cyan-100 shadow-[0_6px_20px_rgba(6,182,212,0.28)]',
  success:
    'border-emerald-500/55 bg-[#072117]/92 text-emerald-100 shadow-[0_6px_20px_rgba(16,185,129,0.26)]',
};

export function NodeAlertBubbles({ positions }: NodeAlertBubblesProps) {
  const { state, nodeBubbles } = useSimulationStore();
  if (!state) return null;

  const bubbles = Object.values(nodeBubbles);
  if (bubbles.length === 0) return null;

  const hitlNodeIds = new Set(
    state.pending_approvals
      .filter((req) => req.status === 'pending' && req.target_node)
      .map((req) => req.target_node as string),
  );

  return (
    <>
      {bubbles.map((bubble) => {
        if (hitlNodeIds.has(bubble.nodeId)) return null;
        const pos = positions[bubble.nodeId];
        if (!pos) return null;
        const anchor = computeHitlAnchor(pos);

        return (
          <div
            key={bubble.id}
            style={{
              left: `${anchor.leftPct.toFixed(2)}%`,
              top: `${anchor.topPct.toFixed(2)}%`,
            }}
            role="status"
            aria-live="polite"
            className={`pointer-events-none absolute z-25 whitespace-nowrap rounded-full border px-2.5 py-0.5 text-[10.5px] font-semibold tracking-tight backdrop-blur-md animate-node-bubble ${TONE_CLASSES[bubble.tone]}`}
          >
            {bubble.text}
          </div>
        );
      })}
    </>
  );
}
