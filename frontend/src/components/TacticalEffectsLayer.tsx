import { motion } from 'framer-motion';
import type { TacticalEffect } from '../types/effects';
import type { NetworkNode } from '../types/simulation';
import {
  computeExfiltrationPath,
  computeLinkGeometry,
  NODE_HEIGHT,
  NODE_WIDTH,
  type NodePosition,
} from '../utils/topologyLayout';

interface TacticalEffectsLayerProps {
  effects: TacticalEffect[];
  nodes: Record<string, NetworkNode>;
  positions: Record<string, NodePosition>;
  exfiltratedNodes: string[];
}

function sampleSeries(samplePoint: (t: number) => { x: number; y: number }, steps = 6) {
  const xs: number[] = [];
  const ys: number[] = [];
  for (let i = 0; i <= steps; i += 1) {
    const pt = samplePoint(i / steps);
    xs.push(pt.x);
    ys.push(pt.y);
  }
  return { xs, ys };
}

function LightningBolt({ x, y, color }: { x: number; y: number; color: string }) {
  return (
    <motion.path
      d={`M ${x + 12} ${y - 82} L ${x - 8} ${y - 42} L ${x + 8} ${y - 42} L ${x - 14} ${y - 6}`}
      fill="none"
      stroke={color}
      strokeWidth="4.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      initial={{ opacity: 0, pathLength: 0 }}
      animate={{ opacity: [0, 1, 0.3, 1, 0], pathLength: [0, 1, 1, 1, 1] }}
      transition={{ duration: 0.9, ease: 'easeOut' }}
      style={{ filter: `drop-shadow(0 0 10px ${color})` }}
    />
  );
}

export function TacticalEffectsLayer({
  effects,
  nodes,
  positions,
  exfiltratedNodes,
}: TacticalEffectsLayerProps) {
  const hw = NODE_WIDTH / 2;
  const hh = NODE_HEIGHT / 2;

  return (
    <g className="pointer-events-none" aria-hidden="true">
      {/* Persistent subtle siphon stream for already-exfiltrated critical nodes */}
      {exfiltratedNodes.map((nodeId) => {
        const pos = positions[nodeId];
        if (!pos) return null;
        const { pathD, exitX, exitY } = computeExfiltrationPath(pos);
        return (
          <g key={`persist-exfil-${nodeId}`}>
            <path
              d={pathD}
              fill="none"
              stroke="rgba(244, 63, 94, 0.5)"
              strokeWidth="2.4"
              className="animate-siphon-flow"
            />
            {[0, 0.29, 0.58, 0.87].map((offset) => (
              <g key={offset}>
                <circle r="6.5" fill="#F43F5E" opacity="0.22">
                  <animateMotion
                    path={pathD}
                    dur="1.15s"
                    begin={`-${offset.toFixed(2)}s`}
                    repeatCount="indefinite"
                  />
                </circle>
                <circle r="3.6" fill="#FB7185">
                  <animateMotion
                    path={pathD}
                    dur="1.15s"
                    begin={`-${offset.toFixed(2)}s`}
                    repeatCount="indefinite"
                  />
                </circle>
              </g>
            ))}
            <g transform={`translate(${exitX}, ${exitY})`}>
              <circle r="14" fill="rgba(244,63,94,0.18)" stroke="#F43F5E" strokeWidth="1.6" />
              <text
                y="3"
                textAnchor="middle"
                fill="#FDA4AF"
                fontSize="7.5"
                fontFamily="JetBrains Mono"
                fontWeight="700"
              >
                C2
              </text>
            </g>
          </g>
        );
      })}

      {/* Ephemeral event-driven effects */}
      {effects.map((fx) => {
        const targetPos = fx.targetNodeId ? positions[fx.targetNodeId] : undefined;
        const sourcePos = fx.sourceNodeId ? positions[fx.sourceNodeId] : undefined;

        switch (fx.kind) {
          case 'scan_subnet': {
            const origin = sourcePos ?? targetPos;
            if (!origin) return null;
            return (
              <g key={fx.id}>
                {[0, 0.35].map((delay) => (
                  <motion.circle
                    key={delay}
                    cx={origin.x}
                    cy={origin.y}
                    fill="none"
                    stroke="#F59E0B"
                    strokeWidth="2.4"
                    initial={{ r: 22, opacity: 0.9 }}
                    animate={{ r: 265, opacity: 0 }}
                    transition={{ duration: 1.7, delay, ease: 'easeOut' }}
                  />
                ))}
                <motion.g
                  transform={`translate(${origin.x}, ${origin.y})`}
                  initial={{ opacity: 0.85 }}
                  animate={{ opacity: 0 }}
                  transition={{ duration: 2.0, ease: 'easeIn' }}
                >
                  <path
                    d="M 0 0 L 140 -60 A 152 152 0 0 1 140 60 Z"
                    fill="rgba(245, 158, 11, 0.14)"
                    className="animate-slow-spin"
                  />
                </motion.g>
                {(fx.affectedNodeIds ?? []).map((nid) => {
                  const p = positions[nid];
                  if (!p) return null;
                  return (
                    <motion.rect
                      key={nid}
                      x={p.x - hw - 6}
                      y={p.y - hh - 6}
                      width={NODE_WIDTH + 12}
                      height={NODE_HEIGHT + 12}
                      rx="18"
                      fill="none"
                      stroke="#FBBF24"
                      strokeWidth="2.5"
                      initial={{ opacity: 0 }}
                      animate={{ opacity: [0, 0.95, 0.25, 0] }}
                      transition={{ duration: 1.9, delay: 0.25 }}
                    />
                  );
                })}
              </g>
            );
          }

          case 'probe_service': {
            if (!targetPos) return null;
            return (
              <g key={fx.id} transform={`translate(${targetPos.x}, ${targetPos.y})`}>
                <motion.circle
                  r="64"
                  fill="none"
                  stroke="#F59E0B"
                  strokeWidth="2"
                  strokeDasharray="8 6"
                  initial={{ scale: 1.35, opacity: 0 }}
                  animate={{ scale: 0.72, opacity: [0, 0.95, 0] }}
                  transition={{ duration: 1.4, ease: 'easeOut' }}
                />
                <circle r="3" fill="#FBBF24" opacity="0.8" />
              </g>
            );
          }

          case 'harvest_credentials': {
            if (!targetPos) return null;
            return (
              <g key={fx.id} transform={`translate(${targetPos.x}, ${targetPos.y})`}>
                {/* Expanding crimson halo */}
                <circle
                  r="78"
                  fill="none"
                  stroke="#F43F5E"
                  strokeWidth="2.2"
                  className="animate-radar-expand"
                />
                {/* Cracking padlock above node */}
                <motion.g
                  transform={`translate(-18, ${-hh - 28})`}
                  initial={{ opacity: 0, scale: 0.8 }}
                  animate={{ opacity: [0, 1, 1, 0], scale: [0.8, 1.15, 1.05, 0.9] }}
                  transition={{ duration: 2.0 }}
                >
                  <path
                    d="M -6 -6 V -13 A 6 6 0 0 1 6 -13"
                    fill="none"
                    stroke="#FB7185"
                    strokeWidth="2.6"
                    strokeLinecap="round"
                    transform="rotate(-24 -6 -6)"
                  />
                  <rect
                    x="-9"
                    y="-5"
                    width="18"
                    height="14"
                    rx="3"
                    fill="#2A0B17"
                    stroke="#F43F5E"
                    strokeWidth="2"
                  />
                  <path
                    d="M 1 -5 L -2 2 L 2 4 L -1 9"
                    fill="none"
                    stroke="#FDA4AF"
                    strokeWidth="1.5"
                  />
                </motion.g>
                {/* Escaping red key */}
                <motion.g
                  initial={{ x: 10, y: -hh - 18, opacity: 0, rotate: -10 }}
                  animate={{
                    x: [10, 48, 72],
                    y: [-hh - 18, -hh - 54, -hh - 74],
                    opacity: [0, 1, 0],
                    rotate: [-10, 14, 28],
                  }}
                  transition={{ duration: 2.1, ease: 'easeOut' }}
                  style={{ filter: 'drop-shadow(0 0 8px #F43F5E)' }}
                >
                  <circle cx="0" cy="0" r="6" fill="none" stroke="#FB7185" strokeWidth="2.6" />
                  <line x1="6" y1="0" x2="20" y2="0" stroke="#FB7185" strokeWidth="2.6" />
                  <line x1="15" y1="0" x2="15" y2="5" stroke="#FB7185" strokeWidth="2.4" />
                  <line x1="19" y1="0" x2="19" y2="4" stroke="#FB7185" strokeWidth="2.4" />
                </motion.g>
              </g>
            );
          }

          case 'exploit_vulnerability': {
            if (!targetPos) return null;
            return (
              <g key={fx.id}>
                <LightningBolt
                  x={targetPos.x}
                  y={targetPos.y}
                  color={fx.ok ? '#F43F5E' : '#F59E0B'}
                />
                <circle
                  cx={targetPos.x}
                  cy={targetPos.y}
                  r="98"
                  fill="none"
                  stroke={fx.ok ? '#F43F5E' : '#F59E0B'}
                  strokeWidth="3"
                  className="animate-radar-expand"
                />
              </g>
            );
          }

          case 'lateral_move': {
            if (!sourcePos || !targetPos || !fx.sourceNodeId || !fx.targetNodeId) return null;
            const srcNode = nodes[fx.sourceNodeId];
            const dstNode = nodes[fx.targetNodeId];
            if (!srcNode || !dstNode) return null;
            const geom = computeLinkGeometry(sourcePos, targetPos, srcNode.zone, dstNode.zone);
            const { xs, ys } = sampleSeries(geom.samplePoint, 8);
            const cometColor = fx.ok ? '#F43F5E' : '#F59E0B';
            return (
              <g key={fx.id}>
                <motion.path
                  d={geom.pathD}
                  fill="none"
                  stroke={cometColor}
                  strokeWidth="4"
                  strokeLinecap="round"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: [0, 0.85, 0] }}
                  transition={{ duration: 1.5 }}
                  style={{ filter: `drop-shadow(0 0 8px ${cometColor})` }}
                />
                <motion.circle
                  r="8"
                  fill={cometColor}
                  initial={{ cx: xs[0], cy: ys[0], opacity: 0 }}
                  animate={{ cx: xs, cy: ys, opacity: [0, 1, 1, 0] }}
                  transition={{ duration: 1.25, ease: 'easeInOut' }}
                  style={{ filter: `drop-shadow(0 0 12px ${cometColor})` }}
                />
                <motion.circle
                  r="4"
                  fill="#FFFFFF"
                  initial={{ cx: xs[0], cy: ys[0], opacity: 0 }}
                  animate={{ cx: xs, cy: ys, opacity: [0, 1, 1, 0] }}
                  transition={{ duration: 1.25, ease: 'easeInOut' }}
                />
              </g>
            );
          }

          case 'encrypt_node': {
            if (!targetPos) return null;
            return (
              <g key={fx.id} transform={`translate(${targetPos.x}, ${targetPos.y})`}>
                <motion.rect
                  x={-hw - 6}
                  y={-hh - 6}
                  width={NODE_WIDTH + 12}
                  height={NODE_HEIGHT + 12}
                  rx="18"
                  fill="rgba(244,63,94,0.12)"
                  stroke="#F43F5E"
                  strokeWidth="4"
                  initial={{ pathLength: 0, opacity: 1 }}
                  animate={{ pathLength: 1, opacity: [1, 1, 0] }}
                  transition={{ duration: 2.2, ease: 'easeInOut' }}
                  style={{ filter: 'drop-shadow(0 0 10px #F43F5E)' }}
                />
                <motion.g
                  transform={`translate(0, ${-hh - 26})`}
                  initial={{ scale: 0.4, opacity: 0 }}
                  animate={{ scale: [0.4, 1.2, 1], opacity: [0, 1, 1, 0] }}
                  transition={{ duration: 2.4 }}
                >
                  <path
                    d="M -7 -5 V -13 A 7 7 0 0 1 7 -13 V -5"
                    fill="none"
                    stroke="#FB7185"
                    strokeWidth="2.8"
                  />
                  <rect
                    x="-11"
                    y="-5"
                    width="22"
                    height="17"
                    rx="4"
                    fill="#3B0A1B"
                    stroke="#F43F5E"
                    strokeWidth="2.2"
                  />
                  <circle cx="0" cy="3" r="2.2" fill="#FDA4AF" />
                </motion.g>
              </g>
            );
          }

          case 'exfiltrate_data': {
            if (!targetPos) return null;
            const { pathD, exitX, exitY, samplePoint } = computeExfiltrationPath(targetPos);
            const { xs, ys } = sampleSeries(samplePoint, 8);
            return (
              <g key={fx.id}>
                <motion.path
                  d={pathD}
                  fill="none"
                  stroke="#F43F5E"
                  strokeWidth="3.5"
                  className="animate-siphon-flow"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: [0, 1, 1, 0] }}
                  transition={{ duration: 3.0 }}
                  style={{ filter: 'drop-shadow(0 0 8px #F43F5E)' }}
                />
                {[0, 0.25, 0.5, 0.75, 1.0].map((delay) => (
                  <motion.circle
                    key={delay}
                    r="5.5"
                    fill="#FB7185"
                    initial={{ cx: xs[0], cy: ys[0], opacity: 0 }}
                    animate={{ cx: xs, cy: ys, opacity: [0, 1, 1, 0] }}
                    transition={{ duration: 1.4, delay, ease: 'easeIn' }}
                    style={{ filter: 'drop-shadow(0 0 8px #F43F5E)' }}
                  />
                ))}
                <g transform={`translate(${exitX}, ${exitY})`}>
                  <circle r="20" fill="rgba(244,63,94,0.22)" stroke="#F43F5E" strokeWidth="2" />
                  <text
                    y="3"
                    textAnchor="middle"
                    fill="#FECDD3"
                    fontSize="8.5"
                    fontFamily="JetBrains Mono"
                    fontWeight="700"
                  >
                    EXT
                  </text>
                </g>
              </g>
            );
          }

          case 'cover_tracks': {
            if (!targetPos) return null;
            return (
              <motion.rect
                key={fx.id}
                x={targetPos.x - hw}
                y={targetPos.y - hh}
                width={NODE_WIDTH}
                height={NODE_HEIGHT}
                rx="14"
                fill="rgba(148,163,184,0.24)"
                initial={{ opacity: 0 }}
                animate={{ opacity: [0, 0.75, 0] }}
                transition={{ duration: 1.6 }}
              />
            );
          }

          case 'inspect_node_logs': {
            if (!targetPos) return null;
            return (
              <g key={fx.id} transform={`translate(${targetPos.x}, ${targetPos.y})`}>
                {/* Vertical cyan scanner beam */}
                <g className="animate-scan-beam">
                  <rect
                    x={-hw - 8}
                    y="-12"
                    width={NODE_WIDTH + 16}
                    height="24"
                    rx="4"
                    fill="url(#forensic-scan-grad)"
                  />
                  <line
                    x1={-hw - 10}
                    y1="0"
                    x2={hw + 10}
                    y2="0"
                    stroke="#22D3EE"
                    strokeWidth="2.5"
                    style={{ filter: 'drop-shadow(0 0 8px #06B6D4)' }}
                  />
                </g>
                {/* Floating cyan magnifying glass */}
                <motion.g
                  transform={`translate(${hw - 18}, ${-hh - 22})`}
                  initial={{ opacity: 0, scale: 0.75 }}
                  animate={{ opacity: [0, 1, 1, 0], scale: [0.75, 1.05, 1, 0.9] }}
                  transition={{ duration: 2.0 }}
                >
                  <circle cx="0" cy="0" r="9" fill="#062230" stroke="#22D3EE" strokeWidth="2.4" />
                  <line
                    x1="6.5"
                    y1="6.5"
                    x2="13"
                    y2="13"
                    stroke="#22D3EE"
                    strokeWidth="2.8"
                    strokeLinecap="round"
                  />
                </motion.g>
              </g>
            );
          }

          case 'isolate_host': {
            if (!targetPos) return null;
            const bx = hw + 10;
            const by = hh + 10;
            const c = 22;
            return (
              <g key={fx.id} transform={`translate(${targetPos.x}, ${targetPos.y})`}>
                <g
                  className="animate-clamp-in"
                  fill="none"
                  stroke="#06B6D4"
                  strokeWidth="3.5"
                  strokeLinecap="round"
                  style={{ filter: 'drop-shadow(0 0 8px #06B6D4)' }}
                >
                  <path d={`M ${-bx} ${-by + c} V ${-by} H ${-bx + c}`} />
                  <path d={`M ${bx - c} ${-by} H ${bx} V ${-by + c}`} />
                  <path d={`M ${-bx} ${by - c} V ${by} H ${-bx + c}`} />
                  <path d={`M ${bx - c} ${by} H ${bx} V ${by - c}`} />
                </g>
                <circle
                  r="86"
                  fill="none"
                  stroke="#22D3EE"
                  strokeWidth="2"
                  className="animate-radar-expand"
                />
              </g>
            );
          }

          case 'patch_service': {
            if (!targetPos) return null;
            return (
              <g key={fx.id} transform={`translate(${targetPos.x}, ${targetPos.y})`}>
                <circle
                  r="96"
                  fill="none"
                  stroke="#10B981"
                  strokeWidth="2.8"
                  className="animate-radar-expand"
                />
                <g
                  transform={`translate(0, ${-hh - 8})`}
                  className="animate-float-up"
                  style={{ filter: 'drop-shadow(0 0 8px #10B981)' }}
                >
                  <path
                    d="M 0 -16 L 14 -10 V 1 C 14 10 7 15 0 18 C -7 15 -14 10 -14 1 V -10 Z"
                    fill="#06281D"
                    stroke="#34D399"
                    strokeWidth="2.2"
                  />
                  <path
                    d="M -5 1 L -1.5 4.5 L 6 -3.5"
                    fill="none"
                    stroke="#6EE7B7"
                    strokeWidth="2.4"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </g>
              </g>
            );
          }

          case 'revoke_credentials': {
            if (!targetPos) return null;
            return (
              <g
                key={fx.id}
                transform={`translate(${targetPos.x + hw - 24}, ${targetPos.y - hh + 2})`}
              >
                <circle
                  r="38"
                  fill="none"
                  stroke="#06B6D4"
                  strokeWidth="2.5"
                  className="animate-radar-expand"
                />
                <motion.g
                  initial={{ scale: 1.2, opacity: 1 }}
                  animate={{ scale: [1.2, 0.9, 0.3], opacity: [1, 1, 0] }}
                  transition={{ duration: 1.7 }}
                >
                  <circle cx="-4" cy="0" r="6" fill="none" stroke="#FB7185" strokeWidth="2.2" />
                  <line x1="2" y1="0" x2="14" y2="0" stroke="#FB7185" strokeWidth="2.2" />
                  <line
                    x1="-12"
                    y1="10"
                    x2="16"
                    y2="-10"
                    stroke="#22D3EE"
                    strokeWidth="3"
                    strokeLinecap="round"
                  />
                </motion.g>
              </g>
            );
          }

          case 'deploy_edr_rule': {
            if (!targetPos) return null;
            return (
              <g key={fx.id} transform={`translate(${targetPos.x}, ${targetPos.y})`}>
                {[0, 0.35].map((delay) => (
                  <motion.circle
                    key={delay}
                    fill="none"
                    stroke="#06B6D4"
                    strokeWidth="2.2"
                    initial={{ r: 24, opacity: 0.9 }}
                    animate={{ r: 120, opacity: 0 }}
                    transition={{ duration: 1.6, delay, ease: 'easeOut' }}
                  />
                ))}
              </g>
            );
          }

          case 'restore_host': {
            if (!targetPos) return null;
            return (
              <g key={fx.id} transform={`translate(${targetPos.x}, ${targetPos.y})`}>
                <circle
                  r="88"
                  fill="none"
                  stroke="#10B981"
                  strokeWidth="2.2"
                  className="animate-radar-expand"
                />
                <rect
                  x={-hw + 16}
                  y={hh - 10}
                  width={NODE_WIDTH - 32}
                  height="5"
                  rx="2.5"
                  fill="rgba(16,185,129,0.22)"
                />
                <motion.rect
                  x={-hw + 16}
                  y={hh - 10}
                  height="5"
                  rx="2.5"
                  fill="#34D399"
                  initial={{ width: 0 }}
                  animate={{ width: NODE_WIDTH - 32 }}
                  transition={{ duration: 1.8, ease: 'easeInOut' }}
                  style={{ filter: 'drop-shadow(0 0 6px #10B981)' }}
                />
              </g>
            );
          }

          case 'request_human_approval': {
            if (!targetPos) return null;
            return (
              <circle
                key={fx.id}
                cx={targetPos.x}
                cy={targetPos.y}
                r="82"
                fill="none"
                stroke="#F59E0B"
                strokeWidth="2.5"
                className="animate-radar-expand"
              />
            );
          }

          case 'crisis_injection': {
            const targets = fx.affectedNodeIds?.length
              ? fx.affectedNodeIds
              : fx.targetNodeId
                ? [fx.targetNodeId]
                : [];
            return (
              <g key={fx.id}>
                {targets.map((nid) => {
                  const p = positions[nid];
                  if (!p) return null;
                  return (
                    <g key={nid}>
                      <LightningBolt x={p.x} y={p.y} color="#F59E0B" />
                      <circle
                        cx={p.x}
                        cy={p.y}
                        r="112"
                        fill="none"
                        stroke="#F59E0B"
                        strokeWidth="3"
                        className="animate-radar-expand"
                      />
                    </g>
                  );
                })}
              </g>
            );
          }

          default:
            return null;
        }
      })}
    </g>
  );
}
