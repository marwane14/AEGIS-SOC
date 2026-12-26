import {
  Activity,
  KeyRound,
  Lock,
  RefreshCw,
  Search,
  ShieldCheck,
  ShieldOff,
  Wrench,
  X,
} from 'lucide-react';
import type { NetworkNode } from '../types/simulation';
import { useSimulationStore } from '../store/useSimulationStore';

const STATUS_BADGE: Record<NetworkNode['status'], string> = {
  healthy: 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300',
  scanned: 'border-amber-500/40 bg-amber-500/15 text-amber-300',
  compromised: 'border-rose-500/50 bg-rose-500/20 text-rose-300',
  contained: 'border-cyan-500/50 bg-cyan-500/20 text-cyan-200',
  offline: 'border-slate-500/50 bg-slate-700/40 text-slate-300',
  encrypted: 'border-fuchsia-500/60 bg-fuchsia-500/20 text-fuchsia-200',
};

export function NodeInspectorDrawer() {
  const { state, selectedNodeId, setSelectedNodeId, executeHumanAction, adapterMode } =
    useSimulationStore();

  if (!state || !selectedNodeId) return null;
  const node = state.nodes[selectedNodeId];
  if (!node) return null;

  const canOverride =
    !state.ended && (adapterMode === 'websocket' || adapterMode === 'standalone');

  return (
    <div className="shrink-0 border-t border-slate-700/50 bg-[#0B1120]/98 p-3">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-sm font-bold text-slate-100">{node.label}</h3>
            <span className="font-mono text-[11px] text-slate-400">{node.ip}</span>
            <span
              className={`rounded border px-1.5 py-0.5 font-mono text-[10px] font-bold uppercase ${
                STATUS_BADGE[node.status]
              }`}
            >
              {node.status}
            </span>
            <span className="rounded border border-slate-700/60 bg-slate-900 px-1.5 py-0.5 font-mono text-[10px] uppercase text-slate-300">
              {node.zone}
            </span>
            <span className="font-mono text-[10px] text-amber-300">
              Impact SLA -{node.sla_weight}% · {node.downtime_cost_per_tick_eur} €/tick
            </span>
          </div>
          <p className="mt-0.5 text-[11px] text-slate-400">
            {node.role} · {node.os} · Privilège attaquant:{' '}
            <span className="font-mono text-slate-200">{node.privilege_level}</span>
          </p>
        </div>

        <button
          type="button"
          onClick={() => setSelectedNodeId(null)}
          aria-label="Fermer l'inspecteur"
          className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-white cursor-pointer"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Override Tactique Buttons */}
      <div className="mt-2.5 flex flex-wrap gap-1.5">
        <button
          type="button"
          disabled={!canOverride}
          onClick={() => executeHumanAction('inspect_node_logs', { node_id: node.id })}
          className="flex items-center gap-1 rounded border border-cyan-500/40 bg-cyan-500/10 px-2 py-1 text-[11px] font-medium text-cyan-200 hover:bg-cyan-500/20 disabled:opacity-35 cursor-pointer"
        >
          <Search className="h-3 w-3" /> Inspecter Logs
        </button>
        <button
          type="button"
          disabled={!canOverride}
          onClick={() =>
            executeHumanAction('deploy_edr_rule', {
              node_id: node.id,
              rule_name: 'human-edr-shield',
            })
          }
          className="flex items-center gap-1 rounded border border-cyan-500/40 bg-cyan-500/10 px-2 py-1 text-[11px] font-medium text-cyan-200 hover:bg-cyan-500/20 disabled:opacity-35 cursor-pointer"
        >
          <ShieldCheck className="h-3 w-3" /> Règle EDR
        </button>
        <button
          type="button"
          disabled={!canOverride}
          onClick={() =>
            executeHumanAction('isolate_host', {
              node_id: node.id,
              reason: 'Manual SOC operator containment override',
            })
          }
          className="flex items-center gap-1 rounded border border-rose-500/50 bg-rose-500/15 px-2 py-1 text-[11px] font-medium text-rose-200 hover:bg-rose-500/25 disabled:opacity-35 cursor-pointer"
        >
          <ShieldOff className="h-3 w-3" /> Isoler
        </button>
        <button
          type="button"
          disabled={!canOverride}
          onClick={() => executeHumanAction('revoke_credentials', { node_id: node.id })}
          className="flex items-center gap-1 rounded border border-amber-500/40 bg-amber-500/10 px-2 py-1 text-[11px] font-medium text-amber-200 hover:bg-amber-500/20 disabled:opacity-35 cursor-pointer"
        >
          <KeyRound className="h-3 w-3" /> Révoquer Tokens
        </button>
        <button
          type="button"
          disabled={!canOverride}
          onClick={() => executeHumanAction('patch_service', { node_id: node.id })}
          className="flex items-center gap-1 rounded border border-emerald-500/40 bg-emerald-500/10 px-2 py-1 text-[11px] font-medium text-emerald-200 hover:bg-emerald-500/20 disabled:opacity-35 cursor-pointer"
        >
          <Wrench className="h-3 w-3" /> Patcher
        </button>
        <button
          type="button"
          disabled={!canOverride}
          onClick={() => executeHumanAction('restore_host', { node_id: node.id })}
          className="flex items-center gap-1 rounded border border-emerald-500/40 bg-emerald-500/10 px-2 py-1 text-[11px] font-medium text-emerald-200 hover:bg-emerald-500/20 disabled:opacity-35 cursor-pointer"
        >
          <RefreshCw className="h-3 w-3" /> Restaurer
        </button>
      </div>

      {/* Details Grid */}
      <div className="mt-2.5 grid grid-cols-3 gap-2 text-[11px]">
        <div className="rounded border border-slate-800 bg-[#070B14] p-2">
          <div className="mb-1 font-mono text-[10px] uppercase text-slate-400">Services</div>
          {node.services.length === 0 ? (
            <span className="text-slate-500">Aucun</span>
          ) : (
            <div className="space-y-0.5 font-mono text-[10px]">
              {node.services.map((svc) => (
                <div key={svc.name} className="flex justify-between text-slate-300">
                  <span>{svc.name}</span>
                  <span className="text-cyan-400">:{svc.port}</span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="rounded border border-slate-800 bg-[#070B14] p-2">
          <div className="mb-1 flex items-center gap-1 font-mono text-[10px] uppercase text-slate-400">
            <Lock className="h-2.5 w-2.5" /> Vulnérabilités
          </div>
          {node.vulnerabilities.length === 0 ? (
            <span className="text-emerald-400/80 text-[10px]">Aucune vulnérabilité connue</span>
          ) : (
            <div className="space-y-0.5 font-mono text-[10px]">
              {node.vulnerabilities.map((v) => (
                <div key={v.id} className="flex items-center justify-between gap-1">
                  <span className="truncate text-slate-300">{v.id}</span>
                  <span className={v.patched ? 'text-emerald-400' : 'text-rose-400'}>
                    {v.patched ? 'PATCHED' : 'OPEN'}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="max-h-24 overflow-y-auto rounded border border-slate-800 bg-[#070B14] p-2">
          <div className="mb-1 flex items-center gap-1 font-mono text-[10px] uppercase text-slate-400">
            <Activity className="h-2.5 w-2.5" /> Logs récents
          </div>
          {node.recent_logs.length === 0 ? (
            <span className="text-slate-500 text-[10px]">Aucun log</span>
          ) : (
            <div className="space-y-1 font-mono text-[9.5px] leading-tight">
              {node.recent_logs
                .slice(-5)
                .reverse()
                .map((log, i) => (
                  <div key={`${log.tick}-${i}`} className="text-slate-300">
                    <span className="text-slate-500">T{log.tick}</span>{' '}
                    <span className={log.hidden ? 'italic text-slate-500' : ''}>
                      {log.hidden ? '[masqué par attaquant]' : log.message}
                    </span>
                  </div>
                ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
