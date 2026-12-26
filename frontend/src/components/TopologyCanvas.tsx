import { Database, Lock, Monitor, Play, Server, Shield } from 'lucide-react';
import type { NetworkNode, NodeStatus, Zone } from '../types/simulation';
import { useSimulationStore } from '../store/useSimulationStore';
import { NodeInspectorDrawer } from './NodeInspectorDrawer';
import { ReplayTimelineBar } from './ReplayTimelineBar';

const STATUS_VISUALS: Record<
  NodeStatus,
  { stroke: string; fill: string; pillBg: string; pillText: string; label: string }
> = {
  healthy: {
    stroke: '#10B981',
    fill: '#0B1622',
    pillBg: 'rgba(16,185,129,0.18)',
    pillText: '#6EE7B7',
    label: 'HEALTHY',
  },
  scanned: {
    stroke: '#F59E0B',
    fill: '#171520',
    pillBg: 'rgba(245,158,11,0.2)',
    pillText: '#FCD34D',
    label: 'SCANNED',
  },
  compromised: {
    stroke: '#F43F5E',
    fill: '#230F1A',
    pillBg: 'rgba(244,63,94,0.25)',
    pillText: '#FDA4AF',
    label: 'COMPROMISED',
  },
  contained: {
    stroke: '#06B6D4',
    fill: '#0A1A26',
    pillBg: 'rgba(6,182,212,0.22)',
    pillText: '#67E8F9',
    label: 'CONTAINED',
  },
  offline: {
    stroke: '#64748B',
    fill: '#111827',
    pillBg: 'rgba(100,116,139,0.25)',
    pillText: '#CBD5E1',
    label: 'OFFLINE',
  },
  encrypted: {
    stroke: '#E879F9',
    fill: '#220E29',
    pillBg: 'rgba(232,121,249,0.24)',
    pillText: '#F5D0FE',
    label: 'ENCRYPTED',
  },
};

const ZONE_BOXES: Record<Zone, { x: number; width: number; centerX: number; label: string; fill: string; stroke: string; text: string }> = {
  dmz: {
    x: 20,
    width: 300,
    centerX: 170,
    label: 'ZONE DMZ',
    fill: 'rgba(6,182,212,0.035)',
    stroke: 'rgba(6,182,212,0.22)',
    text: '#67E8F9',
  },
  internal: {
    x: 344,
    width: 312,
    centerX: 500,
    label: 'ZONE INTERNAL',
    fill: 'rgba(245,158,11,0.03)',
    stroke: 'rgba(245,158,11,0.22)',
    text: '#FCD34D',
  },
  restricted: {
    x: 680,
    width: 340,
    centerX: 850,
    label: 'ZONE RESTRICTED',
    fill: 'rgba(244,63,94,0.035)',
    stroke: 'rgba(244,63,94,0.24)',
    text: '#FDA4AF',
  },
};

function computeZoneLayout(nodes: NetworkNode[]): Record<string, { x: number; y: number }> {
  const byZone: Record<Zone, NetworkNode[]> = {
    dmz: [],
    internal: [],
    restricted: [],
  };
  for (const n of nodes) {
    byZone[n.zone].push(n);
  }
  const positions: Record<string, { x: number; y: number }> = {};
  const topY = 128;
  const bottomY = 382;

  for (const zone of ['dmz', 'internal', 'restricted'] as Zone[]) {
    const list = byZone[zone];
    const centerX = ZONE_BOXES[zone].centerX;
    if (list.length === 1) {
      positions[list[0].id] = { x: centerX, y: (topY + bottomY) / 2 };
    } else {
      const span = bottomY - topY;
      list.forEach((node, idx) => {
        const y = topY + (span * idx) / (list.length - 1);
        // Gentle horizontal stagger when a zone has 3+ nodes to reduce edge overlap
        const staggerX = list.length >= 3 ? (idx % 2 === 0 ? -18 : 18) : 0;
        positions[node.id] = { x: centerX + staggerX, y };
      });
    }
  }
  return positions;
}

function NodeIcon({ role }: { role: string }) {
  const lower = role.toLowerCase();
  const cls = 'h-4 w-4';
  if (lower.includes('firewall')) return <Shield className={cls} />;
  if (lower.includes('database') || lower.includes('vault') || lower.includes('backup'))
    return <Database className={cls} />;
  if (lower.includes('workstation')) return <Monitor className={cls} />;
  if (lower.includes('domain') || lower.includes('identity')) return <Lock className={cls} />;
  return <Server className={cls} />;
}

export function TopologyCanvas() {
  const {
    backendAvailable,
    availableReplays,
    state,
    selectedNodeId,
    setSelectedNodeId,
    startSimulation,
    loadReplayById,
    selectedScenarioId,
  } = useSimulationStore();

  const nodes = state ? Object.values(state.nodes) : [];
  const nodeMap: Record<string, NetworkNode> = state?.nodes ?? {};
  const positions = computeZoneLayout(nodes);

  return (
    <main className="relative flex h-full min-h-0 flex-1 flex-col bg-[#070B14] bg-tactical-grid">
      {/* Subtle Top Meta Strip */}
      <div className="flex shrink-0 items-center justify-between border-b border-slate-800/70 bg-[#0B1120]/50 px-3 py-1.5 text-[11px]">
        <div className="flex items-center gap-2 font-mono">
          <span className="text-slate-400">TOPOLOGIE</span>
          <span className="font-semibold text-slate-200">
            {state ? `${state.scenario_name} (${state.sector})` : 'En attente de lancement'}
          </span>
        </div>
        {state && (
          <div className="flex items-center gap-3 font-mono text-[10px] text-slate-400">
            <span>
              Tick <strong className="text-slate-200">{state.tick}</strong>/{state.max_ticks}
            </span>
            <span>
              Seed <strong className="text-slate-200">{state.seed}</strong>
            </span>
          </div>
        )}
      </div>

      {/* SVG Map Area */}
      <div className="relative flex min-h-0 flex-1 items-center justify-center overflow-hidden p-3">
        {!state ? (
          <div className="max-w-lg rounded-xl border border-slate-700/50 bg-[#0B1120]/90 p-6 text-center shadow-2xl">
            <div className="mx-auto mb-3 inline-flex items-center gap-1.5 rounded-full border border-cyan-500/35 bg-cyan-500/10 px-2.5 py-0.5 font-mono text-[10px] font-semibold tracking-wider text-cyan-300">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
              {backendAvailable ? 'LIVE SOC COMMAND' : 'STATIC WEB DEMO · 0 BACKEND'}
            </div>
            <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-lg border border-cyan-500/40 bg-cyan-500/10 text-cyan-400">
              <Shield className="h-6 w-6" />
            </div>
            <h1 className="text-base font-bold tracking-wide text-slate-100">
              AEGIS-SOC Command Center
            </h1>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-400">
              Simulation cyber Red Team vs Blue Team temps réel. Sélectionnez un scénario de crise
              ci-dessus puis lancez la partie pour visualiser la propagation réseau et les
              arbitrages Sécurité vs Business.
            </p>
            <button
              type="button"
              onClick={() => startSimulation(selectedScenarioId)}
              className="mt-4 inline-flex items-center gap-1.5 rounded-md border border-cyan-500/50 bg-cyan-500/15 px-4 py-2 text-xs font-semibold text-cyan-200 transition hover:bg-cyan-500/25 cursor-pointer"
            >
              <Play className="h-3.5 w-3.5" />
              Lancer la simulation
            </button>

            {availableReplays.length > 0 && (
              <div className="mt-5 border-t border-slate-700/50 pt-4 text-left">
                <div className="mb-2 text-center font-mono text-[10px] uppercase tracking-wider text-slate-400">
                  Ou rejouer une vraie partie LLM (Ollama <code className="text-cyan-300">gemma4:12b</code>)
                </div>
                <div className="space-y-2">
                  {availableReplays.map((r) => (
                    <button
                      key={r.id}
                      type="button"
                      onClick={() => void loadReplayById(r.id, { autoPlay: true })}
                      className="flex w-full items-center justify-between gap-3 rounded-lg border border-slate-700/60 bg-[#070B14]/90 px-3 py-2 text-left transition hover:border-cyan-500/50 hover:bg-cyan-500/10 cursor-pointer"
                    >
                      <div className="min-w-0">
                        <div className="truncate text-xs font-semibold text-slate-100">
                          {r.scenario_name || r.id}
                        </div>
                        <div className="mt-0.5 font-mono text-[10px] text-slate-400">
                          {r.provider}/{r.model} · {r.event_count} événements
                        </div>
                      </div>
                      <span
                        className={`shrink-0 rounded border px-1.5 py-0.5 font-mono text-[9.5px] font-bold uppercase ${
                          r.winner === 'blue'
                            ? 'border-cyan-500/40 bg-cyan-500/15 text-cyan-200'
                            : r.winner === 'red'
                              ? 'border-rose-500/40 bg-rose-500/15 text-rose-200'
                              : 'border-amber-500/40 bg-amber-500/15 text-amber-200'
                        }`}
                      >
                        {r.winner ? `${r.winner} WIN` : 'REPLAY'}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        ) : (
          <svg
            viewBox="0 0 1040 470"
            className="h-full w-full max-w-[1120px] select-none"
            role="img"
            aria-label="Carte topologique du réseau simulé"
          >
            {/* Zone backdrops */}
            {(['dmz', 'internal', 'restricted'] as Zone[]).map((zone) => {
              const box = ZONE_BOXES[zone];
              return (
                <g key={zone}>
                  <rect
                    x={box.x}
                    y="24"
                    width={box.width}
                    height="422"
                    rx="14"
                    fill={box.fill}
                    stroke={box.stroke}
                    strokeDasharray="6 6"
                  />
                  <text
                    x={box.x + 18}
                    y="48"
                    fill={box.text}
                    fontSize="11"
                    fontFamily="JetBrains Mono"
                    fontWeight="700"
                    opacity="0.82"
                  >
                    {box.label}
                  </text>
                </g>
              );
            })}

            {/* Links */}
            {state.links.map((link, idx) => {
              const src = nodeMap[link.source];
              const dst = nodeMap[link.target];
              const p1 = positions[link.source];
              const p2 = positions[link.target];
              if (!src || !dst || !p1 || !p2) return null;
              const isBlocked = link.state === 'blocked';
              const isMonitored = link.state === 'monitored';
              const isHot =
                src.status === 'compromised' ||
                dst.status === 'compromised' ||
                src.status === 'encrypted' ||
                dst.status === 'encrypted';
              const stroke = isBlocked
                ? 'rgba(244,63,94,0.35)'
                : isHot
                  ? 'rgba(244,63,94,0.78)'
                  : isMonitored
                    ? 'rgba(6,182,212,0.68)'
                    : 'rgba(148,163,184,0.32)';
              // Place label slightly offset from midpoint when multiple cross-zone edges exist
              const t = idx % 2 === 0 ? 0.44 : 0.56;
              const lx = p1.x + (p2.x - p1.x) * t;
              const ly = p1.y + (p2.y - p1.y) * t;

              return (
                <g key={link.id}>
                  <line
                    x1={p1.x}
                    y1={p1.y}
                    x2={p2.x}
                    y2={p2.y}
                    stroke={stroke}
                    strokeWidth={isHot && !isBlocked ? 2.4 : 1.6}
                    strokeDasharray={isBlocked ? '4 6' : undefined}
                    className={!isBlocked ? 'animate-link-flow' : undefined}
                  />
                  <rect
                    x={lx - 26}
                    y={ly - 8}
                    width="52"
                    height="15"
                    rx="4"
                    fill="#070B14"
                    stroke="rgba(148,163,184,0.22)"
                  />
                  <text
                    x={lx}
                    y={ly + 3}
                    textAnchor="middle"
                    fill={isBlocked ? '#F43F5E' : '#94A3B8'}
                    fontSize="8.5"
                    fontFamily="JetBrains Mono"
                  >
                    {isBlocked ? 'BLOCKED' : `${link.port}/${link.protocol.slice(0, 4)}`}
                  </text>
                </g>
              );
            })}

            {/* Nodes */}
            {nodes.map((node) => {
              const vis = STATUS_VISUALS[node.status];
              const pos = positions[node.id] ?? { x: node.x, y: node.y };
              const isSelected = selectedNodeId === node.id;
              const isCriticalAlert =
                node.status === 'compromised' || node.status === 'encrypted';

              return (
                <g
                  key={node.id}
                  transform={`translate(${pos.x}, ${pos.y})`}
                  onClick={() => setSelectedNodeId(node.id)}
                  className="cursor-pointer"
                  role="button"
                  tabIndex={0}
                  aria-label={`${node.label} (${node.status})`}
                >
                  {isCriticalAlert && (
                    <rect
                      x="-100"
                      y="-40"
                      width="200"
                      height="80"
                      rx="14"
                      fill="none"
                      stroke={vis.stroke}
                      strokeWidth="2.5"
                      className="animate-node-pulse"
                    />
                  )}
                  <rect
                    x="-94"
                    y="-34"
                    width="188"
                    height="68"
                    rx="10"
                    fill={vis.fill}
                    stroke={isSelected ? '#FFFFFF' : vis.stroke}
                    strokeWidth={isSelected ? 2.5 : 1.7}
                  />
                  {node.is_critical_target && (
                    <circle cx="84" cy="-23" r="4" fill="#F43F5E">
                      <title>Cible critique</title>
                    </circle>
                  )}
                  <foreignObject x="-84" y="-23" width="18" height="18">
                    <div
                      className="flex h-full w-full items-center justify-center"
                      style={{ color: vis.pillText }}
                    >
                      <NodeIcon role={node.role} />
                    </div>
                  </foreignObject>
                  <text
                    x="-61"
                    y="-10.5"
                    fill="#F1F5F9"
                    fontSize="10"
                    fontWeight="600"
                    fontFamily="Inter"
                  >
                    {node.label.length > 25 ? `${node.label.slice(0, 24)}…` : node.label}
                  </text>
                  <text
                    x="0"
                    y="7"
                    textAnchor="middle"
                    fill="#94A3B8"
                    fontSize="10"
                    fontFamily="JetBrains Mono"
                  >
                    {node.ip}
                  </text>
                  <rect
                    x="-54"
                    y="15"
                    width="108"
                    height="14"
                    rx="4"
                    fill={vis.pillBg}
                  />
                  <text
                    x="0"
                    y="25"
                    textAnchor="middle"
                    fill={vis.pillText}
                    fontSize="8.5"
                    fontWeight="700"
                    fontFamily="JetBrains Mono"
                  >
                    {vis.label}
                  </text>
                </g>
              );
            })}
          </svg>
        )}
      </div>

      {/* Status Legend */}
      {state && !selectedNodeId && (
        <div className="flex shrink-0 flex-wrap items-center justify-center gap-3 border-t border-slate-800/70 bg-[#0B1120]/50 px-3 py-1.5 font-mono text-[10px]">
          {(Object.keys(STATUS_VISUALS) as NodeStatus[]).map((status) => (
            <span key={status} className="flex items-center gap-1.5 text-slate-400">
              <span
                className="h-2 w-2 rounded-full"
                style={{ backgroundColor: STATUS_VISUALS[status].stroke }}
              />
              {STATUS_VISUALS[status].label}
            </span>
          ))}
          <span className="ml-2 text-slate-500">· Cliquez sur un nœud pour l&apos;inspecter</span>
        </div>
      )}

      <NodeInspectorDrawer />
      <ReplayTimelineBar />
    </main>
  );
}
