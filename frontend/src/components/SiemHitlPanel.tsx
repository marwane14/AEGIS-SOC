import { CheckCircle2, ScrollText, ShieldAlert, XCircle } from 'lucide-react';
import type { Severity, SiemFilter } from '../types/simulation';
import { useSimulationStore } from '../store/useSimulationStore';

const SEVERITY_CLASS: Record<Severity, string> = {
  info: 'border-slate-700/60 bg-slate-800/50 text-slate-300',
  low: 'border-cyan-500/30 bg-cyan-500/10 text-cyan-300',
  medium: 'border-amber-500/40 bg-amber-500/10 text-amber-300',
  high: 'border-orange-500/50 bg-orange-500/15 text-orange-300',
  critical: 'border-rose-500/60 bg-rose-500/20 text-rose-300',
};

export function SiemHitlPanel() {
  const {
    state,
    actions,
    siemFilter,
    setSiemFilter,
    resolveApproval,
    setSelectedNodeId,
  } = useSimulationStore();

  const pendingApprovals = (state?.pending_approvals ?? []).filter(
    (req) => req.status === 'pending',
  );
  const currentTick = state?.tick ?? 0;

  const siemLogs = [...(state?.siem_logs ?? [])].reverse().filter((evt) => {
    if (siemFilter === 'red') return evt.team === 'red';
    if (siemFilter === 'blue') return evt.team === 'blue' || evt.team === 'human';
    return true;
  });

  const filters: { id: SiemFilter; label: string }[] = [
    { id: 'all', label: 'Tout' },
    { id: 'red', label: 'Red' },
    { id: 'blue', label: 'Blue' },
    { id: 'tools', label: 'Tools' },
  ];

  return (
    <aside className="flex h-full min-h-0 w-[24%] min-w-[260px] flex-col border-l border-slate-700/40 bg-[#0B1120]/85">
      {/* Sticky HITL Approvals Queue */}
      {pendingApprovals.length > 0 && (
        <div className="shrink-0 space-y-2 border-b border-amber-500/30 bg-amber-500/5 p-2.5">
          <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-amber-300">
            <ShieldAlert className="h-3.5 w-3.5" />
            <span>Approbations HITL ({pendingApprovals.length})</span>
          </div>
          {pendingApprovals.map((req) => {
            const ticksLeft = Math.max(0, req.expires_at_tick - currentTick);
            return (
              <div
                key={req.id}
                className="rounded-md border border-amber-500/45 bg-[#070B14] p-2.5 text-[11px]"
              >
                <div className="flex items-center justify-between font-mono">
                  <span className="font-semibold text-amber-200">{req.tool}</span>
                  <span className="text-[10px] text-amber-400">Expire T-{ticksLeft}</span>
                </div>
                <p className="mt-1 text-slate-300">
                  Cible : <strong className="font-mono text-white">{req.target_node}</strong> ·
                  SLA -{req.estimated_sla_impact}% · {req.estimated_cost_per_tick_eur} €/tick
                </p>
                <p className="mt-0.5 text-[10px] text-slate-400">{req.reason}</p>
                <div className="mt-2 flex gap-1.5">
                  <button
                    type="button"
                    onClick={() => resolveApproval(req.id, true)}
                    className="flex flex-1 items-center justify-center gap-1 rounded border border-emerald-500/50 bg-emerald-500/15 py-1 text-[11px] font-semibold text-emerald-200 hover:bg-emerald-500/25 cursor-pointer"
                  >
                    <CheckCircle2 className="h-3 w-3" /> Approuver
                  </button>
                  <button
                    type="button"
                    onClick={() => resolveApproval(req.id, false)}
                    className="flex flex-1 items-center justify-center gap-1 rounded border border-rose-500/50 bg-rose-500/15 py-1 text-[11px] font-semibold text-rose-200 hover:bg-rose-500/25 cursor-pointer"
                  >
                    <XCircle className="h-3 w-3" /> Refuser
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Header + Quick Filters */}
      <div className="flex items-center justify-between border-b border-slate-700/40 px-3 py-2.5">
        <div className="flex items-center gap-2">
          <ScrollText className="h-4 w-4 text-cyan-400" />
          <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-200">
            Flux SIEM / EDR
          </h2>
        </div>
        <div className="flex rounded-md border border-slate-700/60 bg-[#070B14] p-0.5 text-[10px]">
          {filters.map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setSiemFilter(f.id)}
              className={`rounded px-1.5 py-0.5 font-medium transition cursor-pointer ${
                siemFilter === f.id
                  ? 'bg-cyan-500/20 text-cyan-200'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      {/* Feed Body */}
      <div className="flex-1 space-y-1.5 overflow-y-auto p-2.5 font-mono">
        {siemFilter === 'tools' ? (
          actions.length === 0 ? (
            <p className="p-4 text-center text-[11px] text-slate-500">Aucun appel d&apos;outil.</p>
          ) : (
            actions.map((act) => (
              <div
                key={act.id}
                className="rounded border border-slate-800 bg-[#070B14] p-2 text-[10.5px]"
              >
                <div className="flex items-center justify-between">
                  <span
                    className={
                      act.team === 'red'
                        ? 'font-semibold text-rose-300'
                        : act.team === 'human'
                          ? 'font-semibold text-amber-300'
                          : 'font-semibold text-cyan-300'
                    }
                  >
                    {act.team.toUpperCase()} · {act.tool}
                  </span>
                  <span className={act.ok ? 'text-emerald-400' : 'text-rose-400'}>
                    {act.ok ? 'OK' : 'ERR'}
                  </span>
                </div>
                <p className="mt-1 font-sans text-[11px] text-slate-300">{act.summary}</p>
              </div>
            ))
          )
        ) : siemLogs.length === 0 ? (
          <p className="p-4 text-center font-sans text-xs text-slate-500">
            Aucun événement SIEM pour ce filtre.
          </p>
        ) : (
          siemLogs.map((evt) => (
            <div
              key={evt.id}
              className="rounded border border-slate-800/90 bg-[#070B14]/85 p-2 text-[10.5px]"
            >
              <div className="flex items-center justify-between gap-1">
                <span
                  className={`rounded border px-1 py-0.2 text-[9px] font-bold uppercase ${
                    SEVERITY_CLASS[evt.severity]
                  }`}
                >
                  {evt.severity}
                </span>
                <span className="text-[9.5px] text-slate-500">T+{evt.timestamp_s.toFixed(1)}s</span>
              </div>
              <p className="mt-1 font-sans text-[11px] leading-snug text-slate-200">
                {evt.message}
              </p>
              <div className="mt-1 flex items-center justify-between text-[9.5px] text-slate-500">
                <span className="truncate">{evt.source}</span>
                {evt.node_id && (
                  <button
                    type="button"
                    onClick={() => setSelectedNodeId(evt.node_id)}
                    className="text-cyan-400/90 hover:underline cursor-pointer"
                  >
                    @{evt.node_id}
                  </button>
                )}
              </div>
            </div>
          ))
        )}
      </div>
    </aside>
  );
}
