import { Check, X } from 'lucide-react';
import { formatHitlPrompt } from '../types/effects';
import { useSimulationStore } from '../store/useSimulationStore';
import { computeHitlAnchor, type NodePosition } from '../utils/topologyLayout';

interface NodeHitlBubbleProps {
  positions: Record<string, NodePosition>;
}

const RING_RADIUS = 13;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

export function NodeHitlBubble({ positions }: NodeHitlBubbleProps) {
  const { state, resolveApproval } = useSimulationStore();
  if (!state) return null;

  const pending = state.pending_approvals.filter((req) => req.status === 'pending');
  if (pending.length === 0) return null;

  return (
    <>
      {pending.map((req) => {
        const pos = req.target_node ? positions[req.target_node] : undefined;
        const ticksLeft = Math.max(0, req.expires_at_tick - state.tick);
        const ratio = Math.min(1, Math.max(0, ticksLeft / 12));
        const dashOffset = RING_CIRCUMFERENCE * (1 - ratio);
        const prompt = formatHitlPrompt(req, state.nodes);

        const style = pos
          ? {
              left: `${computeHitlAnchor(pos).leftPct.toFixed(2)}%`,
              top: `${computeHitlAnchor(pos).topPct.toFixed(2)}%`,
            }
          : {
              left: '50%',
              bottom: '13%',
            };

        return (
          <div
            key={req.id}
            style={style}
            role="alertdialog"
            aria-label={prompt}
            onClick={(e) => e.stopPropagation()}
            className={`pointer-events-auto absolute z-30 flex items-center gap-2.5 rounded-full border border-amber-400/60 bg-[#17120A]/94 px-3 py-1.5 shadow-[0_0_24px_rgba(245,158,11,0.35)] backdrop-blur-xl ${
              pos ? '-translate-x-1/2 -translate-y-full' : '-translate-x-1/2'
            }`}
          >
            {/* Countdown ring */}
            <div className="relative flex h-8 w-8 shrink-0 items-center justify-center">
              <svg viewBox="0 0 32 32" className="h-8 w-8 -rotate-90">
                <circle
                  cx="16"
                  cy="16"
                  r={RING_RADIUS}
                  fill="none"
                  stroke="rgba(245,158,11,0.22)"
                  strokeWidth="2.8"
                />
                <circle
                  cx="16"
                  cy="16"
                  r={RING_RADIUS}
                  fill="none"
                  stroke="#FBBF24"
                  strokeWidth="2.8"
                  strokeLinecap="round"
                  strokeDasharray={RING_CIRCUMFERENCE}
                  strokeDashoffset={dashOffset}
                  className="transition-all duration-300"
                />
              </svg>
              <span className="absolute font-mono text-[9.5px] font-bold text-amber-200">
                {ticksLeft}
              </span>
            </div>

            <div className="min-w-0 leading-tight">
              <div className="whitespace-nowrap text-[11.5px] font-semibold text-amber-100">
                {prompt}
              </div>
              <div className="whitespace-nowrap font-mono text-[9.5px] text-amber-300/80">
                SLA -{req.estimated_sla_impact}% · {req.estimated_cost_per_tick_eur}€/t
              </div>
            </div>

            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => resolveApproval(req.id, true)}
                aria-label="Approuver"
                title="Approuver l'action"
                className="flex h-7 w-7 items-center justify-center rounded-full border border-emerald-400/60 bg-emerald-500/20 text-emerald-200 transition hover:bg-emerald-500/35 cursor-pointer"
              >
                <Check className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => resolveApproval(req.id, false)}
                aria-label="Refuser"
                title="Refuser l'action"
                className="flex h-7 w-7 items-center justify-center rounded-full border border-rose-400/60 bg-rose-500/20 text-rose-200 transition hover:bg-rose-500/35 cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        );
      })}
    </>
  );
}
