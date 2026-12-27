import { useEffect, useState } from 'react';
import { Bot, Brain, ChevronDown, ChevronRight, Terminal, X } from 'lucide-react';
import type { MitrePhase, WarRoomTab } from '../types/simulation';
import { useSimulationStore } from '../store/useSimulationStore';

const MITRE_PHASES: { phase: MitrePhase; short: string }[] = [
  { phase: 'Reconnaissance', short: 'Recon' },
  { phase: 'Initial Access', short: 'Init' },
  { phase: 'Credential Access', short: 'Creds' },
  { phase: 'Lateral Movement', short: 'Lat.' },
  { phase: 'Defense Evasion', short: 'Evas.' },
  { phase: 'Exfiltration', short: 'Exfil' },
  { phase: 'Impact', short: 'Impact' },
];

export function AgentWarRoom() {
  const {
    warRoomOpen,
    setWarRoomOpen,
    toggleWarRoom,
    thoughts,
    actions,
    warRoomTab,
    setWarRoomTab,
    state,
    setSelectedNodeId,
    lastActivityTeam,
    lastActivityAt,
    adapterMode,
    lastServerEventAt,
    nextExpectedTeam,
  } = useSimulationStore();
  const [expandedThinking, setExpandedThinking] = useState<Record<string, boolean>>({});
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const hasRecentActivity = lastActivityAt > 0 && Date.now() - lastActivityAt < 3500;
    const isLiveLlm = Boolean(
      state &&
        adapterMode === 'websocket' &&
        state.running &&
        !state.paused &&
        !state.ended &&
        state.mode !== 'demo',
    );
    if (!hasRecentActivity && !isLiveLlm) return;
    const timer = setInterval(() => setNowMs(Date.now()), 400);
    return () => clearInterval(timer);
  }, [lastActivityAt, state, adapterMode]);

  const isLiveLlmThinking = Boolean(
    state &&
      adapterMode === 'websocket' &&
      state.running &&
      !state.paused &&
      !state.ended &&
      state.mode !== 'demo' &&
      lastServerEventAt > 0 &&
      nowMs - lastServerEventAt > 650,
  );
  const recentActive = lastActivityAt > 0 && nowMs - lastActivityAt < 3000;
  const indicatorTeam = isLiveLlmThinking
    ? nextExpectedTeam
    : recentActive
      ? lastActivityTeam
      : null;

  const filteredThoughts = thoughts.filter((t) =>
    warRoomTab === 'all' ? true : t.team === warRoomTab,
  );
  const filteredActions = actions.filter((a) =>
    warRoomTab === 'all' ? true : a.team === warRoomTab,
  );

  const observedPhases = new Set(
    (state?.mitre_observations ?? []).map((obs) => obs.phase),
  );

  const tabs: { id: WarRoomTab; label: string }[] = [
    { id: 'all', label: 'Tous' },
    { id: 'red', label: 'Red' },
    { id: 'blue', label: 'Blue' },
  ];

  const dotClass =
    indicatorTeam === 'red'
      ? 'bg-rose-400 shadow-[0_0_10px_#F43F5E] animate-pulse'
      : indicatorTeam === 'blue'
        ? 'bg-cyan-400 shadow-[0_0_10px_#06B6D4] animate-pulse'
        : 'bg-slate-500/70';

  return (
    <>
      {/* Discreet Left-Edge Toggle Tab */}
      {!warRoomOpen && (
        <button
          type="button"
          onClick={toggleWarRoom}
          aria-label="Ouvrir le tiroir IA"
          aria-expanded={false}
          className="fixed left-3 top-1/2 z-30 flex -translate-y-1/2 flex-col items-center gap-2 rounded-2xl border border-slate-700/55 bg-[#0B1120]/78 px-2.5 py-3 shadow-[0_8px_28px_rgba(0,0,0,0.48)] backdrop-blur-xl transition hover:border-cyan-500/45 hover:bg-[#0F172A]/88 cursor-pointer"
        >
          <span className={`h-2 w-2 rounded-full ${dotClass}`} />
          <Bot className="h-4 w-4 text-cyan-300" />
          <span className="font-mono text-[10px] font-bold tracking-widest text-slate-200">
            IA
          </span>
        </button>
      )}

      {/* Floating Glassmorphism War-Room Overlay Drawer */}
      {warRoomOpen && (
        <aside
          aria-label="Agent War-Room"
          className="fixed bottom-20 left-3 top-20 z-40 flex w-[372px] max-w-[92vw] flex-col overflow-hidden rounded-2xl border border-slate-700/55 bg-[#0B1120]/86 shadow-[0_24px_64px_rgba(0,0,0,0.65)] backdrop-blur-2xl"
        >
          {/* Header */}
          <div className="flex items-center justify-between border-b border-slate-700/45 px-3.5 py-2.5">
            <div className="flex items-center gap-2">
              <span className={`h-2 w-2 rounded-full ${dotClass}`} />
              <Bot className="h-4 w-4 text-cyan-400" />
              <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-100">
                Agent War-Room
              </h2>
            </div>

            <div className="flex items-center gap-1.5">
              <div className="flex rounded-full border border-slate-700/60 bg-[#070B14]/90 p-0.5 text-[10px]">
                {tabs.map((tab) => {
                  const active = warRoomTab === tab.id;
                  const activeClass =
                    tab.id === 'red'
                      ? 'bg-rose-500/20 text-rose-300'
                      : tab.id === 'blue'
                        ? 'bg-cyan-500/20 text-cyan-300'
                        : 'bg-slate-700/70 text-slate-100';
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setWarRoomTab(tab.id)}
                      className={`rounded-full px-2 py-0.5 font-medium transition cursor-pointer ${
                        active ? activeClass : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {tab.label}
                    </button>
                  );
                })}
              </div>
              <button
                type="button"
                onClick={() => setWarRoomOpen(false)}
                aria-label="Fermer le tiroir IA"
                className="rounded-lg p-1 text-slate-400 transition hover:bg-slate-800/80 hover:text-white cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          {/* Reasoning & Tool Calls Stream */}
          <div className="flex-1 space-y-2.5 overflow-y-auto p-3">
            {filteredThoughts.length === 0 && filteredActions.length === 0 && (
              <div className="flex h-40 flex-col items-center justify-center rounded-xl border border-dashed border-slate-700/60 bg-[#070B14]/55 p-4 text-center text-xs text-slate-500">
                <Brain className="mb-2 h-5 w-5 text-slate-600" />
                <p>Lancez une simulation pour observer les délibérations Red / Blue.</p>
              </div>
            )}

            {/* Recent Tool Calls */}
            {filteredActions.slice(0, 8).map((act) => {
              const isRed = act.team === 'red';
              const isHuman = act.team === 'human';
              const borderColor = isRed
                ? 'border-rose-500/30 bg-rose-500/6'
                : isHuman
                  ? 'border-amber-500/35 bg-amber-500/6'
                  : 'border-cyan-500/30 bg-cyan-500/6';
              const badgeColor = isRed
                ? 'text-rose-300'
                : isHuman
                  ? 'text-amber-300'
                  : 'text-cyan-300';
              return (
                <div
                  key={act.id}
                  className={`rounded-xl border px-3 py-2 text-[11px] ${borderColor}`}
                >
                  <div className="flex items-center justify-between gap-1 font-mono">
                    <span className={`flex items-center gap-1 font-semibold ${badgeColor}`}>
                      <Terminal className="h-3 w-3" />
                      {act.tool}
                    </span>
                    <span
                      className={`rounded-full px-1.5 py-0.5 text-[9px] font-bold uppercase ${
                        act.ok
                          ? 'bg-emerald-500/15 text-emerald-300'
                          : 'bg-rose-500/20 text-rose-300'
                      }`}
                    >
                      {act.ok ? 'OK' : 'FAIL'}
                    </span>
                  </div>
                  <p className="mt-1 text-[11px] leading-snug text-slate-300">{act.summary}</p>
                  <div className="mt-1 flex items-center justify-between font-mono text-[10px] text-slate-500">
                    {act.target_node ? (
                      <button
                        type="button"
                        onClick={() => setSelectedNodeId(act.target_node)}
                        className="text-cyan-400/90 hover:underline cursor-pointer"
                      >
                        @{act.target_node}
                      </button>
                    ) : (
                      <span>@global</span>
                    )}
                    {act.mitre_technique_id && (
                      <span className="rounded bg-rose-500/15 px-1.5 py-0.5 text-[9px] text-rose-300">
                        {act.mitre_technique_id}
                      </span>
                    )}
                  </div>
                </div>
              );
            })}

            {/* Thought Cards */}
            {filteredThoughts.slice(0, 14).map((th) => {
              const isRed = th.team === 'red';
              const isOpen = expandedThinking[th.id] ?? true;
              return (
                <div
                  key={th.id}
                  className={`rounded-xl border p-2.5 ${
                    isRed
                      ? 'border-rose-500/25 bg-[#070B14]/82'
                      : 'border-cyan-500/25 bg-[#070B14]/82'
                  }`}
                >
                  <div className="flex items-center justify-between text-[10px]">
                    <span
                      className={`font-mono font-bold uppercase tracking-wider ${
                        isRed ? 'text-rose-400' : 'text-cyan-400'
                      }`}
                    >
                      {th.agent_name}
                    </span>
                    <span className="font-mono text-slate-500">
                      T{th.tick} · {th.tokens} tok · {th.latency_ms}ms
                    </span>
                  </div>
                  <p className="mt-1 text-xs font-medium text-slate-200">{th.summary}</p>
                  {th.thinking && (
                    <div className="mt-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedThinking((prev) => ({ ...prev, [th.id]: !isOpen }))
                        }
                        className="flex items-center gap-1 font-mono text-[10px] text-slate-400 hover:text-slate-200 cursor-pointer"
                      >
                        {isOpen ? (
                          <ChevronDown className="h-3 w-3" />
                        ) : (
                          <ChevronRight className="h-3 w-3" />
                        )}
                        <span>thinking</span>
                      </button>
                      {isOpen && (
                        <p className="mt-1 rounded-lg border border-slate-800 bg-slate-950/75 p-2 font-mono text-[10px] leading-relaxed text-slate-400">
                          {th.thinking}
                        </p>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* Compact MITRE ATT&CK Kill Chain Matrix */}
          <div className="border-t border-slate-700/45 bg-[#070B14]/85 p-3">
            <div className="mb-1.5 flex items-center justify-between font-mono text-[10px] uppercase tracking-wider text-slate-400">
              <span>MITRE ATT&amp;CK Kill Chain</span>
              <span className="text-rose-300">{observedPhases.size}/7</span>
            </div>
            <div className="grid grid-cols-7 gap-1">
              {MITRE_PHASES.map(({ phase, short }) => {
                const active = observedPhases.has(phase);
                return (
                  <div
                    key={phase}
                    title={phase}
                    className={`truncate rounded-md border px-1 py-1 text-center font-mono text-[9px] font-semibold transition ${
                      active
                        ? 'border-rose-500/60 bg-rose-500/20 text-rose-200 shadow-[0_0_8px_rgba(244,63,94,0.28)]'
                        : 'border-slate-800 bg-slate-900/60 text-slate-500'
                    }`}
                  >
                    {short}
                  </div>
                );
              })}
            </div>
          </div>
        </aside>
      )}
    </>
  );
}
