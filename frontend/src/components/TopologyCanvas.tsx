import { Database, Lock, Monitor, Play, Server, Shield } from 'lucide-react';
import { getShortScenarioLabel, selectFocusNodeId } from '../types/effects';
import type { NetworkNode, NodeStatus, Zone } from '../types/simulation';
import { useSimulationStore } from '../store/useSimulationStore';
import {
  computeLinkGeometry,
  computeZoneLayout,
  NODE_HEIGHT,
  NODE_WIDTH,
  SVG_HEIGHT,
  SVG_WIDTH,
  ZONE_BOXES,
} from '../utils/topologyLayout';
import { NodeAlertBubbles } from './NodeAlertBubbles';
import { NodeHitlBubble } from './NodeHitlBubble';
import { NodeInspectorCard } from './NodeInspectorCard';
import { TacticalEffectsLayer } from './TacticalEffectsLayer';

const STATUS_VISUALS: Record<
  NodeStatus,
  { stroke: string; fill: string; pillBg: string; pillText: string; label: string }
> = {
  healthy: {
    stroke: '#10B981',
    fill: '#0A1520',
    pillBg: 'rgba(16,185,129,0.16)',
    pillText: '#6EE7B7',
    label: 'HEALTHY',
  },
  scanned: {
    stroke: '#F59E0B',
    fill: '#17141E',
    pillBg: 'rgba(245,158,11,0.18)',
    pillText: '#FCD34D',
    label: 'SCANNED',
  },
  compromised: {
    stroke: '#F43F5E',
    fill: '#230E19',
    pillBg: 'rgba(244,63,94,0.24)',
    pillText: '#FDA4AF',
    label: 'COMPROMISED',
  },
  contained: {
    stroke: '#06B6D4',
    fill: '#091B28',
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
    stroke: '#F43F5E',
    fill: '#280A16',
    pillBg: 'rgba(244,63,94,0.32)',
    pillText: '#FECDD3',
    label: 'ENCRYPTED',
  },
};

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
    adapterMode,
    scenarios,
    availableReplays,
    state,
    selectedNodeId,
    setSelectedNodeId,
    startSimulation,
    loadReplayById,
    selectedScenarioId,
    setSelectedScenarioId,
    visualEffects,
    compromisedCredNodes,
    exfiltratedNodes,
    nextExpectedTeam,
    lastActivityTeam,
    replayProgress,
    tacticalCaption,
  } = useSimulationStore();

  const nodes = state ? Object.values(state.nodes) : [];
  const nodeMap: Record<string, NetworkNode> = state?.nodes ?? {};
  const positions = computeZoneLayout(nodes);

  const shakingNodeIds = new Set(
    visualEffects
      .filter((fx) => fx.kind === 'exploit_vulnerability' && fx.targetNodeId)
      .map((fx) => fx.targetNodeId as string),
  );

  const isLiveLlmActive = Boolean(
    state &&
      adapterMode === 'websocket' &&
      state.running &&
      !state.paused &&
      !state.ended &&
      state.mode !== 'demo',
  );
  const isReplayPlaying = Boolean(
    state &&
      adapterMode === 'replay' &&
      replayProgress?.playing &&
      !state.ended,
  );
  const focusTeam: 'red' | 'blue' = isReplayPlaying
    ? (lastActivityTeam ?? nextExpectedTeam)
    : nextExpectedTeam;
  const thinkingFocusNodeId = isLiveLlmActive
    ? selectFocusNodeId(state, focusTeam)
    : isReplayPlaying
      ? (tacticalCaption?.targetNodeId ?? selectFocusNodeId(state, focusTeam))
      : null;

  const hw = NODE_WIDTH / 2;
  const hh = NODE_HEIGHT / 2;

  return (
    <main className="relative flex h-screen w-screen items-center justify-center overflow-hidden bg-[#070B14] bg-tactical-grid select-none">
      {!state ? (
        <>
          {/* Ghost zone backdrop for immediate spatial identity */}
          <svg
            viewBox={`0 0 ${SVG_WIDTH} ${SVG_HEIGHT}`}
            className="pointer-events-none absolute inset-0 h-full w-full opacity-40"
            aria-hidden="true"
          >
            {(['dmz', 'internal', 'restricted'] as Zone[]).map((zone) => {
              const box = ZONE_BOXES[zone];
              return (
                <g key={zone}>
                  <rect
                    x={box.x}
                    y={box.y}
                    width={box.width}
                    height={box.height}
                    rx="24"
                    fill={box.fill}
                    stroke={box.stroke}
                    strokeDasharray="6 8"
                  />
                  <text
                    x={box.x + 24}
                    y={box.y + 34}
                    fill={box.text}
                    fontSize="13"
                    fontFamily="JetBrains Mono"
                    fontWeight="700"
                    opacity="0.45"
                  >
                    {box.label}
                  </text>
                </g>
              );
            })}
          </svg>

          {/* Sleek glassmorphism welcome overlay */}
          <div className="relative z-10 w-full max-w-lg rounded-3xl border border-slate-700/55 bg-[#0B1120]/82 p-7 text-center shadow-[0_24px_64px_rgba(0,0,0,0.65)] backdrop-blur-2xl">
            <div className="mx-auto mb-3 inline-flex items-center gap-1.5 rounded-full border border-cyan-500/35 bg-cyan-500/10 px-3 py-1 font-mono text-[10px] font-semibold tracking-widest text-cyan-200">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
              {backendAvailable ? 'LIVE SOC COMMAND' : 'STATIC WEB DEMO · 0 BACKEND'}
            </div>

            <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl border border-cyan-500/40 bg-cyan-500/12 text-cyan-300 shadow-[0_0_24px_rgba(6,182,212,0.2)]">
              <Shield className="h-6 w-6" />
            </div>

            <h1 className="text-lg font-bold tracking-wide text-slate-100">
              AEGIS-SOC Command Center
            </h1>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-400">
              Simulateur tactique Red Team vs Blue Team en plein écran. Observez la propagation
              réseau en direct, ouvrez les tiroirs <span className="text-slate-200">IA</span> et{' '}
              <span className="text-slate-200">SIEM</span> à la demande.
            </p>

            {/* Scenario selector pills */}
            <div className="mt-4 flex justify-center gap-2">
              {scenarios.map((s) => {
                const active = selectedScenarioId === s.id;
                return (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => setSelectedScenarioId(s.id)}
                    className={`rounded-full border px-3.5 py-1.5 text-xs font-medium transition cursor-pointer ${
                      active
                        ? 'border-cyan-500/55 bg-cyan-500/18 text-cyan-100'
                        : 'border-slate-700/60 bg-[#070B14]/70 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {getShortScenarioLabel(s.id, s.name)}
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={() => startSimulation(selectedScenarioId)}
              className="mt-4 inline-flex items-center gap-2 rounded-full border border-cyan-400/60 bg-cyan-500/20 px-6 py-2.5 text-xs font-semibold text-cyan-100 shadow-[0_0_24px_rgba(6,182,212,0.22)] transition hover:bg-cyan-500/30 cursor-pointer"
            >
              <Play className="h-3.5 w-3.5" />
              Lancer la simulation
            </button>

            {availableReplays.length > 0 && (
              <div className="mt-5 border-t border-slate-700/50 pt-4 text-left">
                <div className="mb-2.5 text-center font-mono text-[10px] uppercase tracking-widest text-slate-400">
                  Ou rejouer une partie LLM (<code className="text-cyan-300">gemma4:12b</code>)
                </div>
                <div className="space-y-2">
                  {availableReplays.map((r) => (
                    <button
                      key={r.id}
                      type="button"
                      onClick={() => void loadReplayById(r.id, { autoPlay: true })}
                      className="flex w-full items-center justify-between gap-3 rounded-xl border border-slate-700/60 bg-[#070B14]/80 px-3.5 py-2.5 text-left transition hover:border-cyan-500/50 hover:bg-cyan-500/10 cursor-pointer"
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
                        className={`shrink-0 rounded-full border px-2 py-0.5 font-mono text-[9.5px] font-bold uppercase ${
                          r.winner === 'blue'
                            ? 'border-cyan-500/45 bg-cyan-500/15 text-cyan-200'
                            : r.winner === 'red'
                              ? 'border-rose-500/45 bg-rose-500/15 text-rose-200'
                              : 'border-amber-500/45 bg-amber-500/15 text-amber-200'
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
        </>
      ) : (
        <div
          className="relative"
          style={{
            width: 'min(100vw, calc(100vh * 16 / 9))',
            height: 'min(100vh, calc(100vw * 9 / 16))',
          }}
        >
          <svg
            viewBox={`0 0 ${SVG_WIDTH} ${SVG_HEIGHT}`}
            className="h-full w-full"
            role="img"
            aria-label="Carte topologique du réseau simulé"
            onClick={() => setSelectedNodeId(null)}
          >
            <defs>
              <pattern
                id="encrypted-hatch"
                width="10"
                height="10"
                patternTransform="rotate(45 0 0)"
                patternUnits="userSpaceOnUse"
              >
                <line
                  x1="0"
                  y1="0"
                  x2="0"
                  y2="10"
                  stroke="rgba(244,63,94,0.22)"
                  strokeWidth="3"
                />
              </pattern>

              <linearGradient id="forensic-scan-grad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="rgba(6,182,212,0)" />
                <stop offset="50%" stopColor="rgba(6,182,212,0.34)" />
                <stop offset="100%" stopColor="rgba(6,182,212,0)" />
              </linearGradient>
            </defs>

            {/* Spacious zone backdrops */}
            {(['dmz', 'internal', 'restricted'] as Zone[]).map((zone) => {
              const box = ZONE_BOXES[zone];
              return (
                <g key={zone}>
                  <rect
                    x={box.x}
                    y={box.y}
                    width={box.width}
                    height={box.height}
                    rx="24"
                    fill={box.fill}
                    stroke={box.stroke}
                    strokeWidth="1.2"
                    strokeDasharray="6 8"
                  />
                  <text
                    x={box.x + 24}
                    y={box.y + 32}
                    fill={box.text}
                    fontSize="12"
                    fontFamily="JetBrains Mono"
                    fontWeight="700"
                    letterSpacing="1.6"
                    opacity="0.88"
                  >
                    {box.label}
                  </text>
                  <text
                    x={box.x + 24}
                    y={box.y + 49}
                    fill="#94A3B8"
                    fontSize="10"
                    fontFamily="Inter"
                    opacity="0.65"
                  >
                    {box.subtitle}
                  </text>
                </g>
              );
            })}

            {/* Clean curved Bézier links with continuous GPU/SVG data packets */}
            {state.links.map((link, idx) => {
              const src = nodeMap[link.source];
              const dst = nodeMap[link.target];
              const p1 = positions[link.source];
              const p2 = positions[link.target];
              if (!src || !dst || !p1 || !p2) return null;

              const geom = computeLinkGeometry(p1, p2, src.zone, dst.zone);
              const isBlocked = link.state === 'blocked';
              const isCut =
                isBlocked ||
                src.status === 'contained' ||
                dst.status === 'contained' ||
                src.status === 'offline' ||
                dst.status === 'offline';
              const isMonitored = link.state === 'monitored';
              const isHot =
                src.status === 'compromised' ||
                dst.status === 'compromised' ||
                src.status === 'encrypted' ||
                dst.status === 'encrypted';

              const stroke = isBlocked
                ? 'rgba(100,116,139,0.42)'
                : isCut
                  ? 'rgba(100,116,139,0.28)'
                  : isHot
                    ? 'rgba(244,63,94,0.68)'
                    : isMonitored
                      ? 'rgba(6,182,212,0.58)'
                      : 'rgba(148,163,184,0.24)';

              const hotDur = 1.3 + (idx % 4) * 0.16;
              const normalDur = 2.7 + (idx % 5) * 0.45;
              const revDur = 3.4 + (idx % 4) * 0.5;
              const baseBegin = (idx * 0.45).toFixed(2);
              const healthyColor = idx % 2 === 0 ? '#22D3EE' : '#34D399';

              return (
                <g key={link.id}>
                  <title>{`${src.label} ↔ ${dst.label} (${link.port}/${link.protocol} · ${link.state})`}</title>
                  <path
                    d={geom.pathD}
                    fill="none"
                    stroke={stroke}
                    strokeWidth={isHot && !isCut ? 2.4 : 1.6}
                    strokeDasharray={isBlocked ? '5 7' : undefined}
                    className={!isCut ? 'animate-link-flow' : undefined}
                  />

                  {/* Continuous native SVG data packets (zero React re-renders) */}
                  {!isCut && isHot && (
                    <g pointerEvents="none">
                      <circle r="5.6" fill="#F43F5E" opacity="0.24">
                        <animateMotion
                          path={geom.pathD}
                          dur={`${hotDur.toFixed(2)}s`}
                          begin={`-${baseBegin}s`}
                          repeatCount="indefinite"
                        />
                      </circle>
                      <circle r="3.1" fill="#FB7185">
                        <animateMotion
                          path={geom.pathD}
                          dur={`${hotDur.toFixed(2)}s`}
                          begin={`-${baseBegin}s`}
                          repeatCount="indefinite"
                        />
                      </circle>
                      <circle r="5" fill="#F43F5E" opacity="0.2">
                        <animateMotion
                          path={geom.pathD}
                          dur={`${hotDur.toFixed(2)}s`}
                          begin={`-${(Number(baseBegin) + hotDur / 2).toFixed(2)}s`}
                          repeatCount="indefinite"
                          {...(link.bidirectional
                            ? { keyPoints: '1;0', keyTimes: '0;1', calcMode: 'linear' as const }
                            : {})}
                        />
                      </circle>
                      <circle r="2.7" fill="#FDA4AF">
                        <animateMotion
                          path={geom.pathD}
                          dur={`${hotDur.toFixed(2)}s`}
                          begin={`-${(Number(baseBegin) + hotDur / 2).toFixed(2)}s`}
                          repeatCount="indefinite"
                          {...(link.bidirectional
                            ? { keyPoints: '1;0', keyTimes: '0;1', calcMode: 'linear' as const }
                            : {})}
                        />
                      </circle>
                    </g>
                  )}

                  {!isCut && !isHot && (
                    <g pointerEvents="none">
                      <circle r="4.2" fill={healthyColor} opacity="0.18">
                        <animateMotion
                          path={geom.pathD}
                          dur={`${normalDur.toFixed(2)}s`}
                          begin={`-${baseBegin}s`}
                          repeatCount="indefinite"
                        />
                      </circle>
                      <circle r="2.2" fill={healthyColor} opacity="0.9">
                        <animateMotion
                          path={geom.pathD}
                          dur={`${normalDur.toFixed(2)}s`}
                          begin={`-${baseBegin}s`}
                          repeatCount="indefinite"
                        />
                      </circle>
                      {link.bidirectional && (
                        <circle r="1.9" fill={idx % 2 === 0 ? '#34D399' : '#22D3EE'} opacity="0.62">
                          <animateMotion
                            path={geom.pathD}
                            dur={`${revDur.toFixed(2)}s`}
                            begin={`-${(Number(baseBegin) + 1.1).toFixed(2)}s`}
                            repeatCount="indefinite"
                            keyPoints="1;0"
                            keyTimes="0;1"
                            calcMode="linear"
                          />
                        </circle>
                      )}
                    </g>
                  )}

                  {isBlocked && (
                    <g transform={`translate(${geom.midpoint.x}, ${geom.midpoint.y})`}>
                      <circle
                        r="9"
                        fill="#070B14"
                        stroke="rgba(6,182,212,0.65)"
                        strokeWidth="1.5"
                      />
                      <path
                        d="M -3.2 -3.2 L 3.2 3.2 M 3.2 -3.2 L -3.2 3.2"
                        stroke="#67E8F9"
                        strokeWidth="1.7"
                        strokeLinecap="round"
                      />
                    </g>
                  )}
                </g>
              );
            })}

            {/* Airy node cards */}
            {nodes.map((node) => {
              const vis = STATUS_VISUALS[node.status];
              const pos = positions[node.id] ?? { x: node.x, y: node.y };
              const isSelected = selectedNodeId === node.id;
              const isCriticalAlert =
                node.status === 'compromised' || node.status === 'encrypted';
              const isShaking = shakingNodeIds.has(node.id);
              const isThinkingFocus = thinkingFocusNodeId === node.id;
              const hasStolenCreds = compromisedCredNodes.includes(node.id);
              const hasEdr = node.edr_rules.length > 0;
              const hasOpenCve = node.vulnerabilities.some(
                (v) => v.discovered_by_red || v.discovered_by_blue ? !v.patched : false,
              );

              return (
                <g
                  key={node.id}
                  transform={`translate(${pos.x}, ${pos.y})`}
                  onClick={(e) => {
                    e.stopPropagation();
                    setSelectedNodeId(node.id);
                  }}
                  className="cursor-pointer"
                  role="button"
                  tabIndex={0}
                  aria-label={`${node.label} (${node.status})`}
                >
                  <g className={isShaking ? 'animate-node-shake' : undefined}>
                    {/* Thinking halo + discreet micro-badge when Live LLM or Replay is active */}
                    {isThinkingFocus && (
                      <g pointerEvents="none">
                        <rect
                          x={-hw - 10}
                          y={-hh - 10}
                          width={NODE_WIDTH + 20}
                          height={NODE_HEIGHT + 20}
                          rx="20"
                          fill="none"
                          stroke={focusTeam === 'red' ? '#F43F5E' : '#06B6D4'}
                          strokeWidth="2"
                          strokeDasharray="8 6"
                          className="animate-thinking-halo"
                        />
                        <g transform={`translate(0, ${hh + 20})`}>
                          <rect
                            x="-48"
                            y="-9"
                            width="96"
                            height="18"
                            rx="9"
                            fill={
                              focusTeam === 'red'
                                ? 'rgba(35,11,20,0.92)'
                                : 'rgba(7,29,41,0.92)'
                            }
                            stroke={
                              focusTeam === 'red'
                                ? 'rgba(244,63,94,0.55)'
                                : 'rgba(6,182,212,0.55)'
                            }
                            strokeWidth="1"
                          />
                          <circle
                            cx="-35"
                            cy="0"
                            r="2.6"
                            fill={focusTeam === 'red' ? '#FB7185' : '#22D3EE'}
                            className="animate-led-fast"
                          />
                          <text
                            x="4"
                            y="3"
                            textAnchor="middle"
                            fill={focusTeam === 'red' ? '#FECDD3' : '#CFFAFE'}
                            fontSize="7.8"
                            fontFamily="JetBrains Mono"
                            fontWeight="700"
                            letterSpacing="0.5"
                          >
                            {focusTeam === 'red' ? 'RED ANALYSE' : 'BLUE ANALYSE'}
                          </text>
                        </g>
                      </g>
                    )}

                    {/* Active compromise pulsing outer halo */}
                    {isCriticalAlert && (
                      <rect
                        x={-hw - 7}
                        y={-hh - 7}
                        width={NODE_WIDTH + 14}
                        height={NODE_HEIGHT + 14}
                        rx="18"
                        fill="none"
                        stroke={vis.stroke}
                        strokeWidth="2.4"
                        className="animate-node-pulse"
                      />
                    )}

                    {/* Main card surface */}
                    <rect
                      x={-hw}
                      y={-hh}
                      width={NODE_WIDTH}
                      height={NODE_HEIGHT}
                      rx="14"
                      fill={vis.fill}
                      stroke={isSelected ? '#F8FAFC' : vis.stroke}
                      strokeWidth={isSelected ? 2.4 : 1.5}
                    />

                    {/* Ransomware hazard hatch overlay */}
                    {node.status === 'encrypted' && (
                      <rect
                        x={-hw}
                        y={-hh}
                        width={NODE_WIDTH}
                        height={NODE_HEIGHT}
                        rx="14"
                        fill="url(#encrypted-hatch)"
                        pointerEvents="none"
                      />
                    )}

                    {/* Persistent cyan shield brackets for contained hosts */}
                    {node.status === 'contained' && (
                      <g
                        fill="none"
                        stroke="#22D3EE"
                        strokeWidth="2.6"
                        strokeLinecap="round"
                        pointerEvents="none"
                      >
                        <path d={`M ${-hw - 4} ${-hh + 14} V ${-hh - 4} H ${-hw + 14}`} />
                        <path d={`M ${hw - 14} ${-hh - 4} H ${hw + 4} V ${-hh + 14}`} />
                        <path d={`M ${-hw - 4} ${hh - 14} V ${hh + 4} H ${-hw + 14}`} />
                        <path d={`M ${hw - 14} ${hh + 4} H ${hw + 4} V ${hh - 14}`} />
                      </g>
                    )}

                    {/* Icon & label */}
                    <foreignObject x={-hw + 14} y={-hh + 14} width="20" height="20">
                      <div
                        className="flex h-full w-full items-center justify-center"
                        style={{ color: vis.pillText }}
                      >
                        <NodeIcon role={node.role} />
                      </div>
                    </foreignObject>
                    <text
                      x={-hw + 40}
                      y={-hh + 28}
                      fill="#F1F5F9"
                      fontSize="11.5"
                      fontWeight="600"
                      fontFamily="Inter"
                    >
                      {node.label.length > 26 ? `${node.label.slice(0, 25)}…` : node.label}
                    </text>

                    {/* IP address */}
                    <text
                      x="0"
                      y="6"
                      textAnchor="middle"
                      fill="#94A3B8"
                      fontSize="10.5"
                      fontFamily="JetBrains Mono"
                    >
                      {node.ip}
                    </text>

                    {/* Status pill */}
                    <rect
                      x="-58"
                      y="17"
                      width="116"
                      height="16"
                      rx="8"
                      fill={vis.pillBg}
                    />
                    <text
                      x="0"
                      y="28.5"
                      textAnchor="middle"
                      fill={vis.pillText}
                      fontSize="8.8"
                      fontWeight="700"
                      fontFamily="JetBrains Mono"
                      letterSpacing="0.5"
                    >
                      {vis.label}
                    </text>

                    {/* Critical target subtle marker */}
                    {node.is_critical_target && (
                      <circle cx={-hw + 16} cy={hh - 14} r="3.5" fill="#F43F5E">
                        <title>Cible critique</title>
                      </circle>
                    )}

                    {/* Hardware activity LEDs (2 mini dots per machine) */}
                    {(() => {
                      const isOff = node.status === 'offline' || node.status === 'contained';
                      const isDanger = node.status === 'compromised' || node.status === 'encrypted';
                      const isWarn = node.status === 'scanned';
                      const led1Fill = isOff ? '#334155' : isDanger ? '#F43F5E' : isWarn ? '#F59E0B' : '#10B981';
                      const led2Fill = isOff ? '#334155' : isDanger ? '#FB7185' : isWarn ? '#FBBF24' : '#34D399';
                      const cls = isOff
                        ? undefined
                        : isDanger
                          ? 'animate-led-fast'
                          : isWarn
                            ? 'animate-led-medium'
                            : 'animate-led-slow';
                      const d2 = isDanger ? '0.2s' : isWarn ? '0.45s' : '0.9s';
                      return (
                        <g pointerEvents="none">
                          <title>
                            {isOff
                              ? 'Interface réseau inactive'
                              : isDanger
                                ? 'Activité critique détectée'
                                : isWarn
                                  ? 'Activité suspecte / scan'
                                  : 'Activité nominale'}
                          </title>
                          <circle
                            cx={hw - 26}
                            cy={hh - 14}
                            r="2.6"
                            fill={led1Fill}
                            opacity={isOff ? 0.38 : undefined}
                            className={cls}
                          />
                          <circle
                            cx={hw - 16}
                            cy={hh - 14}
                            r="2.6"
                            fill={led2Fill}
                            opacity={isOff ? 0.38 : undefined}
                            className={cls}
                            style={isOff ? undefined : { animationDelay: d2 }}
                          />
                        </g>
                      );
                    })()}

                    {/* Persistent micro-badges on top-right corner */}
                    <g transform={`translate(${hw - 8}, ${-hh - 2})`}>
                      {hasStolenCreds && (
                        <g transform="translate(-14, 0)">
                          <title>Identifiants compromis</title>
                          <circle
                            r="10.5"
                            fill="#2B0B17"
                            stroke="#F43F5E"
                            strokeWidth="1.5"
                          />
                          <circle
                            cx="-2.4"
                            cy="0"
                            r="3"
                            fill="none"
                            stroke="#FDA4AF"
                            strokeWidth="1.5"
                          />
                          <line
                            x1="0.8"
                            y1="0"
                            x2="6"
                            y2="0"
                            stroke="#FDA4AF"
                            strokeWidth="1.5"
                          />
                        </g>
                      )}
                      {hasEdr && (
                        <g transform={`translate(${hasStolenCreds ? -38 : -14}, 0)`}>
                          <title>Règle EDR active</title>
                          <circle
                            r="10.5"
                            fill="#07222F"
                            stroke="#06B6D4"
                            strokeWidth="1.5"
                          />
                          <path
                            d="M 0 -5 L 4.5 -3 V 1 C 4.5 3.8 2.2 5.2 0 6 C -2.2 5.2 -4.5 3.8 -4.5 1 V -3 Z"
                            fill="none"
                            stroke="#67E8F9"
                            strokeWidth="1.4"
                          />
                        </g>
                      )}
                      {node.status === 'encrypted' && (
                        <g
                          transform={`translate(${
                            -14 - (hasStolenCreds ? 24 : 0) - (hasEdr ? 24 : 0)
                          }, 0)`}
                        >
                          <title>Données chiffrées (ransomware)</title>
                          <circle
                            r="10.5"
                            fill="#360A18"
                            stroke="#FB7185"
                            strokeWidth="1.5"
                          />
                          <path
                            d="M -3 -1 V -4 A 3 3 0 0 1 3 -4 V -1"
                            fill="none"
                            stroke="#FECDD3"
                            strokeWidth="1.4"
                          />
                          <rect
                            x="-4.5"
                            y="-1"
                            width="9"
                            height="6.5"
                            rx="1.5"
                            fill="#FDA4AF"
                          />
                        </g>
                      )}
                      {hasOpenCve && node.status !== 'encrypted' && (
                        <g
                          transform={`translate(${
                            -14 - (hasStolenCreds ? 24 : 0) - (hasEdr ? 24 : 0)
                          }, 0)`}
                        >
                          <title>Vulnérabilité non corrigée</title>
                          <circle
                            r="10.5"
                            fill="#261B07"
                            stroke="#F59E0B"
                            strokeWidth="1.4"
                          />
                          <text
                            y="3"
                            textAnchor="middle"
                            fill="#FCD34D"
                            fontSize="7"
                            fontFamily="JetBrains Mono"
                            fontWeight="700"
                          >
                            !
                          </text>
                        </g>
                      )}
                    </g>
                  </g>
                </g>
              );
            })}

            {/* Event-driven tactical animations layer */}
            <TacticalEffectsLayer
              effects={visualEffects}
              nodes={nodeMap}
              positions={positions}
              exfiltratedNodes={exfiltratedNodes}
            />
          </svg>

          {/* Anchored HTML overlays matching the exact 16:9 canvas coordinate space */}
          <div className="pointer-events-none absolute inset-0">
            <NodeAlertBubbles positions={positions} />
            <NodeHitlBubble positions={positions} />
            <NodeInspectorCard positions={positions} />
          </div>
        </div>
      )}
    </main>
  );
}
