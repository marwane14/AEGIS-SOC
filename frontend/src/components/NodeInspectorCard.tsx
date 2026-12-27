import { useState } from 'react';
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
import { computeInspectorPlacement, type NodePosition } from '../utils/topologyLayout';

const STATUS_BADGE: Record<NetworkNode['status'], string> = {
  healthy: 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300',
  scanned: 'border-amber-500/40 bg-amber-500/15 text-amber-300',
  compromised: 'border-rose-500/50 bg-rose-500/20 text-rose-300',
  contained: 'border-cyan-500/50 bg-cyan-500/20 text-cyan-200',
  offline: 'border-slate-500/50 bg-slate-700/40 text-slate-300',
  encrypted: 'border-rose-500/60 bg-rose-500/25 text-rose-200',
};

interface NodeInspectorCardProps {
  positions: Record<string, NodePosition>;
}

export function NodeInspectorCard({ positions }: NodeInspectorCardProps) {
  const {
    state,
    selectedNodeId,
    setSelectedNodeId,
    executeHumanAction,
    adapterMode,
    compromisedCredNodes,
  } = useSimulationStore();
  const [detailTab, setDetailTab] = useState<'services' | 'logs'>('services');

  if (!state || !selectedNodeId) return null;
  const node = state.nodes[selectedNodeId];
  const pos = positions[selectedNodeId];
  if (!node || !pos) return null;

  const placement = computeInspectorPlacement(pos, node.zone);
  const canOverride =
    !state.ended && (adapterMode === 'websocket' || adapterMode === 'standalone');
  const hasStolenCreds = compromisedCredNodes.includes(node.id);
  const openVulns = node.vulnerabilities.filter((v) => !v.patched);

  return (
    <div
      style={placement.style}
      role="dialog"
      aria-label={`Inspection de ${node.label}`}
      onClick={(e) => e.stopPropagation()}
      className="pointer-events-auto absolute z-20 w-[328px] rounded-2xl border border-slate-700/65 bg-[#0B1120]/94 p-3.5 shadow-[0_18px_48px_rgba(0,0,0,0.65)] backdrop-blur-2xl"
    >
      {/* Header */}
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-1.5">
            <h3 className="truncate text-sm font-bold text-slate-100">{node.label}</h3>
            <span
              className={`rounded-full border px-2 py-0.5 font-mono text-[9.5px] font-bold uppercase ${
                STATUS_BADGE[node.status]
              }`}
            >
              {node.status}
            </span>
          </div>
          <div className="mt-0.5 flex flex-wrap items-center gap-2 font-mono text-[10px] text-slate-400">
            <span>{node.ip}</span>
            <span>·</span>
            <span className="uppercase">{node.zone}</span>
            <span>·</span>
            <span className="text-amber-300">-{node.sla_weight}% SLA</span>
            <span>·</span>
            <span className="text-amber-200">{node.downtime_cost_per_tick_eur}€/t</span>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setSelectedNodeId(null)}
          aria-label="Fermer l'inspecteur"
          className="rounded-lg p-1 text-slate-400 transition hover:bg-slate-800 hover:text-white cursor-pointer"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Active Badges */}
      <div className="mt-2 flex flex-wrap gap-1.5 font-mono text-[9.5px]">
        {hasStolenCreds && (
          <span className="inline-flex items-center gap-1 rounded-full border border-rose-500/50 bg-rose-500/18 px-2 py-0.5 font-semibold text-rose-200">
            <KeyRound className="h-2.5 w-2.5" /> Clé compromise
          </span>
        )}
        {node.edr_rules.length > 0 && (
          <span className="inline-flex items-center gap-1 rounded-full border border-cyan-500/45 bg-cyan-500/15 px-2 py-0.5 font-semibold text-cyan-200">
            <ShieldCheck className="h-2.5 w-2.5" /> EDR ({node.edr_rules.length})
          </span>
        )}
        {openVulns.length > 0 && (
          <span className="inline-flex items-center gap-1 rounded-full border border-amber-500/45 bg-amber-500/15 px-2 py-0.5 font-semibold text-amber-200">
            <Lock className="h-2.5 w-2.5" /> {openVulns.length} CVE
          </span>
        )}
        {node.is_critical_target && (
          <span className="rounded-full border border-rose-500/40 bg-rose-500/10 px-2 py-0.5 font-semibold text-rose-300">
            Cible critique
          </span>
        )}
        <span className="rounded-full border border-slate-700/70 bg-slate-900/70 px-2 py-0.5 text-slate-300">
          priv: {node.privilege_level}
        </span>
      </div>

      {/* Tactical Override 3x2 grid */}
      <div className="mt-3 grid grid-cols-3 gap-1.5">
        <button
          type="button"
          disabled={!canOverride}
          onClick={() => executeHumanAction('inspect_node_logs', { node_id: node.id })}
          className="flex items-center justify-center gap-1 rounded-lg border border-cyan-500/35 bg-cyan-500/10 px-2 py-1.5 text-[10.5px] font-medium text-cyan-200 transition hover:bg-cyan-500/20 disabled:opacity-35 cursor-pointer"
        >
          <Search className="h-3 w-3" /> Logs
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
          className="flex items-center justify-center gap-1 rounded-lg border border-cyan-500/35 bg-cyan-500/10 px-2 py-1.5 text-[10.5px] font-medium text-cyan-200 transition hover:bg-cyan-500/20 disabled:opacity-35 cursor-pointer"
        >
          <ShieldCheck className="h-3 w-3" /> EDR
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
          className="flex items-center justify-center gap-1 rounded-lg border border-rose-500/45 bg-rose-500/14 px-2 py-1.5 text-[10.5px] font-medium text-rose-200 transition hover:bg-rose-500/24 disabled:opacity-35 cursor-pointer"
        >
          <ShieldOff className="h-3 w-3" /> Isoler
        </button>
        <button
          type="button"
          disabled={!canOverride}
          onClick={() => executeHumanAction('revoke_credentials', { node_id: node.id })}
          className="flex items-center justify-center gap-1 rounded-lg border border-amber-500/35 bg-amber-500/10 px-2 py-1.5 text-[10.5px] font-medium text-amber-200 transition hover:bg-amber-500/20 disabled:opacity-35 cursor-pointer"
        >
          <KeyRound className="h-3 w-3" /> Révoquer
        </button>
        <button
          type="button"
          disabled={!canOverride}
          onClick={() => executeHumanAction('patch_service', { node_id: node.id })}
          className="flex items-center justify-center gap-1 rounded-lg border border-emerald-500/35 bg-emerald-500/10 px-2 py-1.5 text-[10.5px] font-medium text-emerald-200 transition hover:bg-emerald-500/20 disabled:opacity-35 cursor-pointer"
        >
          <Wrench className="h-3 w-3" /> Patcher
        </button>
        <button
          type="button"
          disabled={!canOverride}
          onClick={() => executeHumanAction('restore_host', { node_id: node.id })}
          className="flex items-center justify-center gap-1 rounded-lg border border-emerald-500/35 bg-emerald-500/10 px-2 py-1.5 text-[10.5px] font-medium text-emerald-200 transition hover:bg-emerald-500/20 disabled:opacity-35 cursor-pointer"
        >
          <RefreshCw className="h-3 w-3" /> Restaurer
        </button>
      </div>

      {/* Compact 2-tab details */}
      <div className="mt-3 border-t border-slate-700/50 pt-2.5">
        <div className="mb-2 flex items-center gap-1 rounded-lg border border-slate-800 bg-[#070B14]/80 p-0.5 font-mono text-[10px]">
          <button
            type="button"
            onClick={() => setDetailTab('services')}
            className={`flex-1 rounded-md py-1 transition cursor-pointer ${
              detailTab === 'services'
                ? 'bg-slate-800 font-semibold text-slate-100'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            Services &amp; CVE
          </button>
          <button
            type="button"
            onClick={() => setDetailTab('logs')}
            className={`flex flex-1 items-center justify-center gap-1 rounded-md py-1 transition cursor-pointer ${
              detailTab === 'logs'
                ? 'bg-slate-800 font-semibold text-slate-100'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Activity className="h-2.5 w-2.5" /> Logs ({node.recent_logs.length})
          </button>
        </div>

        <div className="max-h-28 space-y-1.5 overflow-y-auto rounded-lg border border-slate-800/80 bg-[#070B14]/75 p-2 font-mono text-[10px]">
          {detailTab === 'services' ? (
            <>
              {node.services.map((svc) => (
                <div key={svc.name} className="flex items-center justify-between text-slate-300">
                  <span>{svc.name}</span>
                  <span className="text-cyan-400">
                    {svc.protocol}:{svc.port}
                  </span>
                </div>
              ))}
              {node.vulnerabilities.length > 0 && (
                <div className="mt-1.5 border-t border-slate-800 pt-1.5 space-y-1">
                  {node.vulnerabilities.map((v) => (
                    <div key={v.id} className="flex items-center justify-between gap-2">
                      <span className="truncate text-slate-300">{v.id}</span>
                      <span
                        className={`shrink-0 font-bold ${
                          v.patched ? 'text-emerald-400' : 'text-rose-400'
                        }`}
                      >
                        {v.patched ? 'PATCHED' : 'OPEN'}
                      </span>
                    </div>
                  ))}
                </div>
              )}
              {node.services.length === 0 && node.vulnerabilities.length === 0 && (
                <div className="text-slate-500">Aucun service ni vulnérabilité.</div>
              )}
            </>
          ) : node.recent_logs.length === 0 ? (
            <div className="text-slate-500">Aucun journal récent.</div>
          ) : (
            node.recent_logs
              .slice(-6)
              .reverse()
              .map((log, i) => (
                <div key={`${log.tick}-${i}`} className="leading-snug text-slate-300">
                  <span className="text-slate-500">T{log.tick}</span>{' '}
                  <span className={log.hidden ? 'italic text-slate-500' : ''}>
                    {log.hidden ? '[masqué par attaquant]' : log.message}
                  </span>
                </div>
              ))
          )}
        </div>
      </div>
    </div>
  );
}
