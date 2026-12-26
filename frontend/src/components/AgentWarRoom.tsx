import { useState } from 'react';
import { Bot, Brain, ChevronDown, ChevronRight, Terminal } from 'lucide-react';
import type { MitrePhase, WarRoomTab } from '../types/simulation';
import { useSimulationStore } from '../store/useSimulationStore';

const MITRE_PHASES: { phase: MitrePhase; short: string }[] = [
  { phase: 'Reconnaissance', short: 'Recon' },
  { phase: 'Initial Access', short: 'Init' },
  { phase: 'Credential Access', short: 'Creds' },
  { phase: 'Lateral Movement', short: 'Lateral' },
  { phase: 'Defense Evasion', short: 'Evasion' },
  { phase: 'Exfiltration', short: 'Exfil' },
  { phase: 'Impact', short: 'Impact' },
];

export function AgentWarRoom() {
  const { thoughts, actions, warRoomTab, setWarRoomTab, state, setSelectedNodeId } =
    useSimulationStore();
  const [expandedThinking, setExpandedThinking] = useState<Record<string, boolean>>({});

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

  return (
    <aside className="flex h-full min-h-0 w-[24%] min-w-[260px] flex-col border-r border-slate-700/40 bg-[#0B1120]/85">
      {/* Header */}
      <div className="flex items-center justify-between border-b border-slate-700/40 px-3 py-2.5">
        <div className="flex items-center gap-2">
          <Bot className="h-4 w-4 text-cyan-400" />
          <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-200">
            Agent War-Room
          </h2>
        </div>
        <div className="flex rounded-md border border-slate-700/60 bg-[#070B14] p-0.5 text-[10px]">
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
                className={`rounded px-2 py-0.5 font-medium transition cursor-pointer ${
                  active ? activeClass : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Reasoning & Tool Calls Stream */}
      <div className="flex-1 space-y-2.5 overflow-y-auto p-2.5">
        {filteredThoughts.length === 0 && filteredActions.length === 0 && (
          <div className="flex h-36 flex-col items-center justify-center rounded-lg border border-dashed border-slate-700/60 bg-[#070B14]/60 p-4 text-center text-xs text-slate-500">
            <Brain className="mb-2 h-5 w-5 text-slate-600" />
            <p>Lancez une simulation pour observer les délibérations Red / Blue.</p>
          </div>
        )}

        {/* Recent Tool Calls Strip */}
        {filteredActions.slice(0, 6).map((act) => {
          const isRed = act.team === 'red';
          const isHuman = act.team === 'human';
          const borderColor = isRed
            ? 'border-rose-500/30 bg-rose-500/5'
            : isHuman
              ? 'border-amber-500/35 bg-amber-500/5'
              : 'border-cyan-500/30 bg-cyan-500/5';
          const badgeColor = isRed
            ? 'text-rose-300'
            : isHuman
              ? 'text-amber-300'
              : 'text-cyan-300';
          return (
            <div
              key={act.id}
              className={`rounded-md border px-2.5 py-2 text-[11px] ${borderColor}`}
            >
              <div className="flex items-center justify-between gap-1 font-mono">
                <span className={`flex items-center gap-1 font-semibold ${badgeColor}`}>
                  <Terminal className="h-3 w-3" />
                  {act.tool}
                </span>
                <span
                  className={`rounded px-1.5 py-0.2 text-[9px] font-bold uppercase ${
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
                  <span className="rounded bg-rose-500/15 px-1 text-[9px] text-rose-300">
                    {act.mitre_technique_id}
                  </span>
                )}
              </div>
            </div>
          );
        })}

        {/* Thought Cards */}
        {filteredThoughts.slice(0, 12).map((th) => {
          const isRed = th.team === 'red';
          const isOpen = expandedThinking[th.id] ?? true;
          return (
            <div
              key={th.id}
              className={`rounded-lg border p-2.5 ${
                isRed
                  ? 'border-rose-500/25 bg-[#070B14]/85'
                  : 'border-cyan-500/25 bg-[#070B14]/85'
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
                    <p className="mt-1 rounded border border-slate-800 bg-slate-950/70 p-2 font-mono text-[10px] leading-relaxed text-slate-400">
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
      <div className="border-t border-slate-700/40 bg-[#070B14]/90 p-2.5">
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
                className={`truncate rounded border px-1 py-1 text-center font-mono text-[9px] font-semibold transition ${
                  active
                    ? 'border-rose-500/60 bg-rose-500/20 text-rose-200 shadow-[0_0_8px_rgba(244,63,94,0.3)]'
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
  );
}
