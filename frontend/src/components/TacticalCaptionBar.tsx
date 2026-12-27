import { useEffect, useState } from 'react';
import { Pause, Play, Radio, SkipBack, SkipForward, X } from 'lucide-react';
import { getShortScenarioLabel } from '../types/effects';
import { useSimulationStore } from '../store/useSimulationStore';

export function TacticalCaptionBar() {
  const {
    state,
    adapterMode,
    thoughts,
    tacticalCaption,
    captionThinkingOpen,
    setCaptionThinkingOpen,
    lastServerEventAt,
    nextExpectedTeam,
    backendAvailable,
    availableReplays,
    replayMeta,
    replayProgress,
    replayPlay,
    replayPause,
    replaySeek,
    replayStep,
    replaySetSpeed,
    loadReplayById,
    returnToLive,
  } = useSimulationStore();

  const [nowMs, setNowMs] = useState(() => Date.now());

  const isLiveLlmRunning = Boolean(
    state &&
      adapterMode === 'websocket' &&
      state.running &&
      !state.paused &&
      !state.ended &&
      state.mode !== 'demo',
  );

  useEffect(() => {
    if (!isLiveLlmRunning) return;
    const timer = setInterval(() => setNowMs(Date.now()), 250);
    return () => clearInterval(timer);
  }, [isLiveLlmRunning]);

  if (!state) return null;

  const showThinkingWave = isLiveLlmRunning && lastServerEventAt > 0 && nowMs - lastServerEventAt > 650;

  const linkedThought = tacticalCaption?.thoughtId
    ? thoughts.find((t) => t.id === tacticalCaption.thoughtId) ?? null
    : thoughts[0] ?? null;

  const hasThinkingText = Boolean(linkedThought?.thinking && linkedThought.thinking.trim().length > 0);

  const isReplay = adapterMode === 'replay' && Boolean(replayProgress && replayMeta);
  const maxIdx = replayProgress ? Math.max(0, replayProgress.totalEvents - 1) : 0;

  const dotColor = showThinkingWave
    ? nextExpectedTeam === 'red'
      ? 'bg-rose-400'
      : 'bg-cyan-400'
    : tacticalCaption?.team === 'red'
      ? 'bg-rose-400'
      : tacticalCaption?.team === 'blue'
        ? 'bg-cyan-400'
        : tacticalCaption?.team === 'human'
          ? 'bg-emerald-400'
          : tacticalCaption?.team === 'system'
            ? 'bg-amber-400'
            : 'bg-slate-500';

  return (
    <div className="pointer-events-none fixed bottom-4 left-1/2 z-30 flex max-w-[92vw] -translate-x-1/2 flex-col items-center gap-2">
      {/* Thinking Popover Bubble above caption pill */}
      {captionThinkingOpen && hasThinkingText && linkedThought && (
        <div
          role="dialog"
          aria-label="Raisonnement complet de l'agent"
          className="pointer-events-auto w-[680px] max-w-[90vw] rounded-2xl border border-slate-700/65 bg-[#0B1120]/95 p-3 shadow-[0_18px_48px_rgba(0,0,0,0.68)] backdrop-blur-2xl"
        >
          <div className="mb-1.5 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 font-mono text-[10.5px]">
              <span
                className={`font-bold uppercase tracking-wider ${
                  linkedThought.team === 'red' ? 'text-rose-400' : 'text-cyan-400'
                }`}
              >
                {linkedThought.agent_name}
              </span>
              <span className="text-slate-500">
                T{linkedThought.tick} · {linkedThought.tokens} tok · {linkedThought.latency_ms}ms
              </span>
            </div>
            <button
              type="button"
              onClick={() => setCaptionThinkingOpen(false)}
              aria-label="Fermer la bulle de réflexion"
              className="rounded-lg p-0.5 text-slate-400 hover:bg-slate-800 hover:text-white cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          <p className="max-h-24 overflow-y-auto whitespace-pre-wrap rounded-xl border border-slate-800 bg-[#070B14]/88 px-3 py-2 font-mono text-[10.5px] leading-relaxed text-slate-300">
            {linkedThought.thinking}
          </p>
        </div>
      )}

      {/* Unified Floating Bottom Pill (1-line Tactical Caption + Minimalist Replay Dock) */}
      <div className="pointer-events-auto flex flex-col overflow-hidden rounded-2xl border border-slate-700/55 bg-[#0B1120]/82 shadow-[0_12px_36px_rgba(0,0,0,0.55)] backdrop-blur-xl">
        {/* Single-line Tactical Caption Row */}
        <div className="flex min-h-[38px] items-center justify-center gap-2.5 px-4 py-1.5 text-xs">
          {showThinkingWave ? (
            <div className="flex items-center gap-2 whitespace-nowrap">
              <div className="flex h-3.5 items-end gap-[2.5px]" aria-hidden="true">
                {[0, 0.16, 0.32].map((delay) => (
                  <span
                    key={delay}
                    style={{ animationDelay: `${delay}s` }}
                    className={`h-full w-[3px] rounded-full animate-thinking-bar ${
                      nextExpectedTeam === 'red' ? 'bg-rose-400' : 'bg-cyan-400'
                    }`}
                  />
                ))}
              </div>
              <span
                className={`font-medium ${
                  nextExpectedTeam === 'red' ? 'text-rose-200' : 'text-cyan-200'
                }`}
              >
                {nextExpectedTeam === 'red'
                  ? 'Red Team réfléchit…'
                  : 'Blue Team analyse…'}
              </span>
            </div>
          ) : (
            <div className="flex items-center gap-2">
              <span className={`h-2 w-2 shrink-0 rounded-full ${dotColor}`} />
              <span className="max-w-[680px] truncate font-medium text-slate-100">
                {tacticalCaption?.text ??
                  (state.ended
                    ? state.end_reason ?? 'Simulation terminée.'
                    : 'Simulation prête — en attente de la prochaine action…')}
              </span>
              {tacticalCaption?.mitreTechniqueId && (
                <span className="shrink-0 rounded-full border border-rose-500/40 bg-rose-500/15 px-1.5 py-0.5 font-mono text-[9.5px] font-semibold text-rose-200">
                  {tacticalCaption.mitreTechniqueId}
                </span>
              )}
              {hasThinkingText && (
                <button
                  type="button"
                  onClick={() => setCaptionThinkingOpen(!captionThinkingOpen)}
                  aria-label="Afficher le raisonnement IA"
                  title="Lire le bloc thinking complet"
                  className={`ml-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border text-xs transition cursor-pointer ${
                    captionThinkingOpen
                      ? 'border-cyan-400/70 bg-cyan-500/25'
                      : 'border-slate-700/70 bg-slate-900/70 hover:border-cyan-500/50 hover:bg-slate-800'
                  }`}
                >
                  💭
                </button>
              )}
            </div>
          )}
        </div>

        {/* Minimalist Integrated Replay Bar (Replay mode only) */}
        {isReplay && replayProgress && replayMeta && (
          <div className="flex flex-nowrap items-center justify-between gap-2 border-t border-slate-700/45 bg-[#070B14]/65 px-3 py-1.5 text-[11px] whitespace-nowrap">
            <div className="flex shrink-0 items-center gap-1">
              <button
                type="button"
                onClick={() => replayStep(-1)}
                aria-label="Étape précédente"
                className="rounded-full p-1 text-slate-300 transition hover:bg-slate-800 hover:text-white cursor-pointer"
              >
                <SkipBack className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => (replayProgress.playing ? replayPause() : replayPlay())}
                aria-label={replayProgress.playing ? 'Pause replay' : 'Lire replay'}
                className="flex h-6 w-6 items-center justify-center rounded-full border border-cyan-500/50 bg-cyan-500/18 text-cyan-200 transition hover:bg-cyan-500/28 cursor-pointer"
              >
                {replayProgress.playing ? (
                  <Pause className="h-3 w-3" />
                ) : (
                  <Play className="h-3 w-3" />
                )}
              </button>
              <button
                type="button"
                onClick={() => replayStep(1)}
                aria-label="Étape suivante"
                className="rounded-full p-1 text-slate-300 transition hover:bg-slate-800 hover:text-white cursor-pointer"
              >
                <SkipForward className="h-3.5 w-3.5" />
              </button>
              <span className="ml-1 font-mono text-[10px] text-slate-400">
                {replayProgress.currentIndex + 1}/{replayProgress.totalEvents}
              </span>
            </div>

            <input
              type="range"
              aria-label="Position dans le replay"
              min={0}
              max={maxIdx}
              value={replayProgress.currentIndex}
              onChange={(e) => replaySeek(Number(e.target.value))}
              className="h-1.5 w-32 shrink cursor-pointer accent-cyan-400 md:w-44 lg:w-64"
            />

            <div className="flex shrink-0 items-center gap-1">
              {[1, 2, 4].map((spd) => (
                <button
                  key={spd}
                  type="button"
                  onClick={() => replaySetSpeed(spd)}
                  className={`rounded-full px-1.5 py-0.5 font-mono text-[10px] transition cursor-pointer ${
                    replayProgress.speed === spd
                      ? 'bg-cyan-500/22 font-bold text-cyan-200'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {spd}x
                </button>
              ))}

              {availableReplays.length > 1 && (
                <>
                  <span className="mx-1 h-3.5 w-px bg-slate-700/60" />
                  <div className="flex items-center gap-1">
                    {availableReplays.slice(0, 2).map((r) => {
                      const active = replayMeta.id === r.id;
                      const label = getShortScenarioLabel(
                        r.scenario_id ?? r.id,
                        r.scenario_name ?? undefined,
                      );
                      return (
                        <button
                          key={r.id}
                          type="button"
                          onClick={() => void loadReplayById(r.id, { autoPlay: false })}
                          className={`rounded-full border px-2 py-0.5 font-mono text-[9.5px] font-medium transition cursor-pointer ${
                            active
                              ? 'border-fuchsia-500/45 bg-fuchsia-500/18 text-fuchsia-100'
                              : 'border-slate-700/60 text-slate-400 hover:border-slate-500 hover:text-slate-200'
                          }`}
                        >
                          {label}
                        </button>
                      );
                    })}
                  </div>
                </>
              )}

              <button
                type="button"
                onClick={returnToLive}
                className="ml-1 inline-flex items-center gap-1 rounded-full border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-0.5 text-[10.5px] font-medium text-emerald-200 transition hover:bg-emerald-500/25 cursor-pointer"
              >
                <Radio className="h-3 w-3" />
                {backendAvailable ? 'Live' : 'Demo'}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
