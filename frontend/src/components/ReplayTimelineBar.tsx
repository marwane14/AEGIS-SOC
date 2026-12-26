import { Pause, Play, Radio, SkipBack, SkipForward } from 'lucide-react';
import { useSimulationStore } from '../store/useSimulationStore';

export function ReplayTimelineBar() {
  const {
    backendAvailable,
    adapterMode,
    replayMeta,
    replayProgress,
    replayPlay,
    replayPause,
    replaySeek,
    replayStep,
    replaySetSpeed,
    returnToLive,
  } = useSimulationStore();

  if (adapterMode !== 'replay' || !replayProgress || !replayMeta) return null;

  const maxIdx = Math.max(0, replayProgress.totalEvents - 1);

  return (
    <div className="flex shrink-0 items-center justify-between gap-3 border-t border-cyan-500/30 bg-[#0B1120] px-3 py-2 text-xs">
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => replayStep(-1)}
          aria-label="Étape précédente"
          className="rounded border border-slate-700/60 bg-slate-900 p-1.5 text-slate-300 hover:border-cyan-500/50 cursor-pointer"
        >
          <SkipBack className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={() => (replayProgress.playing ? replayPause() : replayPlay())}
          aria-label={replayProgress.playing ? 'Pause replay' : 'Lire replay'}
          className="rounded border border-cyan-500/50 bg-cyan-500/15 p-1.5 text-cyan-200 hover:bg-cyan-500/25 cursor-pointer"
        >
          {replayProgress.playing ? (
            <Pause className="h-3.5 w-3.5" />
          ) : (
            <Play className="h-3.5 w-3.5" />
          )}
        </button>
        <button
          type="button"
          onClick={() => replayStep(1)}
          aria-label="Étape suivante"
          className="rounded border border-slate-700/60 bg-slate-900 p-1.5 text-slate-300 hover:border-cyan-500/50 cursor-pointer"
        >
          <SkipForward className="h-3.5 w-3.5" />
        </button>
        <div className="ml-1 font-mono text-[10px] text-slate-400">
          {replayMeta.provider}/{replayMeta.model} · {replayProgress.currentIndex + 1}/
          {replayProgress.totalEvents}
        </div>
      </div>

      <input
        type="range"
        min={0}
        max={maxIdx}
        value={replayProgress.currentIndex}
        onChange={(e) => replaySeek(Number(e.target.value))}
        className="h-1.5 flex-1 cursor-pointer accent-cyan-400"
      />

      <div className="flex items-center gap-1.5">
        {[1, 2, 4].map((spd) => (
          <button
            key={spd}
            type="button"
            onClick={() => replaySetSpeed(spd)}
            className={`rounded border px-1.5 py-0.5 font-mono text-[10px] cursor-pointer ${
              replayProgress.speed === spd
                ? 'border-cyan-500/50 bg-cyan-500/20 text-cyan-200'
                : 'border-slate-700/60 text-slate-400'
            }`}
          >
            {spd}x
          </button>
        ))}
        <button
          type="button"
          onClick={returnToLive}
          className="ml-1 flex items-center gap-1 rounded border border-emerald-500/40 bg-emerald-500/15 px-2 py-1 text-[11px] font-medium text-emerald-200 hover:bg-emerald-500/25 cursor-pointer"
        >
          <Radio className="h-3 w-3" /> {backendAvailable ? 'Live' : 'Mode Demo'}
        </button>
      </div>
    </div>
  );
}
