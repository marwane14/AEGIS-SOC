import type { CSSProperties } from 'react';
import type { NetworkNode, Zone } from '../types/simulation';

export const SVG_WIDTH = 1600;
export const SVG_HEIGHT = 900;
export const NODE_WIDTH = 228;
export const NODE_HEIGHT = 84;

export interface ZoneBox {
  x: number;
  y: number;
  width: number;
  height: number;
  centerX: number;
  label: string;
  subtitle: string;
  fill: string;
  stroke: string;
  text: string;
}

export const ZONE_BOXES: Record<Zone, ZoneBox> = {
  dmz: {
    x: 84,
    y: 88,
    width: 416,
    height: 604,
    centerX: 292,
    label: 'ZONE DMZ',
    subtitle: 'Périmètre exposé',
    fill: 'rgba(6, 182, 212, 0.025)',
    stroke: 'rgba(6, 182, 212, 0.18)',
    text: '#67E8F9',
  },
  internal: {
    x: 592,
    y: 88,
    width: 416,
    height: 604,
    centerX: 800,
    label: 'ZONE INTERNAL',
    subtitle: 'Postes & Identité',
    fill: 'rgba(245, 158, 11, 0.022)',
    stroke: 'rgba(245, 158, 11, 0.18)',
    text: '#FCD34D',
  },
  restricted: {
    x: 1100,
    y: 88,
    width: 416,
    height: 604,
    centerX: 1308,
    label: 'ZONE RESTRICTED',
    subtitle: 'Actifs critiques',
    fill: 'rgba(244, 63, 94, 0.028)',
    stroke: 'rgba(244, 63, 94, 0.2)',
    text: '#FDA4AF',
  },
};

export interface NodePosition {
  x: number;
  y: number;
  zoneIndex: number;
  zoneCount: number;
}

export function computeZoneLayout(nodes: NetworkNode[]): Record<string, NodePosition> {
  const byZone: Record<Zone, NetworkNode[]> = {
    dmz: [],
    internal: [],
    restricted: [],
  };
  for (const node of nodes) {
    byZone[node.zone].push(node);
  }

  const positions: Record<string, NodePosition> = {};
  const topY = 212;
  const bottomY = 602;

  for (const zone of ['dmz', 'internal', 'restricted'] as Zone[]) {
    const list = byZone[zone];
    const centerX = ZONE_BOXES[zone].centerX;
    const count = list.length;

    if (count === 1) {
      positions[list[0].id] = { x: centerX, y: 407, zoneIndex: 0, zoneCount: 1 };
    } else if (count === 2) {
      positions[list[0].id] = { x: centerX, y: 300, zoneIndex: 0, zoneCount: 2 };
      positions[list[1].id] = { x: centerX, y: 514, zoneIndex: 1, zoneCount: 2 };
    } else if (count >= 3) {
      const span = bottomY - topY;
      list.forEach((node, idx) => {
        const y = topY + (span * idx) / (count - 1);
        const staggerX = idx % 2 === 0 ? -24 : 24;
        positions[node.id] = {
          x: centerX + staggerX,
          y,
          zoneIndex: idx,
          zoneCount: count,
        };
      });
    }
  }

  return positions;
}

export interface LinkGeometry {
  pathD: string;
  midpoint: { x: number; y: number };
  samplePoint: (t: number) => { x: number; y: number };
}

function evalQuadratic(
  p0: { x: number; y: number },
  p1: { x: number; y: number },
  p2: { x: number; y: number },
  t: number,
): { x: number; y: number } {
  const mt = 1 - t;
  return {
    x: mt * mt * p0.x + 2 * mt * t * p1.x + t * t * p2.x,
    y: mt * mt * p0.y + 2 * mt * t * p1.y + t * t * p2.y,
  };
}

function evalCubic(
  p0: { x: number; y: number },
  p1: { x: number; y: number },
  p2: { x: number; y: number },
  p3: { x: number; y: number },
  t: number,
): { x: number; y: number } {
  const mt = 1 - t;
  const mt2 = mt * mt;
  const t2 = t * t;
  return {
    x: mt2 * mt * p0.x + 3 * mt2 * t * p1.x + 3 * mt * t2 * p2.x + t2 * t * p3.x,
    y: mt2 * mt * p0.y + 3 * mt2 * t * p1.y + 3 * mt * t2 * p2.y + t2 * t * p3.y,
  };
}

export function computeLinkGeometry(
  p1: NodePosition,
  p2: NodePosition,
  srcZone: Zone,
  dstZone: Zone,
): LinkGeometry {
  if (srcZone === dstZone) {
    const gap = Math.abs(p1.zoneIndex - p2.zoneIndex);
    if (gap > 1) {
      const offset = srcZone === 'dmz' ? -125 : srcZone === 'restricted' ? 125 : 120;
      const ctrl = { x: (p1.x + p2.x) / 2 + offset, y: (p1.y + p2.y) / 2 };
      const samplePoint = (t: number) => evalQuadratic(p1, ctrl, p2, t);
      return {
        pathD: `M ${p1.x} ${p1.y} Q ${ctrl.x} ${ctrl.y} ${p2.x} ${p2.y}`,
        midpoint: samplePoint(0.5),
        samplePoint,
      };
    }
    const ctrl = {
      x: (p1.x + p2.x) / 2 + (srcZone === 'dmz' ? -22 : 22),
      y: (p1.y + p2.y) / 2,
    };
    const samplePoint = (t: number) => evalQuadratic(p1, ctrl, p2, t);
    return {
      pathD: `M ${p1.x} ${p1.y} Q ${ctrl.x} ${ctrl.y} ${p2.x} ${p2.y}`,
      midpoint: samplePoint(0.5),
      samplePoint,
    };
  }

  const midX = (p1.x + p2.x) / 2;
  const c1 = { x: midX, y: p1.y };
  const c2 = { x: midX, y: p2.y };
  const samplePoint = (t: number) => evalCubic(p1, c1, c2, p2, t);

  return {
    pathD: `M ${p1.x} ${p1.y} C ${c1.x} ${c1.y}, ${c2.x} ${c2.y}, ${p2.x} ${p2.y}`,
    midpoint: samplePoint(0.5),
    samplePoint,
  };
}

export function computeExfiltrationPath(pos: NodePosition): {
  pathD: string;
  exitX: number;
  exitY: number;
  samplePoint: (t: number) => { x: number; y: number };
} {
  const start = { x: pos.x + NODE_WIDTH / 2 - 4, y: pos.y };
  const exitX = 1564;
  const exitY = pos.y;
  const c1 = { x: start.x + 85, y: pos.y - 36 };
  const c2 = { x: exitX - 65, y: pos.y + 24 };
  const end = { x: exitX, y: exitY };
  return {
    pathD: `M ${start.x} ${start.y} C ${c1.x} ${c1.y}, ${c2.x} ${c2.y}, ${end.x} ${end.y}`,
    exitX,
    exitY,
    samplePoint: (t: number) => evalCubic(start, c1, c2, end, t),
  };
}

export function computeInspectorPlacement(
  pos: NodePosition,
  zone: Zone,
): { side: 'left' | 'right'; style: CSSProperties } {
  const topPct = Math.min(50, Math.max(13, (pos.y / SVG_HEIGHT) * 100 - 16));
  if (zone === 'restricted') {
    const rightPct = ((SVG_WIDTH - (pos.x - NODE_WIDTH / 2 - 18)) / SVG_WIDTH) * 100;
    return {
      side: 'left',
      style: {
        right: `${Math.max(2, rightPct).toFixed(2)}%`,
        top: `${topPct.toFixed(2)}%`,
      },
    };
  }
  const leftPct = ((pos.x + NODE_WIDTH / 2 + 18) / SVG_WIDTH) * 100;
  return {
    side: 'right',
    style: {
      left: `${Math.max(2, leftPct).toFixed(2)}%`,
      top: `${topPct.toFixed(2)}%`,
    },
  };
}

export function computeHitlAnchor(pos: NodePosition): { leftPct: number; topPct: number } {
  return {
    leftPct: (pos.x / SVG_WIDTH) * 100,
    topPct: ((pos.y - NODE_HEIGHT / 2 - 14) / SVG_HEIGHT) * 100,
  };
}
