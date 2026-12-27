import { Download, RotateCcw, Shield, Trophy, X } from 'lucide-react';
import { isHeuristicMode } from '../types/effects';
import { downloadTextFile, useSimulationStore } from '../store/useSimulationStore';

export function PostMortemModal() {
  const {
    state,
    adapterMode,
    replayMeta,
    showPostMortem,
    setShowPostMortem,
    startSimulation,
  } = useSimulationStore();
  const report = state?.postmortem;

  if (!showPostMortem || !report) return null;

  const heuristic = isHeuristicMode(adapterMode, state, replayMeta);

  const winnerColor =
    report.winner === 'blue'
      ? 'border-cyan-500/50 bg-cyan-500/10 text-cyan-200'
      : report.winner === 'red'
        ? 'border-rose-500/50 bg-rose-500/15 text-rose-200'
        : 'border-amber-500/50 bg-amber-500/15 text-amber-200';

  const uniqueMitre = Array.from(
    new Map(report.mitre_techniques.map((obs) => [obs.technique_id, obs])).values(),
  );

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/72 p-4 backdrop-blur-md">
      <div className="flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-slate-700/65 bg-[#0B1120]/95 shadow-[0_24px_72px_rgba(0,0,0,0.75)] backdrop-blur-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-700/50 px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <Trophy className="h-5 w-5 text-amber-400" />
            <div>
              <h2 className="text-sm font-bold uppercase tracking-wider text-slate-100">
                Débriefing Post-Mortem
              </h2>
              <p className="text-xs text-slate-400">{report.scenario_name}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setShowPostMortem(false)}
            aria-label="Fermer le débriefing"
            className="rounded-lg p-1 text-slate-400 transition hover:bg-slate-800 hover:text-white cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Content */}
        <div className="flex-1 space-y-4 overflow-y-auto p-5">
          <div className={`flex items-center justify-between rounded-xl border p-4 ${winnerColor}`}>
            <div>
              <div className="font-mono text-xs uppercase tracking-wider opacity-80">Vainqueur</div>
              <div className="mt-0.5 text-xl font-bold uppercase">{report.winner} TEAM</div>
              <p className="mt-1 text-xs opacity-90">{report.reason}</p>
            </div>
            <div className="text-right font-mono">
              <div className="text-[10px] uppercase opacity-75">Score Global SOC</div>
              <div className="text-3xl font-bold">{report.overall_score}/100</div>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5 font-mono sm:grid-cols-4">
            <div className="rounded-xl border border-slate-800 bg-[#070B14]/85 p-3">
              <div className="text-[10px] uppercase text-slate-400">SLA final</div>
              <div className="mt-1 text-base font-bold text-emerald-400">
                {report.final_metrics.sla_percent.toFixed(1)}%
              </div>
            </div>
            <div className="rounded-xl border border-slate-800 bg-[#070B14]/85 p-3">
              <div className="text-[10px] uppercase text-slate-400">Pertes €</div>
              <div className="mt-1 text-base font-bold text-amber-300">
                {Math.round(report.final_metrics.financial_loss_eur).toLocaleString('fr-FR')} €
              </div>
            </div>
            <div className="rounded-xl border border-slate-800 bg-[#070B14]/85 p-3">
              <div className="text-[10px] uppercase text-slate-400">MTTD / MTTR</div>
              <div className="mt-1 text-sm font-bold text-slate-200">
                {report.final_metrics.mttd_seconds ?? '—'}s /{' '}
                {report.final_metrics.mttr_seconds ?? '—'}s
              </div>
            </div>
            <div className="rounded-xl border border-slate-800 bg-[#070B14]/85 p-3">
              <div className="text-[10px] uppercase text-slate-400">Impact Nœuds</div>
              <div className="mt-1 whitespace-nowrap text-[11px] text-slate-300">
                <span className="text-rose-400">{report.nodes_compromised_total} comp.</span> ·{' '}
                <span className="text-rose-300">{report.nodes_encrypted_total} chif.</span> ·{' '}
                <span className="text-cyan-300">{report.nodes_contained_total} isol.</span>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-800/90 bg-[#070B14]/70 px-3.5 py-2 font-mono text-[10.5px] text-slate-400">
            <span>
              Moteur :{' '}
              <strong className="text-slate-200">
                {heuristic
                  ? 'Heuristique (local)'
                  : `${replayMeta?.provider ?? state?.mode}/${replayMeta?.model ?? 'llm'}`}
              </strong>
            </span>
            {!heuristic && (
              <span>
                Appels {report.final_metrics.llm_calls_used}/{report.final_metrics.llm_calls_max} ·{' '}
                {report.final_metrics.total_tokens.toLocaleString('fr-FR')} tok
                {report.final_metrics.avg_tokens_per_sec > 0
                  ? ` · ${report.final_metrics.avg_tokens_per_sec.toFixed(1)} t/s`
                  : ''}
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="rounded-xl border border-slate-800 bg-[#070B14]/85 p-3">
              <h3 className="mb-2 flex items-center gap-1.5 font-mono text-[11px] font-semibold uppercase text-rose-300">
                <Shield className="h-3.5 w-3.5" /> Techniques MITRE ATT&amp;CK
              </h3>
              {uniqueMitre.length === 0 ? (
                <p className="text-xs text-slate-500">Aucune technique observée.</p>
              ) : (
                <div className="space-y-1.5">
                  {uniqueMitre.map((obs) => (
                    <div
                      key={obs.technique_id}
                      className="flex items-center justify-between gap-2 rounded-lg bg-slate-900/70 px-2.5 py-1.5 font-mono text-[10px]"
                    >
                      <span className="shrink-0 font-semibold text-rose-300">{obs.technique_id}</span>
                      <span className="min-w-0 flex-1 truncate text-slate-200">{obs.technique_name}</span>
                      <span className="shrink-0 whitespace-nowrap text-slate-500">{obs.phase}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="max-h-64 overflow-y-auto rounded-xl border border-slate-800 bg-[#070B14]/85 p-3">
              <h3 className="mb-2 font-mono text-[11px] font-semibold uppercase text-cyan-300">
                Frise des décisions clés
              </h3>
              <div className="space-y-2 text-xs">
                {report.key_decisions.slice(-10).map((dec, idx) => (
                  <div key={`${dec.tick}-${idx}`} className="border-l-2 border-slate-700 pl-2.5">
                    <div className="flex items-center gap-1.5 font-mono text-[10px]">
                      <span className="text-slate-500">T+{dec.timestamp_s.toFixed(1)}s</span>
                      <span className="uppercase text-cyan-300">{dec.actor}</span>
                    </div>
                    <div className="font-medium text-slate-200">{dec.summary}</div>
                    <div className="text-[10px] text-slate-400">{dec.impact}</div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>

        {/* Footer Actions */}
        <div className="flex items-center justify-between border-t border-slate-700/50 bg-[#070B14]/90 px-5 py-3">
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() =>
                downloadTextFile(
                  `aegis-postmortem-${report.scenario_id}.md`,
                  report.markdown_summary,
                  'text/markdown',
                )
              }
              className="flex items-center gap-1.5 rounded-full border border-slate-700/70 bg-slate-900 px-3.5 py-1.5 text-xs font-medium text-slate-200 transition hover:border-cyan-500/50 cursor-pointer"
            >
              <Download className="h-3.5 w-3.5" /> Export Markdown
            </button>
            <button
              type="button"
              onClick={() =>
                downloadTextFile(
                  `aegis-postmortem-${report.scenario_id}.json`,
                  JSON.stringify(report, null, 2),
                  'application/json',
                )
              }
              className="flex items-center gap-1.5 rounded-full border border-slate-700/70 bg-slate-900 px-3.5 py-1.5 text-xs font-medium text-slate-200 transition hover:border-cyan-500/50 cursor-pointer"
            >
              <Download className="h-3.5 w-3.5" /> Export JSON
            </button>
          </div>
          <button
            type="button"
            onClick={() => startSimulation(report.scenario_id)}
            className="flex items-center gap-1.5 rounded-full border border-cyan-500/50 bg-cyan-500/18 px-4 py-1.5 text-xs font-semibold text-cyan-100 transition hover:bg-cyan-500/28 cursor-pointer"
          >
            <RotateCcw className="h-3.5 w-3.5" /> Relancer
          </button>
        </div>
      </div>
    </div>
  );
}
