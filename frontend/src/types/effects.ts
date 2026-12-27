import type {
  ApprovalRequest,
  NetworkNode,
  ServerEvent,
  SIEMEvent,
  SimulationState,
  Team,
  ToolExecutionResult,
} from './simulation';

export type TacticalEffectKind =
  | 'scan_subnet'
  | 'probe_service'
  | 'harvest_credentials'
  | 'exploit_vulnerability'
  | 'lateral_move'
  | 'encrypt_node'
  | 'exfiltrate_data'
  | 'cover_tracks'
  | 'inspect_node_logs'
  | 'isolate_host'
  | 'patch_service'
  | 'revoke_credentials'
  | 'deploy_edr_rule'
  | 'restore_host'
  | 'request_human_approval'
  | 'crisis_injection';

export interface TacticalEffect {
  id: string;
  kind: TacticalEffectKind;
  team: Team;
  sourceNodeId?: string | null;
  targetNodeId?: string | null;
  affectedNodeIds?: string[];
  ok: boolean;
  createdAt: number;
  durationMs: number;
  label?: string;
}

export type NodeBubbleTone = 'danger' | 'warning' | 'info' | 'success';

export interface NodeToastBubble {
  id: string;
  nodeId: string;
  text: string;
  tone: NodeBubbleTone;
  createdAt: number;
  durationMs: number;
}

export interface TacticalCaption {
  id: string;
  tick: number;
  team: Team;
  text: string;
  tool?: string;
  targetNodeId?: string | null;
  ok: boolean;
  mitreTechniqueId?: string | null;
  thoughtId?: string | null;
  createdAt: number;
}

const KNOWN_TOOL_KINDS: ReadonlySet<TacticalEffectKind> = new Set([
  'scan_subnet',
  'probe_service',
  'harvest_credentials',
  'exploit_vulnerability',
  'lateral_move',
  'encrypt_node',
  'exfiltrate_data',
  'cover_tracks',
  'inspect_node_logs',
  'isolate_host',
  'patch_service',
  'revoke_credentials',
  'deploy_edr_rule',
  'restore_host',
  'request_human_approval',
]);

const EFFECT_DURATION_MS: Record<TacticalEffectKind, number> = {
  scan_subnet: 2400,
  probe_service: 1800,
  harvest_credentials: 2400,
  exploit_vulnerability: 2000,
  lateral_move: 1800,
  encrypt_node: 2600,
  exfiltrate_data: 3200,
  cover_tracks: 1800,
  inspect_node_logs: 2200,
  isolate_host: 2200,
  patch_service: 2200,
  revoke_credentials: 2200,
  deploy_edr_rule: 2200,
  restore_host: 2400,
  request_human_approval: 1800,
  crisis_injection: 2600,
};

export function normalizeToolKind(tool: string): TacticalEffectKind | null {
  if (tool === 'encrypt_data') return 'encrypt_node';
  if (tool === 'restore_backup') return 'restore_host';
  if (KNOWN_TOOL_KINDS.has(tool as TacticalEffectKind)) {
    return tool as TacticalEffectKind;
  }
  return null;
}

function asStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === 'string');
}

export function mapEventToEffects(
  event: ServerEvent,
  state: SimulationState | null,
): Omit<TacticalEffect, 'id' | 'createdAt'>[] {
  if (event.type === 'agent_action') {
    const action = event.data;
    const kind = normalizeToolKind(action.tool);
    if (!kind) return [];

    const args = action.args ?? {};
    const targetNodeId =
      action.target_node ??
      (typeof args.target_node === 'string'
        ? args.target_node
        : typeof args.node_id === 'string'
          ? args.node_id
          : null);

    const sourceNodeId =
      typeof args.source_node === 'string'
        ? args.source_node
        : kind === 'scan_subnet'
          ? targetNodeId
          : null;

    let affectedNodeIds: string[] | undefined;
    if (kind === 'scan_subnet') {
      const discovered = asStringArray(action.details?.discovered);
      const neighbors = asStringArray(action.details?.neighbors);
      const merged = Array.from(new Set([...discovered, ...neighbors]));
      if (merged.length > 0) {
        affectedNodeIds = merged;
      }
    }

    return [
      {
        kind,
        team: action.team,
        sourceNodeId,
        targetNodeId,
        affectedNodeIds,
        ok: action.ok,
        durationMs: EFFECT_DURATION_MS[kind],
        label: action.summary,
      },
    ];
  }

  if (event.type === 'siem_log' && event.data.source.startsWith('GameMaster')) {
    const targetNodeId = event.data.node_id;
    const affectedNodeIds = targetNodeId
      ? [targetNodeId]
      : state?.red_targets?.length
        ? [...state.red_targets]
        : undefined;

    return [
      {
        kind: 'crisis_injection',
        team: 'system',
        targetNodeId,
        affectedNodeIds,
        ok: true,
        durationMs: EFFECT_DURATION_MS.crisis_injection,
        label: event.data.message,
      },
    ];
  }

  return [];
}

function getActorPrefix(team: Team): string {
  switch (team) {
    case 'red':
      return 'Red Team';
    case 'blue':
      return 'Blue Team';
    case 'human':
      return 'Opérateur';
    default:
      return 'Système';
  }
}

function nodeLabel(nodes: Record<string, NetworkNode>, nodeId?: string | null): string {
  if (!nodeId) return 'réseau';
  return nodes[nodeId]?.label ?? nodeId;
}

export function formatActionCaption(
  action: ToolExecutionResult,
  nodes: Record<string, NetworkNode>,
): string {
  const actor = getActorPrefix(action.team);
  const args = action.args ?? {};
  const targetId =
    action.target_node ??
    (typeof args.target_node === 'string'
      ? args.target_node
      : typeof args.node_id === 'string'
        ? args.node_id
        : null);
  const sourceId = typeof args.source_node === 'string' ? args.source_node : null;
  const target = nodeLabel(nodes, targetId);
  const source = nodeLabel(nodes, sourceId);
  const kind = normalizeToolKind(action.tool);

  let phrase: string;
  switch (kind) {
    case 'scan_subnet':
      phrase = `Scan réseau depuis ${nodeLabel(nodes, sourceId ?? targetId)}`;
      break;
    case 'probe_service':
      phrase = `Sonde de services sur ${target}`;
      break;
    case 'harvest_credentials':
      phrase = `Vol d'identifiants sur ${target}`;
      break;
    case 'exploit_vulnerability':
      phrase = `Exploitation de faille sur ${target}`;
      break;
    case 'lateral_move':
      phrase = `Pivot latéral ${source} → ${target}`;
      break;
    case 'encrypt_node':
      phrase = `Chiffrement ransomware sur ${target}`;
      break;
    case 'exfiltrate_data':
      phrase = `Exfiltration de données depuis ${target}`;
      break;
    case 'cover_tracks':
      phrase = `Effacement des traces sur ${target}`;
      break;
    case 'inspect_node_logs':
      phrase = `Analyse forensique de ${target}`;
      break;
    case 'isolate_host':
      phrase = action.pending_approval_id
        ? `Demande d'isolation pour ${target}`
        : `Isolation réseau de ${target}`;
      break;
    case 'patch_service':
      phrase = `Correctif déployé sur ${target}`;
      break;
    case 'revoke_credentials':
      phrase = `Révocation d'identifiants sur ${target}`;
      break;
    case 'deploy_edr_rule':
      phrase = `Déploiement règle EDR sur ${target}`;
      break;
    case 'restore_host':
      phrase = `Restauration de ${target}`;
      break;
    case 'request_human_approval':
      phrase = `Demande de validation HITL sur ${target}`;
      break;
    default:
      phrase = action.summary;
      break;
  }

  const suffix = action.ok
    ? ''
    : action.team === 'red'
      ? ' (bloqué)'
      : ' (échec)';

  return `${actor} · ${phrase}${suffix}`;
}

export function formatCrisisCaption(
  siem: SIEMEvent,
  nodes: Record<string, NetworkNode>,
): string {
  const cleaned = siem.message.replace(/^CRISIS INJECTION:\s*/i, '').trim();
  if (siem.node_id) {
    const label = nodeLabel(nodes, siem.node_id);
    if (!cleaned.toLowerCase().includes(label.toLowerCase())) {
      return `⚡ Crise · ${cleaned} (${label})`;
    }
  }
  return `⚡ Crise · ${cleaned}`;
}

export function formatHitlPrompt(
  req: ApprovalRequest,
  nodes: Record<string, NetworkNode>,
): string {
  const target = nodeLabel(nodes, req.target_node);
  const kind = normalizeToolKind(req.tool);
  switch (kind) {
    case 'isolate_host':
      return `Isoler ${target} ?`;
    case 'restore_host':
      return `Restaurer ${target} ?`;
    case 'revoke_credentials':
      return `Révoquer ${target} ?`;
    case 'patch_service':
      return `Patcher ${target} ?`;
    case 'deploy_edr_rule':
      return `Règle EDR sur ${target} ?`;
    default:
      return `${req.tool} sur ${target} ?`;
  }
}

export function getShortScenarioLabel(scenarioId: string, scenarioName?: string): string {
  if (scenarioId === 'hospital-ransomware') return 'Hôpital';
  if (scenarioId === 'fintech-exfiltration') return 'Fintech';
  if (scenarioName) {
    const first = scenarioName.split('—')[0]?.trim();
    if (first) return first;
  }
  return scenarioId;
}

export function isHeuristicMode(
  adapterMode: 'websocket' | 'replay' | 'standalone',
  state: SimulationState | null,
  replayMeta: { provider: string } | null,
): boolean {
  if (adapterMode === 'replay') {
    return !replayMeta || replayMeta.provider === 'demo';
  }
  if (adapterMode === 'standalone') {
    return true;
  }
  return !state || state.mode === 'demo';
}

export function selectFocusNodeId(
  state: SimulationState | null,
  team: 'red' | 'blue',
): string | null {
  if (!state) return null;
  const nodes = Object.values(state.nodes);
  if (team === 'red') {
    const activeTarget = nodes.find(
      (n) => n.is_critical_target && n.discovered_by_red && n.status !== 'encrypted',
    );
    if (activeTarget) return activeTarget.id;
    const compromised = nodes.find((n) => n.status === 'compromised');
    if (compromised) return compromised.id;
    const scanned = nodes.find((n) => n.status === 'scanned');
    if (scanned) return scanned.id;
    return state.red_targets[0] ?? null;
  }
  const detected = nodes.find((n) => n.compromise_detected_by_blue && n.status === 'compromised');
  if (detected) return detected.id;
  const encrypted = nodes.find((n) => n.status === 'encrypted');
  if (encrypted) return encrypted.id;
  const pending = state.pending_approvals.find((r) => r.status === 'pending' && r.target_node);
  if (pending?.target_node) return pending.target_node;
  const critical = nodes.find((n) => n.is_critical_target);
  return critical?.id ?? null;
}

export function mapEventToNodeBubbles(
  event: ServerEvent,
  state: SimulationState | null,
): Omit<NodeToastBubble, 'id' | 'createdAt'>[] {
  const durationMs = 4000;

  if (event.type === 'agent_action') {
    const action = event.data;
    const kind = normalizeToolKind(action.tool);
    if (!kind) return [];

    const args = action.args ?? {};
    const targetNodeId =
      action.target_node ??
      (typeof args.target_node === 'string'
        ? args.target_node
        : typeof args.node_id === 'string'
          ? args.node_id
          : null);
    const sourceNodeId =
      typeof args.source_node === 'string'
        ? args.source_node
        : kind === 'scan_subnet'
          ? targetNodeId
          : null;

    switch (kind) {
      case 'scan_subnet': {
        const discovered = asStringArray(action.details?.discovered);
        const targets = discovered.length > 0 ? discovered : sourceNodeId ? [sourceNodeId] : [];
        return targets.map((nodeId) => ({
          nodeId,
          text: '📡 Scan détecté',
          tone: 'warning' as const,
          durationMs,
        }));
      }
      case 'probe_service':
        return targetNodeId
          ? [{ nodeId: targetNodeId, text: '📡 Scan détecté', tone: 'warning', durationMs }]
          : [];
      case 'harvest_credentials':
        return action.ok && targetNodeId
          ? [{ nodeId: targetNodeId, text: '🔓 Identifiants volés', tone: 'danger', durationMs }]
          : [];
      case 'exploit_vulnerability':
        return targetNodeId
          ? [
              {
                nodeId: targetNodeId,
                text: action.ok ? '⚠️ Faille exploitée !' : '🛡️ Exploit bloqué',
                tone: action.ok ? 'danger' : 'info',
                durationMs,
              },
            ]
          : [];
      case 'lateral_move':
        return targetNodeId
          ? [
              {
                nodeId: targetNodeId,
                text: action.ok ? '⚠️ Pivot latéral !' : '🛡️ Pivot bloqué',
                tone: action.ok ? 'danger' : 'info',
                durationMs,
              },
            ]
          : [];
      case 'encrypt_node':
        return action.ok && targetNodeId
          ? [{ nodeId: targetNodeId, text: '🔒 Données chiffrées !', tone: 'danger', durationMs }]
          : [];
      case 'exfiltrate_data':
        return action.ok && targetNodeId
          ? [{ nodeId: targetNodeId, text: '🚨 Exfiltration !', tone: 'danger', durationMs }]
          : [];
      case 'inspect_node_logs': {
        if (!action.ok || !targetNodeId) return [];
        const revealed = action.details?.revealed_compromise === true;
        const status = action.details?.status;
        const intrusion = revealed || status === 'compromised' || status === 'encrypted';
        return [
          {
            nodeId: targetNodeId,
            text: intrusion ? '🔍 Intrusion trouvée !' : '✓ Ras / Sain',
            tone: intrusion ? 'danger' : 'success',
            durationMs,
          },
        ];
      }
      case 'isolate_host':
        return action.ok && !action.pending_approval_id && targetNodeId
          ? [{ nodeId: targetNodeId, text: '🛡️ Isolé', tone: 'info', durationMs }]
          : [];
      case 'deploy_edr_rule':
        return action.ok && targetNodeId
          ? [{ nodeId: targetNodeId, text: '🛡️ Règle EDR', tone: 'info', durationMs }]
          : [];
      case 'patch_service':
        return action.ok && targetNodeId
          ? [{ nodeId: targetNodeId, text: '✅ Patché', tone: 'success', durationMs }]
          : [];
      case 'revoke_credentials':
        return action.ok && targetNodeId
          ? [{ nodeId: targetNodeId, text: '🔑 Accès révoqués', tone: 'info', durationMs }]
          : [];
      case 'restore_host':
        return action.ok && targetNodeId
          ? [{ nodeId: targetNodeId, text: '✅ Restauré', tone: 'success', durationMs }]
          : [];
      default:
        return [];
    }
  }

  if (event.type === 'siem_log' && event.data.source.startsWith('GameMaster')) {
    const nodeId = event.data.node_id ?? state?.red_targets?.[0] ?? null;
    if (!nodeId) return [];
    return [{ nodeId, text: '⚡ Crise injectée !', tone: 'warning', durationMs }];
  }

  return [];
}
