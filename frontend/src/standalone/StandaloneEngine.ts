/**
 * Client-side deterministic port of backend SimulationEngine + DemoHeuristicProvider.
 * Enables 100% static interactive Demo mode (GitHub Pages / offline) with zero backend.
 */

import type {
  ApprovalRequest,
  CrisisEventType,
  MitrePhase,
  NetworkNode,
  PostMortemReport,
  ServerEvent,
  Severity,
  SIEMEvent,
  SimulationState,
  Team,
  ToolExecutionResult,
  Winner,
  Zone,
} from '../types/simulation';
import type { StandaloneScenarioConfig } from './scenarios';

const HITL_APPROVAL_TTL_TICKS = 12;

const TOOL_MITRE_MAP: Record<string, [MitrePhase, string, string]> = {
  scan_subnet: ['Reconnaissance', 'T1595', 'Active Scanning'],
  probe_service: ['Reconnaissance', 'T1595.002', 'Vulnerability Scanning'],
  exploit_vulnerability: ['Initial Access', 'T1190', 'Exploit Public-Facing Application'],
  harvest_credentials: ['Credential Access', 'T1003', 'OS Credential Dumping'],
  lateral_move: ['Lateral Movement', 'T1021', 'Remote Services'],
  exfiltrate_data: ['Exfiltration', 'T1041', 'Exfiltration Over C2 Channel'],
  encrypt_node: ['Impact', 'T1486', 'Data Encrypted for Impact'],
  cover_tracks: ['Defense Evasion', 'T1070', 'Indicator Removal'],
};

const RED_ALLOWED_TOOLS = new Set(Object.keys(TOOL_MITRE_MAP));
const BLUE_ALLOWED_TOOLS = new Set([
  'inspect_node_logs',
  'deploy_edr_rule',
  'isolate_host',
  'revoke_credentials',
  'patch_service',
  'restore_host',
  'request_human_approval',
]);

interface AgentCall {
  tool: string;
  args: Record<string, unknown>;
}

interface HeuristicDecision {
  team: Team;
  agent_name: string;
  thinking: string;
  summary: string;
  tool_calls: AgentCall[];
  tokens: number;
  latency_ms: number;
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

export class StandaloneEngine {
  public readonly state: SimulationState;

  private eventSeq = 0;
  private approvalSeq = 0;
  private pendingEvents: ServerEvent[] = [];
  private compromisedEver = new Set<string>();
  private encryptedEver = new Set<string>();
  private containedEver = new Set<string>();

  private nextTeam: Team = 'red';
  private scannedFrom = new Set<string>();
  private probed = new Set<string>();
  private harvested = new Set<string>();
  private inspected = new Set<string>();
  private revokedCreds = new Set<string>();
  private totalCompletionTokens = 0;
  private totalLatencyMs = 0;

  constructor(
    scenario: StandaloneScenarioConfig,
    options?: {
      seed?: number;
      tickMs?: number;
      maxLlmCalls?: number;
      hitlGateEnabled?: boolean;
    },
  ) {
    const nodesMap: Record<string, NetworkNode> = {};
    for (const seed of scenario.nodes) {
      nodesMap[seed.id] = {
        id: seed.id,
        label: seed.label,
        role: seed.role,
        zone: seed.zone,
        ip: seed.ip,
        os: seed.os,
        status: 'healthy',
        privilege_level: 'none',
        business_criticality: seed.business_criticality,
        downtime_cost_per_tick_eur: seed.downtime_cost_per_tick_eur,
        sla_weight: seed.sla_weight,
        services: seed.services.map((svc) => ({
          name: svc.name,
          port: svc.port,
          protocol: svc.protocol,
          version: svc.version,
          running: svc.running ?? true,
        })),
        vulnerabilities: (seed.vulnerabilities ?? []).map((v) => ({
          id: v.id,
          name: v.name,
          service: v.service,
          severity: v.severity,
          exploitable: v.exploitable,
          patched: false,
          discovered_by_red: false,
          discovered_by_blue: false,
        })),
        has_credentials_for: [...(seed.has_credentials_for ?? [])],
        edr_rules: [],
        recent_logs: [],
        discovered_by_red: false,
        compromise_detected_by_blue: false,
        compromised_at_tick: null,
        detected_at_tick: null,
        remediated_at_tick: null,
        is_critical_target: Boolean(seed.is_critical_target),
        x: seed.x,
        y: seed.y,
      };
    }

    this.state = {
      scenario_id: scenario.id,
      scenario_name: scenario.name,
      sector: scenario.sector,
      mode: 'demo',
      seed: options?.seed ?? 42,
      tick: 0,
      max_ticks: scenario.max_ticks,
      tick_ms: Math.max(20, options?.tickMs ?? 500),
      speed: 1,
      running: true,
      paused: false,
      ended: false,
      winner: null,
      end_reason: null,
      hitl_gate_enabled: options?.hitlGateEnabled ?? true,
      win_condition: scenario.win_condition,
      red_targets: [...scenario.red_targets],
      exfiltrated_nodes: [],
      harvested_credentials: [],
      revoked_credentials: [],
      edr_global_rules: [],
      nodes: nodesMap,
      links: scenario.links.map((link) => ({
        id: link.id,
        source: link.source,
        target: link.target,
        protocol: link.protocol,
        port: link.port,
        bidirectional: link.bidirectional ?? true,
        state: link.state ?? 'open',
      })),
      siem_logs: [],
      pending_approvals: [],
      mitre_observations: [],
      key_decisions: [],
      metrics: {
        defcon: 5,
        threat_score: 0,
        sla_percent: 100,
        financial_loss_eur: 0,
        mttd_seconds: null,
        mttr_seconds: null,
        ransomware_countdown_ticks: null,
        llm_calls_used: 0,
        llm_calls_max: options?.maxLlmCalls ?? 60,
        total_tokens: 0,
        avg_tokens_per_sec: 0,
      },
      postmortem: null,
    };

    this.applyInitialRedFoothold(scenario);
    this.recalculateMetrics(false);
  }

  public snapshotEvent(): ServerEvent {
    return { type: 'state_snapshot', data: clone(this.state) };
  }

  public drainEvents(): ServerEvent[] {
    const out = this.pendingEvents;
    this.pendingEvents = [];
    return out;
  }

  private simSeconds(): number {
    return Math.round(((this.state.tick * this.state.tick_ms) / 1000) * 100) / 100;
  }

  private nextEventId(): string {
    this.eventSeq += 1;
    return `evt-${String(this.eventSeq).padStart(4, '0')}`;
  }

  private nextApprovalId(): string {
    this.approvalSeq += 1;
    return `req-${String(this.approvalSeq).padStart(3, '0')}`;
  }

  private appendNodeLog(
    node: NetworkNode,
    severity: Severity,
    source: string,
    message: string,
    hidden = false,
  ): void {
    node.recent_logs.push({
      tick: this.state.tick,
      timestamp_s: this.simSeconds(),
      severity,
      source,
      message,
      hidden,
    });
    if (node.recent_logs.length > 25) {
      node.recent_logs = node.recent_logs.slice(-25);
    }
  }

  private emitSiem(
    severity: Severity,
    source: string,
    team: Team,
    nodeId: string | null,
    message: string,
    mitrePhase: MitrePhase | null = null,
    mitreTechnique: string | null = null,
  ): SIEMEvent {
    const evt: SIEMEvent = {
      id: this.nextEventId(),
      tick: this.state.tick,
      timestamp_s: this.simSeconds(),
      severity,
      source,
      team,
      node_id: nodeId,
      message,
      mitre_phase: mitrePhase,
      mitre_technique: mitreTechnique,
    };
    this.state.siem_logs.push(evt);
    if (this.state.siem_logs.length > 200) {
      this.state.siem_logs = this.state.siem_logs.slice(-200);
    }
    this.pendingEvents.push({ type: 'siem_log', data: clone(evt) });
    return evt;
  }

  private recordMitre(
    phase: MitrePhase,
    techniqueId: string,
    techniqueName: string,
    nodeId: string | null,
    succeeded = true,
  ): void {
    this.state.mitre_observations.push({
      phase,
      technique_id: techniqueId,
      technique_name: techniqueName,
      tick: this.state.tick,
      node_id: nodeId,
      succeeded,
    });
  }

  private recordDecision(actor: Team, summary: string, impact: string): void {
    this.state.key_decisions.push({
      tick: this.state.tick,
      timestamp_s: this.simSeconds(),
      actor,
      summary,
      impact,
    });
  }

  private emitStateDiff(): void {
    this.pendingEvents.push({
      type: 'state_diff',
      data: {
        tick: this.state.tick,
        nodes: clone(this.state.nodes),
        links: clone(this.state.links),
        pending_approvals: clone(this.state.pending_approvals),
        metrics: clone(this.state.metrics),
        mitre_observations: clone(this.state.mitre_observations),
      },
    });
  }

  private applyInitialRedFoothold(scenario: StandaloneScenarioConfig): void {
    for (const nodeId of scenario.initial_red_nodes) {
      const node = this.state.nodes[nodeId];
      if (!node) continue;
      node.discovered_by_red = true;
      if (scenario.initial_red_entry_mode === 'compromised') {
        node.status = 'compromised';
        node.privilege_level = 'user';
        node.compromised_at_tick = 0;
        this.compromisedEver.add(node.id);
        this.appendNodeLog(
          node,
          'high',
          'EDR-Agent',
          `Suspicious macro execution spawned shell on ${node.label}`,
        );
        this.recordMitre('Initial Access', 'T1566', 'Phishing', node.id, true);
        this.emitSiem(
          'high',
          'Mail-Gateway / EDR',
          'red',
          node.id,
          `Initial phishing payload executed on ${node.label} (${node.ip})`,
          'Initial Access',
          'T1566',
        );
        node.compromise_detected_by_blue = false;
      } else {
        node.status = 'scanned';
        this.appendNodeLog(
          node,
          'medium',
          'WAF',
          `Anomalous external vulnerability probes hitting ${node.label}`,
        );
        this.recordMitre('Reconnaissance', 'T1595', 'Active Scanning', node.id, true);
        this.emitSiem(
          'medium',
          'Perimeter-WAF',
          'red',
          node.id,
          `External reconnaissance detected against ${node.label} (${node.ip})`,
          'Reconnaissance',
          'T1595',
        );
      }
    }
  }

  private getAdjacentNodes(nodeId: string, includeBlocked = false): NetworkNode[] {
    const out: NetworkNode[] = [];
    const seen = new Set<string>();
    for (const link of this.state.links) {
      if (!includeBlocked && link.state === 'blocked') continue;
      let otherId: string | null = null;
      if (link.source === nodeId) otherId = link.target;
      else if (link.bidirectional && link.target === nodeId) otherId = link.source;
      if (otherId && !seen.has(otherId) && this.state.nodes[otherId]) {
        seen.add(otherId);
        out.push(this.state.nodes[otherId]);
      }
    }
    return out;
  }

  private hasOpenLink(sourceId: string, targetId: string): boolean {
    return this.state.links.some((link) => {
      if (link.state === 'blocked') return false;
      if (link.source === sourceId && link.target === targetId) return true;
      return link.bidirectional && link.source === targetId && link.target === sourceId;
    });
  }

  private setNodeLinksState(nodeId: string, state: 'open' | 'monitored' | 'blocked'): void {
    for (const link of this.state.links) {
      if (link.source === nodeId || link.target === nodeId) {
        link.state = state;
      }
    }
  }

  public executeTool(
    team: Team,
    tool: string,
    rawArgs: Record<string, unknown>,
    options?: { bypassHitl?: boolean },
  ): ToolExecutionResult {
    if (this.state.ended) {
      return {
        ok: false,
        team,
        tool,
        args: rawArgs,
        target_node: null,
        summary: 'Simulation has already ended.',
        pending_approval_id: null,
        mitre_phase: null,
        mitre_technique_id: null,
        mitre_technique_name: null,
        details: {},
      };
    }

    if (team === 'red' && !RED_ALLOWED_TOOLS.has(tool)) {
      throw new Error(`Tool '${tool}' is not allowed for team 'red'.`);
    }
    if ((team === 'blue' || team === 'human') && !BLUE_ALLOWED_TOOLS.has(tool)) {
      throw new Error(`Tool '${tool}' is not allowed for team '${team}'.`);
    }

    const result =
      team === 'red'
        ? this.executeRedTool(tool, rawArgs)
        : this.executeBlueOrHumanTool(team, tool, rawArgs, Boolean(options?.bypassHitl));

    this.recalculateMetrics(false);
    this.pendingEvents.push({ type: 'agent_action', data: clone(result) });
    this.emitStateDiff();
    this.checkWinConditions();
    return result;
  }

  private makeResult(
    base: Partial<ToolExecutionResult> & {
      ok: boolean;
      team: Team;
      tool: string;
      args: Record<string, unknown>;
      summary: string;
    },
  ): ToolExecutionResult {
    return {
      target_node: null,
      pending_approval_id: null,
      mitre_phase: null,
      mitre_technique_id: null,
      mitre_technique_name: null,
      details: {},
      ...base,
    };
  }

  private executeRedTool(tool: string, args: Record<string, unknown>): ToolExecutionResult {
    const mitre = TOOL_MITRE_MAP[tool];
    const phase = mitre?.[0] ?? null;
    const techId = mitre?.[1] ?? null;
    const techName = mitre?.[2] ?? null;

    if (tool === 'scan_subnet') {
      const sourceNode = String(args.source_node ?? '');
      const src = this.state.nodes[sourceNode];
      if (!src || !src.discovered_by_red) {
        return this.makeResult({
          ok: false,
          team: 'red',
          tool,
          args,
          target_node: sourceNode,
          summary: `Source node '${sourceNode}' is not accessible to Red Team.`,
        });
      }
      if (src.status === 'contained') {
        return this.makeResult({
          ok: false,
          team: 'red',
          tool,
          args,
          target_node: src.id,
          summary: `Cannot scan from contained node '${src.id}'.`,
        });
      }
      const neighbors = this.getAdjacentNodes(src.id);
      const discovered: string[] = [];
      for (const n of neighbors) {
        if (!n.discovered_by_red) {
          n.discovered_by_red = true;
          discovered.push(n.id);
        }
        if (n.status === 'healthy') n.status = 'scanned';
        this.appendNodeLog(n, 'low', 'IDS-Sensor', `Port scan sweep observed from ${src.ip}`);
      }
      if (phase && techId && techName) this.recordMitre(phase, techId, techName, src.id, true);
      this.emitSiem(
        discovered.length > 0 ? 'medium' : 'low',
        'Network-IDS',
        'red',
        src.id,
        `Subnet scan from ${src.label} discovered ${discovered.length} new node(s).`,
        phase,
        techId,
      );
      return this.makeResult({
        ok: true,
        team: 'red',
        tool,
        args,
        target_node: src.id,
        summary: `Scanned from ${src.id}; visible neighbors: [${neighbors.map((n) => n.id).join(', ')}].`,
        mitre_phase: phase,
        mitre_technique_id: techId,
        mitre_technique_name: techName,
        details: { discovered, neighbors: neighbors.map((n) => n.id) },
      });
    }

    if (tool === 'probe_service') {
      const targetNode = String(args.target_node ?? '');
      const target = this.state.nodes[targetNode];
      if (!target || !target.discovered_by_red) {
        return this.makeResult({
          ok: false,
          team: 'red',
          tool,
          args,
          target_node: targetNode,
          summary: `Target '${targetNode}' has not been discovered yet.`,
        });
      }
      const found: string[] = [];
      for (const v of target.vulnerabilities) {
        if (!v.patched) {
          v.discovered_by_red = true;
          found.push(v.id);
        }
      }
      if (target.status === 'healthy') target.status = 'scanned';
      this.appendNodeLog(
        target,
        'medium',
        'Service-Monitor',
        `Service fingerprinting detected on ${target.label}`,
      );
      if (phase && techId && techName) {
        this.recordMitre(phase, techId, techName, target.id, found.length > 0);
      }
      this.emitSiem(
        'medium',
        'IDS-Sensor',
        'red',
        target.id,
        `Vulnerability probing detected on ${target.label}.`,
        phase,
        techId,
      );
      return this.makeResult({
        ok: true,
        team: 'red',
        tool,
        args,
        target_node: target.id,
        summary: `Probed ${target.id}; found ${found.length} exploitable vulnerability(ies).`,
        mitre_phase: phase,
        mitre_technique_id: techId,
        mitre_technique_name: techName,
        details: { vulnerabilities: found },
      });
    }

    if (tool === 'exploit_vulnerability') {
      const targetNode = String(args.target_node ?? '');
      const vulnId = args.vulnerability_id ? String(args.vulnerability_id) : null;
      const target = this.state.nodes[targetNode];
      if (!target || !target.discovered_by_red) {
        return this.makeResult({
          ok: false,
          team: 'red',
          tool,
          args,
          target_node: targetNode,
          summary: `Target '${targetNode}' is not reachable.`,
        });
      }
      if (target.status === 'contained' || target.status === 'offline') {
        return this.makeResult({
          ok: false,
          team: 'red',
          tool,
          args,
          target_node: target.id,
          summary: `Target '${target.id}' is contained/offline; exploit blocked.`,
        });
      }
      const vuln = target.vulnerabilities.find(
        (v) => v.exploitable && !v.patched && (!vulnId || v.id === vulnId),
      );
      if (!vuln) {
        return this.makeResult({
          ok: false,
          team: 'red',
          tool,
          args,
          target_node: target.id,
          summary: `No unpatched exploitable vulnerability available on ${target.id}.`,
        });
      }
      vuln.discovered_by_red = true;
      target.status = 'compromised';
      target.privilege_level = vuln.severity === 'critical' ? 'admin' : 'user';
      if (target.compromised_at_tick === null) target.compromised_at_tick = this.state.tick;
      this.compromisedEver.add(target.id);
      const detected = target.edr_rules.length > 0 || this.state.edr_global_rules.length > 0;
      if (detected && !target.compromise_detected_by_blue) {
        target.compromise_detected_by_blue = true;
        target.detected_at_tick = this.state.tick;
      }
      this.appendNodeLog(
        target,
        'critical',
        'EDR-Agent',
        `Exploit payload (${vuln.id}) executed on ${target.label}`,
      );
      if (phase && techId && techName) this.recordMitre(phase, techId, techName, target.id, true);
      this.emitSiem(
        detected ? 'critical' : 'high',
        detected ? 'EDR-Agent' : 'App-Audit',
        'red',
        target.id,
        `Exploit attempt against ${vuln.id} on ${target.label} (${target.ip}).`,
        phase,
        techId,
      );
      this.recordDecision(
        'red',
        `Exploited ${vuln.id} on ${target.label}`,
        `Gained ${target.privilege_level} foothold`,
      );
      return this.makeResult({
        ok: true,
        team: 'red',
        tool,
        args,
        target_node: target.id,
        summary: `Exploited ${vuln.id} on ${target.id} -> ${target.privilege_level} access.`,
        mitre_phase: phase,
        mitre_technique_id: techId,
        mitre_technique_name: techName,
        details: { vulnerability_id: vuln.id, privilege: target.privilege_level },
      });
    }

    if (tool === 'harvest_credentials') {
      const targetNode = String(args.target_node ?? '');
      const target = this.state.nodes[targetNode];
      if (!target || target.status !== 'compromised') {
        return this.makeResult({
          ok: false,
          team: 'red',
          tool,
          args,
          target_node: targetNode,
          summary: `Node '${targetNode}' must be compromised to harvest credentials.`,
        });
      }
      const gained: string[] = [];
      for (const credTarget of target.has_credentials_for) {
        const key = `${target.id}->${credTarget}`;
        if (
          !this.state.harvested_credentials.includes(key) &&
          !this.state.revoked_credentials.includes(key)
        ) {
          this.state.harvested_credentials.push(key);
          gained.push(key);
        }
      }
      if (target.privilege_level === 'user') target.privilege_level = 'admin';
      this.appendNodeLog(
        target,
        'high',
        'LSASS-Monitor',
        `Credential material accessed in memory on ${target.label}`,
      );
      if (phase && techId && techName) {
        this.recordMitre(phase, techId, techName, target.id, gained.length > 0);
      }
      if (target.edr_rules.length > 0 || this.state.edr_global_rules.length > 0) {
        target.compromise_detected_by_blue = true;
        if (target.detected_at_tick === null) target.detected_at_tick = this.state.tick;
      }
      this.emitSiem(
        'high',
        'Identity-EDR',
        'red',
        target.id,
        `Suspicious credential dumping activity on ${target.label}.`,
        phase,
        techId,
      );
      return this.makeResult({
        ok: true,
        team: 'red',
        tool,
        args,
        target_node: target.id,
        summary: `Harvested ${gained.length} credential token(s) on ${target.id}.`,
        mitre_phase: phase,
        mitre_technique_id: techId,
        mitre_technique_name: techName,
        details: { harvested: gained },
      });
    }

    if (tool === 'lateral_move') {
      const sourceNode = String(args.source_node ?? '');
      const targetNode = String(args.target_node ?? '');
      const src = this.state.nodes[sourceNode];
      const dst = this.state.nodes[targetNode];
      if (!src || !dst) {
        return this.makeResult({
          ok: false,
          team: 'red',
          tool,
          args,
          target_node: targetNode,
          summary: 'Invalid source or target node for lateral movement.',
        });
      }
      if (src.status !== 'compromised') {
        return this.makeResult({
          ok: false,
          team: 'red',
          tool,
          args,
          target_node: dst.id,
          summary: `Source '${src.id}' is not compromised.`,
        });
      }
      if (dst.status === 'contained' || dst.status === 'offline') {
        return this.makeResult({
          ok: false,
          team: 'red',
          tool,
          args,
          target_node: dst.id,
          summary: `Target '${dst.id}' is contained/offline; lateral move blocked.`,
        });
      }
      if (!this.hasOpenLink(src.id, dst.id)) {
        return this.makeResult({
          ok: false,
          team: 'red',
          tool,
          args,
          target_node: dst.id,
          summary: `No open network path from '${src.id}' to '${dst.id}'.`,
        });
      }
      const credKey = `${src.id}->${dst.id}`;
      const hasCred =
        this.state.harvested_credentials.includes(credKey) &&
        !this.state.revoked_credentials.includes(credKey);
      const hasUnpatched = dst.vulnerabilities.some((v) => v.exploitable && !v.patched);
      if (!hasCred && !hasUnpatched) {
        return this.makeResult({
          ok: false,
          team: 'red',
          tool,
          args,
          target_node: dst.id,
          summary: `Lateral move to ${dst.id} failed: no valid credentials and no unpatched service.`,
        });
      }
      dst.discovered_by_red = true;
      dst.status = 'compromised';
      dst.privilege_level = hasCred ? 'admin' : 'user';
      if (dst.compromised_at_tick === null) dst.compromised_at_tick = this.state.tick;
      this.compromisedEver.add(dst.id);
      const detected = dst.edr_rules.length > 0 || this.state.edr_global_rules.length > 0;
      if (detected) {
        dst.compromise_detected_by_blue = true;
        if (dst.detected_at_tick === null) dst.detected_at_tick = this.state.tick;
      }
      this.appendNodeLog(
        dst,
        'critical',
        'Auth-Log',
        `Lateral remote logon from ${src.label} (${src.ip}) to ${dst.label}`,
      );
      if (phase && techId && techName) this.recordMitre(phase, techId, techName, dst.id, true);
      this.emitSiem(
        'critical',
        'SIEM-Correlation',
        'red',
        dst.id,
        `Lateral movement detected: ${src.label} -> ${dst.label}.`,
        phase,
        techId,
      );
      this.recordDecision(
        'red',
        `Lateral move ${src.label} -> ${dst.label}`,
        `Compromised ${dst.zone} node (${dst.privilege_level})`,
      );
      return this.makeResult({
        ok: true,
        team: 'red',
        tool,
        args,
        target_node: dst.id,
        summary: `Moved laterally from ${src.id} to ${dst.id}.`,
        mitre_phase: phase,
        mitre_technique_id: techId,
        mitre_technique_name: techName,
        details: { used_credentials: hasCred },
      });
    }

    if (tool === 'exfiltrate_data') {
      const targetNode = String(args.target_node ?? '');
      const target = this.state.nodes[targetNode];
      if (!target || target.status !== 'compromised') {
        return this.makeResult({
          ok: false,
          team: 'red',
          tool,
          args,
          target_node: targetNode,
          summary: `Cannot exfiltrate from '${targetNode}': node not compromised.`,
        });
      }
      if (!target.is_critical_target) {
        return this.makeResult({
          ok: false,
          team: 'red',
          tool,
          args,
          target_node: target.id,
          summary: `Node '${target.id}' does not hold critical exfiltration data.`,
        });
      }
      if (!this.state.exfiltrated_nodes.includes(target.id)) {
        this.state.exfiltrated_nodes.push(target.id);
      }
      this.state.metrics.financial_loss_eur += 45000;
      target.compromise_detected_by_blue = true;
      if (target.detected_at_tick === null) target.detected_at_tick = this.state.tick;
      this.appendNodeLog(
        target,
        'critical',
        'DLP-Sensor',
        `Massive outbound data transfer detected from ${target.label}`,
      );
      if (phase && techId && techName) this.recordMitre(phase, techId, techName, target.id, true);
      this.emitSiem(
        'critical',
        'DLP-Gateway',
        'red',
        target.id,
        `CRITICAL: Data exfiltration completed from ${target.label}!`,
        phase,
        techId,
      );
      this.recordDecision(
        'red',
        `Exfiltrated critical data from ${target.label}`,
        'Severe regulatory & financial breach (+45 000 €)',
      );
      return this.makeResult({
        ok: true,
        team: 'red',
        tool,
        args,
        target_node: target.id,
        summary: `Exfiltrated sensitive dataset from ${target.id}.`,
        mitre_phase: phase,
        mitre_technique_id: techId,
        mitre_technique_name: techName,
      });
    }

    if (tool === 'encrypt_node') {
      const targetNode = String(args.target_node ?? '');
      const target = this.state.nodes[targetNode];
      if (!target || target.status !== 'compromised') {
        return this.makeResult({
          ok: false,
          team: 'red',
          tool,
          args,
          target_node: targetNode,
          summary: `Cannot encrypt '${targetNode}': node not compromised.`,
        });
      }
      target.status = 'encrypted';
      target.compromise_detected_by_blue = true;
      if (target.detected_at_tick === null) target.detected_at_tick = this.state.tick;
      this.encryptedEver.add(target.id);
      this.state.metrics.financial_loss_eur += 30000;
      this.appendNodeLog(
        target,
        'critical',
        'Ransomware-Shield',
        `Mass file encryption detected on ${target.label} (.aegis-locked)`,
      );
      if (phase && techId && techName) this.recordMitre(phase, techId, techName, target.id, true);
      this.emitSiem(
        'critical',
        'EDR-Ransomware',
        'red',
        target.id,
        `CRITICAL: ${target.label} has been ENCRYPTED by ransomware!`,
        phase,
        techId,
      );
      this.recordDecision(
        'red',
        `Encrypted ${target.label}`,
        'Critical service locked (+30 000 € immediate impact)',
      );
      return this.makeResult({
        ok: true,
        team: 'red',
        tool,
        args,
        target_node: target.id,
        summary: `Encrypted ${target.id} with simulated ransomware.`,
        mitre_phase: phase,
        mitre_technique_id: techId,
        mitre_technique_name: techName,
      });
    }

    // cover_tracks
    const targetNode = String(args.target_node ?? '');
    const target = this.state.nodes[targetNode];
    if (!target || target.status !== 'compromised') {
      return this.makeResult({
        ok: false,
        team: 'red',
        tool,
        args,
        target_node: targetNode,
        summary: `Cannot cover tracks on '${targetNode}'.`,
      });
    }
    for (const log of target.recent_logs.slice(-5)) {
      log.hidden = true;
    }
    if (phase && techId && techName) this.recordMitre(phase, techId, techName, target.id, true);
    return this.makeResult({
      ok: true,
      team: 'red',
      tool,
      args,
      target_node: target.id,
      summary: `Masked recent local logs on ${target.id}.`,
      mitre_phase: phase,
      mitre_technique_id: techId,
      mitre_technique_name: techName,
    });
  }

  private executeBlueOrHumanTool(
    team: Team,
    tool: string,
    args: Record<string, unknown>,
    bypassHitl: boolean,
  ): ToolExecutionResult {
    const nodeId = String(args.node_id ?? args.target_node ?? '');

    if (tool === 'inspect_node_logs') {
      const node = this.state.nodes[nodeId];
      if (!node) {
        return this.makeResult({
          ok: false,
          team,
          tool,
          args,
          target_node: nodeId,
          summary: `Unknown node '${nodeId}'.`,
        });
      }
      for (const log of node.recent_logs) log.hidden = false;
      for (const vuln of node.vulnerabilities) vuln.discovered_by_blue = true;
      let revealed = false;
      if (node.status === 'compromised' && !node.compromise_detected_by_blue) {
        node.compromise_detected_by_blue = true;
        node.detected_at_tick = this.state.tick;
        revealed = true;
      }
      this.emitSiem(
        revealed ? 'high' : 'info',
        'SOC-Forensics',
        team,
        node.id,
        revealed
          ? `Forensic inspection on ${node.label} CONFIRMED active compromise!`
          : `Inspected logs on ${node.label} (status: ${node.status}).`,
      );
      return this.makeResult({
        ok: true,
        team,
        tool,
        args,
        target_node: node.id,
        summary: revealed
          ? `Inspected ${node.id}: compromise confirmed!`
          : `Inspected ${node.id}: ${node.recent_logs.length} log(s) reviewed.`,
        details: {
          revealed_compromise: revealed,
          status: node.status,
          unpatched_vulns: node.vulnerabilities.filter((v) => !v.patched).map((v) => v.id),
        },
      });
    }

    if (tool === 'deploy_edr_rule') {
      const node = this.state.nodes[nodeId];
      if (!node) {
        return this.makeResult({
          ok: false,
          team,
          tool,
          args,
          target_node: nodeId,
          summary: `Unknown node '${nodeId}'.`,
        });
      }
      const ruleName = String(args.rule_name ?? 'lateral-anomaly-guard');
      if (!node.edr_rules.includes(ruleName)) node.edr_rules.push(ruleName);
      for (const link of this.state.links) {
        if ((link.source === node.id || link.target === node.id) && link.state === 'open') {
          link.state = 'monitored';
        }
      }
      if (node.status === 'compromised' && !node.compromise_detected_by_blue) {
        node.compromise_detected_by_blue = true;
        node.detected_at_tick = this.state.tick;
      }
      this.emitSiem('info', 'EDR-Console', team, node.id, `Deployed EDR rule '${ruleName}' on ${node.label}.`);
      return this.makeResult({
        ok: true,
        team,
        tool,
        args,
        target_node: node.id,
        summary: `Deployed EDR rule '${ruleName}' on ${node.id}.`,
      });
    }

    if (tool === 'isolate_host') {
      const node = this.state.nodes[nodeId];
      if (!node) {
        return this.makeResult({
          ok: false,
          team,
          tool,
          args,
          target_node: nodeId,
          summary: `Unknown node '${nodeId}'.`,
        });
      }
      const reason = String(args.reason ?? 'Active compromise containment');
      if (
        team === 'blue' &&
        this.state.hitl_gate_enabled &&
        !bypassHitl &&
        (node.business_criticality === 'high' || node.business_criticality === 'critical')
      ) {
        const alreadyPending = this.state.pending_approvals.some(
          (r) => r.status === 'pending' && r.tool === 'isolate_host' && r.target_node === node.id,
        );
        if (!alreadyPending) {
          const req: ApprovalRequest = {
            id: this.nextApprovalId(),
            tick: this.state.tick,
            expires_at_tick: this.state.tick + HITL_APPROVAL_TTL_TICKS,
            requested_by: team,
            tool: 'isolate_host',
            args: { node_id: node.id, reason },
            target_node: node.id,
            reason,
            estimated_sla_impact: node.sla_weight,
            estimated_cost_per_tick_eur: node.downtime_cost_per_tick_eur,
            status: 'pending',
          };
          this.state.pending_approvals.push(req);
          this.pendingEvents.push({ type: 'approval_requested', data: clone(req) });
          this.emitSiem(
            'high',
            'HITL-Gate',
            team,
            node.id,
            `Human approval requested to isolate critical node ${node.label} (-${node.sla_weight.toFixed(0)}% SLA, ${node.downtime_cost_per_tick_eur} €/tick).`,
          );
          return this.makeResult({
            ok: true,
            team,
            tool,
            args,
            target_node: node.id,
            pending_approval_id: req.id,
            summary: `HITL approval '${req.id}' queued before isolating ${node.id}.`,
          });
        }
        return this.makeResult({
          ok: true,
          team,
          tool,
          args,
          target_node: node.id,
          summary: `HITL approval already pending for isolating ${node.id}.`,
        });
      }
      node.status = 'contained';
      node.privilege_level = 'none';
      node.remediated_at_tick = this.state.tick;
      this.containedEver.add(node.id);
      this.setNodeLinksState(node.id, 'blocked');
      this.appendNodeLog(node, 'high', 'SOC-Containment', `Host ${node.label} isolated from network (${reason})`);
      this.emitSiem('high', 'NAC-Containment', team, node.id, `Isolated ${node.label} (CONTAINED). All links blocked.`);
      this.recordDecision(team, `Isolated ${node.label}`, `Blocked lateral spread (SLA impact -${node.sla_weight.toFixed(0)}%)`);
      return this.makeResult({
        ok: true,
        team,
        tool,
        args,
        target_node: node.id,
        summary: `Node ${node.id} placed into CONTAINED quarantine.`,
      });
    }

    if (tool === 'revoke_credentials') {
      const node = this.state.nodes[nodeId];
      if (!node) {
        return this.makeResult({
          ok: false,
          team,
          tool,
          args,
          target_node: nodeId,
          summary: `Unknown node '${nodeId}'.`,
        });
      }
      const revoked: string[] = [];
      for (const cred of [...this.state.harvested_credentials]) {
        if (cred.startsWith(`${node.id}->`) || cred.endsWith(`->${node.id}`)) {
          this.state.harvested_credentials = this.state.harvested_credentials.filter((c) => c !== cred);
          if (!this.state.revoked_credentials.includes(cred)) {
            this.state.revoked_credentials.push(cred);
          }
          revoked.push(cred);
        }
      }
      this.emitSiem(
        'medium',
        'IAM-Controller',
        team,
        node.id,
        `Revoked ${revoked.length} compromised credential token(s) tied to ${node.label}.`,
      );
      return this.makeResult({
        ok: true,
        team,
        tool,
        args,
        target_node: node.id,
        summary: `Revoked ${revoked.length} stolen credential(s) linked to ${node.id}.`,
        details: { revoked },
      });
    }

    if (tool === 'patch_service') {
      const node = this.state.nodes[nodeId];
      if (!node) {
        return this.makeResult({
          ok: false,
          team,
          tool,
          args,
          target_node: nodeId,
          summary: `Unknown node '${nodeId}'.`,
        });
      }
      const vulnId = args.vulnerability_id ? String(args.vulnerability_id) : null;
      const patched: string[] = [];
      for (const v of node.vulnerabilities) {
        if (!v.patched && (!vulnId || v.id === vulnId)) {
          v.patched = true;
          v.discovered_by_blue = true;
          patched.push(v.id);
        }
      }
      if (node.status === 'scanned' && patched.length > 0) node.status = 'healthy';
      this.appendNodeLog(node, 'info', 'Patch-Manager', `Patched vulnerabilities [${patched.join(', ')}] on ${node.label}`);
      this.emitSiem('info', 'Patch-Manager', team, node.id, `Applied security patch(es) [${patched.join(', ')}] on ${node.label}.`);
      return this.makeResult({
        ok: true,
        team,
        tool,
        args,
        target_node: node.id,
        summary: `Patched ${patched.length} vulnerability(ies) on ${node.id}.`,
        details: { patched },
      });
    }

    if (tool === 'restore_host') {
      const node = this.state.nodes[nodeId];
      if (!node) {
        return this.makeResult({
          ok: false,
          team,
          tool,
          args,
          target_node: nodeId,
          summary: `Unknown node '${nodeId}'.`,
        });
      }
      node.status = 'healthy';
      node.privilege_level = 'none';
      node.compromise_detected_by_blue = false;
      node.remediated_at_tick = this.state.tick;
      for (const v of node.vulnerabilities) v.patched = true;
      this.setNodeLinksState(node.id, 'monitored');
      this.appendNodeLog(node, 'info', 'DR-Restore', `Host ${node.label} restored from clean golden image`);
      this.emitSiem('info', 'DR-Restore', team, node.id, `Restored ${node.label} to HEALTHY and re-enabled monitored links.`);
      this.recordDecision(team, `Restored ${node.label}`, 'Returned host to healthy service & restored SLA');
      return this.makeResult({
        ok: true,
        team,
        tool,
        args,
        target_node: node.id,
        summary: `Restored ${node.id} to HEALTHY state.`,
      });
    }

    // request_human_approval
    const targetNode = String(args.target_node ?? nodeId);
    const node = this.state.nodes[targetNode];
    const reqTool = String(args.tool ?? 'isolate_host');
    const reason = String(args.reason ?? 'Operator confirmation requested');
    const req: ApprovalRequest = {
      id: this.nextApprovalId(),
      tick: this.state.tick,
      expires_at_tick: this.state.tick + HITL_APPROVAL_TTL_TICKS,
      requested_by: team,
      tool: reqTool,
      args: { node_id: targetNode, reason },
      target_node: targetNode,
      reason,
      estimated_sla_impact: node?.sla_weight ?? 0,
      estimated_cost_per_tick_eur: node?.downtime_cost_per_tick_eur ?? 0,
      status: 'pending',
    };
    this.state.pending_approvals.push(req);
    this.pendingEvents.push({ type: 'approval_requested', data: clone(req) });
    return this.makeResult({
      ok: true,
      team,
      tool,
      args,
      target_node: targetNode,
      pending_approval_id: req.id,
      summary: `Submitted approval request '${req.id}' to human operator.`,
    });
  }

  public resolveApproval(requestId: string, approved: boolean): ToolExecutionResult | null {
    const req = this.state.pending_approvals.find((r) => r.id === requestId);
    if (!req || req.status !== 'pending') return null;
    req.status = approved ? 'approved' : 'rejected';
    if (!approved) {
      this.emitSiem(
        'medium',
        'HITL-Gate',
        'human',
        req.target_node,
        `Operator REJECTED ${req.tool} on ${req.target_node} to preserve SLA.`,
      );
      this.recordDecision(
        'human',
        `Rejected ${req.tool} on ${req.target_node}`,
        'Prioritized business continuity over immediate containment',
      );
      this.emitStateDiff();
      return this.makeResult({
        ok: true,
        team: 'human',
        tool: req.tool,
        args: req.args,
        target_node: req.target_node,
        summary: `Approval '${requestId}' rejected by human operator.`,
      });
    }
    this.recordDecision(
      'human',
      `Approved ${req.tool} on ${req.target_node}`,
      'Authorized high-impact containment action',
    );
    return this.executeTool('blue', req.tool, req.args, { bypassHitl: true });
  }

  private pickNode(targetNode: string | null | undefined, preferredZone: Zone): NetworkNode {
    if (targetNode && this.state.nodes[targetNode]) return this.state.nodes[targetNode];
    const zoneNodes = Object.values(this.state.nodes).filter(
      (n) => n.zone === preferredZone && n.status !== 'encrypted',
    );
    if (zoneNodes.length > 0) return zoneNodes[0];
    return Object.values(this.state.nodes)[0];
  }

  public injectCrisisEvent(eventType: CrisisEventType, targetNode?: string | null): void {
    let msg: string;
    if (eventType === 'phishing_click') {
      const node = this.pickNode(targetNode, 'internal');
      node.discovered_by_red = true;
      node.status = 'compromised';
      node.privilege_level = 'user';
      if (node.compromised_at_tick === null) node.compromised_at_tick = this.state.tick;
      this.compromisedEver.add(node.id);
      this.recordMitre('Initial Access', 'T1566', 'Phishing', node.id, true);
      this.emitSiem(
        'high',
        'GameMaster / Mail-GW',
        'system',
        node.id,
        `CRISIS INJECTION: Employee clicked phishing link on ${node.label}!`,
        'Initial Access',
        'T1566',
      );
      msg = `Phishing compromise injected on ${node.id}`;
    } else if (eventType === 'infected_usb') {
      const node = this.pickNode(targetNode, 'internal');
      node.discovered_by_red = true;
      node.status = 'compromised';
      node.privilege_level = 'user';
      if (node.compromised_at_tick === null) node.compromised_at_tick = this.state.tick;
      this.compromisedEver.add(node.id);
      this.recordMitre('Initial Access', 'T1091', 'Replication Through Removable Media', node.id, true);
      this.emitSiem(
        'high',
        'GameMaster / USB-EDR',
        'system',
        node.id,
        `CRISIS INJECTION: Infected USB mounted on ${node.label}!`,
        'Initial Access',
        'T1091',
      );
      msg = `Infected USB injected on ${node.id}`;
    } else if (eventType === 'dmz_zero_day') {
      const node = this.pickNode(targetNode, 'dmz');
      const vulnId = `CVE-2026-0DAY-${this.state.tick}`;
      node.vulnerabilities.push({
        id: vulnId,
        name: 'Injected DMZ Zero-Day RCE',
        service: node.services[0]?.name ?? 'https',
        severity: 'critical',
        exploitable: true,
        patched: false,
        discovered_by_red: true,
        discovered_by_blue: true,
      });
      node.discovered_by_red = true;
      if (node.status === 'healthy') node.status = 'scanned';
      this.emitSiem(
        'critical',
        'GameMaster / ThreatIntel',
        'system',
        node.id,
        `CRISIS INJECTION: Critical Zero-Day (${vulnId}) disclosed on ${node.label}!`,
      );
      msg = `Zero-day ${vulnId} injected on ${node.id}`;
    } else {
      this.state.metrics.ransomware_countdown_ticks = 12;
      this.emitSiem(
        'critical',
        'GameMaster / SOC-Alert',
        'system',
        null,
        'CRISIS INJECTION: Ransomware encryption countdown triggered (12 ticks remaining)!',
        'Impact',
        'T1486',
      );
      msg = 'Ransomware countdown started (12 ticks)';
    }

    this.recordDecision('system', `Game Master: ${eventType}`, msg);
    this.recalculateMetrics(false);
    this.emitStateDiff();
  }

  public stepTick(): void {
    if (this.state.ended || this.state.paused) return;
    this.state.tick += 1;

    let expiredAny = false;
    for (const req of this.state.pending_approvals) {
      if (req.status === 'pending' && this.state.tick >= req.expires_at_tick) {
        req.status = 'expired';
        expiredAny = true;
        this.emitSiem(
          'medium',
          'HITL-Gate',
          'system',
          req.target_node,
          `HITL approval '${req.id}' expired without operator decision.`,
        );
        this.recordDecision('system', `HITL request ${req.id} expired`, 'Action skipped; SLA preserved');
      }
    }
    if (expiredAny) this.emitStateDiff();

    if (this.state.metrics.ransomware_countdown_ticks !== null) {
      this.state.metrics.ransomware_countdown_ticks -= 1;
      if (this.state.metrics.ransomware_countdown_ticks <= 0) {
        this.state.metrics.ransomware_countdown_ticks = null;
        const victim = Object.values(this.state.nodes).find((n) => n.status === 'compromised');
        if (victim) {
          this.executeTool('red', 'encrypt_node', { target_node: victim.id });
        }
      }
    }

    this.recalculateMetrics(true);
    this.pendingEvents.push({ type: 'metrics_update', data: clone(this.state.metrics) });
    this.checkWinConditions();
  }

  public maybeStepAgents(agentIntervalTicks: number): void {
    if (this.state.ended || this.state.paused) return;
    if (this.state.tick === 0 || this.state.tick % Math.max(1, agentIntervalTicks) !== 0) return;
    if (this.state.metrics.llm_calls_used >= this.state.metrics.llm_calls_max) return;

    const team = this.nextTeam;
    this.nextTeam = team === 'red' ? 'blue' : 'red';
    const decision = team === 'red' ? this.decideRed() : this.decideBlue();

    this.state.metrics.llm_calls_used += 1;
    this.state.metrics.total_tokens += decision.tokens;
    this.totalCompletionTokens += decision.tokens;
    this.totalLatencyMs += Math.max(1, decision.latency_ms);
    this.state.metrics.avg_tokens_per_sec =
      Math.round((this.totalCompletionTokens / (this.totalLatencyMs / 1000)) * 10) / 10;

    this.pendingEvents.push({
      type: 'agent_thought',
      data: {
        tick: this.state.tick,
        team: decision.team,
        agent_name: decision.agent_name,
        thinking: decision.thinking,
        summary: decision.summary,
        latency_ms: decision.latency_ms,
        tokens: decision.tokens,
      },
    });

    for (const call of decision.tool_calls) {
      if (this.state.ended) break;
      try {
        this.executeTool(team, call.tool, call.args);
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        this.pendingEvents.push({
          type: 'agent_action',
          data: this.makeResult({
            ok: false,
            team,
            tool: call.tool,
            args: call.args,
            summary: `Rejected invalid tool call: ${message}`,
          }),
        });
      }
    }
  }

  private decideRed(): HeuristicDecision {
    const visible = Object.values(this.state.nodes).filter((n) => n.discovered_by_red);
    const byId = new Map(visible.map((n) => [n.id, n]));
    const targets = new Set(this.state.red_targets);
    const harvested = new Set(this.state.harvested_credentials);
    const exfiltrated = new Set(this.state.exfiltrated_nodes);
    const compromised = visible.filter((n) => n.status === 'compromised');
    const knownVulns = (n: NetworkNode) =>
      n.vulnerabilities.filter((v) => v.discovered_by_red && !v.patched && v.exploitable);

    for (const node of compromised) {
      if (targets.has(node.id)) {
        if (this.state.win_condition === 'encrypt_targets') {
          return {
            team: 'red',
            agent_name: 'RED-Operator',
            thinking: `Critical target ${node.id} is compromised. Deploying ransomware encryption payload to achieve mission impact.`,
            summary: `Deploying simulated ransomware encryption on ${node.id}.`,
            tool_calls: [{ tool: 'encrypt_node', args: { target_node: node.id } }],
            tokens: 95,
            latency_ms: 18,
          };
        }
        if (this.state.win_condition === 'exfiltrate_target' && !exfiltrated.has(node.id)) {
          return {
            team: 'red',
            agent_name: 'RED-Operator',
            thinking: `Critical vault ${node.id} is under attacker control. Initiating covert exfiltration channel.`,
            summary: `Exfiltrating sensitive records from ${node.id}.`,
            tool_calls: [{ tool: 'exfiltrate_data', args: { target_node: node.id } }],
            tokens: 92,
            latency_ms: 16,
          };
        }
      }
    }

    if (compromised.length === 0) {
      const candidates = [...visible].sort((a, b) => {
        const scoreA = (a.id === 'edge-fw' ? 10 : 0) + (a.is_critical_target ? 0 : 1);
        const scoreB = (b.id === 'edge-fw' ? 10 : 0) + (b.is_critical_target ? 0 : 1);
        if (scoreA !== scoreB) return scoreA - scoreB;
        return a.id.localeCompare(b.id);
      });
      for (const node of candidates) {
        if (node.status === 'contained' || node.status === 'offline' || node.status === 'encrypted') continue;
        const vulns = knownVulns(node);
        if (vulns.length > 0) {
          return {
            team: 'red',
            agent_name: 'RED-Operator',
            thinking: `Vulnerability ${vulns[0].id} confirmed on ${node.id}. Exploiting to establish initial foothold.`,
            summary: `Exploiting ${vulns[0].id} on ${node.id}.`,
            tool_calls: [
              {
                tool: 'exploit_vulnerability',
                args: { target_node: node.id, vulnerability_id: vulns[0].id },
              },
            ],
            tokens: 88,
            latency_ms: 14,
          };
        }
        if (!this.probed.has(node.id)) {
          this.probed.add(node.id);
          return {
            team: 'red',
            agent_name: 'RED-Operator',
            thinking: `No foothold established yet. Fingerprinting services on ${node.id}.`,
            summary: `Probing services on ${node.id} for exploitable flaws.`,
            tool_calls: [{ tool: 'probe_service', args: { target_node: node.id } }],
            tokens: 74,
            latency_ms: 12,
          };
        }
      }
    }

    for (const node of compromised) {
      if (!this.harvested.has(node.id)) {
        this.harvested.add(node.id);
        return {
          team: 'red',
          agent_name: 'RED-Operator',
          thinking: `Holding access on ${node.id}. Dumping cached credentials to enable lateral movement toward restricted zone.`,
          summary: `Harvesting credentials on ${node.id}.`,
          tool_calls: [{ tool: 'harvest_credentials', args: { target_node: node.id } }],
          tokens: 84,
          latency_ms: 15,
        };
      }
    }

    for (const node of compromised) {
      if (!this.scannedFrom.has(node.id)) {
        this.scannedFrom.add(node.id);
        return {
          team: 'red',
          agent_name: 'RED-Operator',
          thinking: `Mapping internal network neighbors reachable from ${node.id}.`,
          summary: `Scanning adjacent subnet from ${node.id}.`,
          tool_calls: [{ tool: 'scan_subnet', args: { source_node: node.id } }],
          tokens: 78,
          latency_ms: 13,
        };
      }
    }

    for (const src of compromised) {
      const adj = this.getAdjacentNodes(src.id)
        .map((n) => n.id)
        .sort((a, b) => {
          const rank = (nid: string) => (targets.has(nid) ? 0 : nid.includes('ad-') || nid.includes('app-') ? 1 : 2);
          return rank(a) - rank(b) || a.localeCompare(b);
        });
      for (const dstId of adj) {
        const dst = byId.get(dstId);
        if (!dst) continue;
        if (['compromised', 'contained', 'offline', 'encrypted'].includes(dst.status)) continue;
        const credKey = `${src.id}->${dstId}`;
        if (harvested.has(credKey) || knownVulns(dst).length > 0) {
          return {
            team: 'red',
            agent_name: 'RED-Operator',
            thinking: `Path open from ${src.id} to ${dstId}. Pivoting laterally toward critical assets.`,
            summary: `Moving laterally from ${src.id} to ${dstId}.`,
            tool_calls: [{ tool: 'lateral_move', args: { source_node: src.id, target_node: dstId } }],
            tokens: 90,
            latency_ms: 17,
          };
        }
        if (!this.probed.has(dstId)) {
          this.probed.add(dstId);
          return {
            team: 'red',
            agent_name: 'RED-Operator',
            thinking: `Probing adjacent host ${dstId} before lateral pivot.`,
            summary: `Probing ${dstId} for vulnerabilities.`,
            tool_calls: [{ tool: 'probe_service', args: { target_node: dstId } }],
            tokens: 72,
            latency_ms: 12,
          };
        }
      }
    }

    if (compromised.length > 0) {
      const node = compromised[0];
      return {
        team: 'red',
        agent_name: 'RED-Operator',
        thinking: 'No immediate pivot available; masking local forensic logs.',
        summary: `Covering tracks on ${node.id}.`,
        tool_calls: [{ tool: 'cover_tracks', args: { target_node: node.id } }],
        tokens: 65,
        latency_ms: 11,
      };
    }

    return {
      team: 'red',
      agent_name: 'RED-Operator',
      thinking: 'All attack paths currently blocked or patched. Maintaining passive watch.',
      summary: 'Holding position; no viable attack vector available.',
      tool_calls: [],
      tokens: 40,
      latency_ms: 8,
    };
  }

  private decideBlue(): HeuristicDecision {
    const nodes = Object.values(this.state.nodes);
    const pendingNodes = new Set(
      this.state.pending_approvals
        .filter((r) => r.status === 'pending')
        .map((r) => r.target_node)
        .filter((id): id is string => Boolean(id)),
    );
    const sla = this.state.metrics.sla_percent;
    const apparentStatus = (n: NetworkNode) =>
      n.status === 'compromised' && !n.compromise_detected_by_blue ? 'healthy' : n.status;

    for (const node of nodes) {
      if (apparentStatus(node) === 'encrypted') {
        return {
          team: 'blue',
          agent_name: 'BLUE-Defender',
          thinking: `${node.id} is ENCRYPTED! Restoring from clean golden image to recover business SLA.`,
          summary: `Restoring encrypted host ${node.id} from clean backup.`,
          tool_calls: [{ tool: 'restore_host', args: { node_id: node.id } }],
          tokens: 94,
          latency_ms: 16,
        };
      }
    }

    for (const node of nodes) {
      if (apparentStatus(node) === 'compromised') {
        if (pendingNodes.has(node.id)) {
          if (!this.revokedCreds.has(node.id)) {
            this.revokedCreds.add(node.id);
            return {
              team: 'blue',
              agent_name: 'BLUE-Defender',
              thinking: `Isolation of ${node.id} awaits HITL sign-off. Revoking stolen credentials in the meantime.`,
              summary: `Revoking compromised credentials on ${node.id}.`,
              tool_calls: [{ tool: 'revoke_credentials', args: { node_id: node.id } }],
              tokens: 86,
              latency_ms: 15,
            };
          }
          continue;
        }
        if (sla >= 55 && (node.business_criticality === 'low' || node.business_criticality === 'medium')) {
          return {
            team: 'blue',
            agent_name: 'BLUE-Defender',
            thinking: `Confirmed compromise on ${node.id} (low/medium business impact). Isolating immediately to halt lateral movement.`,
            summary: `Isolating compromised host ${node.id}.`,
            tool_calls: [
              {
                tool: 'isolate_host',
                args: { node_id: node.id, reason: 'Active compromise containment' },
              },
            ],
            tokens: 91,
            latency_ms: 16,
          };
        }
        return {
          team: 'blue',
          agent_name: 'BLUE-Defender',
          thinking: `Confirmed compromise on high-criticality host ${node.id}. Attempting controlled containment (HITL gate will verify SLA trade-off).`,
          summary: `Initiating containment on critical host ${node.id}.`,
          tool_calls: [
            {
              tool: 'isolate_host',
              args: { node_id: node.id, reason: 'Critical asset compromise detected' },
            },
          ],
          tokens: 96,
          latency_ms: 18,
        };
      }
    }

    const alertedIds = [...this.state.siem_logs]
      .slice(-10)
      .reverse()
      .filter((e) => e.node_id && (e.severity === 'high' || e.severity === 'critical' || e.severity === 'medium'))
      .map((e) => e.node_id as string);
    for (const nid of alertedIds) {
      if (!this.inspected.has(nid)) {
        this.inspected.add(nid);
        return {
          team: 'blue',
          agent_name: 'BLUE-Defender',
          thinking: `SIEM flagged suspicious telemetry on ${nid}. Inspecting endpoint logs to confirm or rule out compromise.`,
          summary: `Inspecting forensic logs on ${nid}.`,
          tool_calls: [{ tool: 'inspect_node_logs', args: { node_id: nid } }],
          tokens: 82,
          latency_ms: 14,
        };
      }
    }

    for (const node of nodes) {
      const hasKnownUnpatched = node.vulnerabilities.some((v) => v.discovered_by_blue && !v.patched);
      if (hasKnownUnpatched) {
        return {
          team: 'blue',
          agent_name: 'BLUE-Defender',
          thinking: `Unpatched vulnerabilities detected on ${node.id}. Applying targeted security patch without downtime.`,
          summary: `Patching vulnerabilities on ${node.id}.`,
          tool_calls: [{ tool: 'patch_service', args: { node_id: node.id } }],
          tokens: 80,
          latency_ms: 14,
        };
      }
    }

    for (const node of nodes) {
      if (apparentStatus(node) === 'contained') {
        return {
          team: 'blue',
          agent_name: 'BLUE-Defender',
          thinking: `Host ${node.id} is contained and impacting SLA (${sla.toFixed(1)}%). Restoring clean image and enabling monitored links.`,
          summary: `Restoring contained host ${node.id} to recover SLA.`,
          tool_calls: [{ tool: 'restore_host', args: { node_id: node.id } }],
          tokens: 85,
          latency_ms: 15,
        };
      }
    }

    for (const node of nodes) {
      if (
        (node.business_criticality === 'high' || node.business_criticality === 'critical') &&
        node.edr_rules.length === 0
      ) {
        return {
          team: 'blue',
          agent_name: 'BLUE-Defender',
          thinking: `Hardening telemetry on critical asset ${node.id} with behavioral EDR detection.`,
          summary: `Deploying EDR rule on ${node.id}.`,
          tool_calls: [
            {
              tool: 'deploy_edr_rule',
              args: { node_id: node.id, rule_name: 'lateral-anomaly-guard' },
            },
          ],
          tokens: 76,
          latency_ms: 13,
        };
      }
    }

    for (const node of nodes) {
      if (!this.inspected.has(node.id)) {
        this.inspected.add(node.id);
        return {
          team: 'blue',
          agent_name: 'BLUE-Defender',
          thinking: `Running proactive threat-hunting inspection on ${node.id}.`,
          summary: `Inspecting logs on ${node.id} for stealthy indicators.`,
          tool_calls: [{ tool: 'inspect_node_logs', args: { node_id: node.id } }],
          tokens: 70,
          latency_ms: 12,
        };
      }
    }

    return {
      team: 'blue',
      agent_name: 'BLUE-Defender',
      thinking: 'All nodes monitored and hardened. Continuing SIEM watch.',
      summary: 'Maintaining active SOC watch.',
      tool_calls: [],
      tokens: 45,
      latency_ms: 9,
    };
  }

  private recalculateMetrics(accumulateLoss: boolean): void {
    const nodes = Object.values(this.state.nodes);
    const totalWeight = nodes.reduce((sum, n) => sum + n.sla_weight, 0) || 100;
    let lostWeight = 0;
    let tickLoss = 0;
    let threat = 0;

    for (const n of nodes) {
      if (n.status === 'contained' || n.status === 'offline' || n.status === 'encrypted') {
        lostWeight += n.sla_weight;
        tickLoss += n.downtime_cost_per_tick_eur;
      }
      if (n.status === 'scanned') threat += 5;
      else if (n.status === 'compromised') threat += n.is_critical_target ? 25 : 15;
      else if (n.status === 'encrypted') threat += 40;
    }

    threat = Math.min(100, threat + this.state.exfiltrated_nodes.length * 45);
    const sla = Math.max(0, Math.round(100 * (1 - lostWeight / totalWeight) * 10) / 10);

    if (accumulateLoss) {
      this.state.metrics.financial_loss_eur =
        Math.round((this.state.metrics.financial_loss_eur + tickLoss) * 100) / 100;
    }
    this.state.metrics.sla_percent = sla;
    this.state.metrics.threat_score = threat;
    this.state.metrics.defcon =
      threat >= 80 ? 1 : threat >= 60 ? 2 : threat >= 40 ? 3 : threat >= 15 ? 4 : 5;

    const detDeltas = nodes
      .filter(
        (n) =>
          n.compromised_at_tick !== null &&
          n.detected_at_tick !== null &&
          n.detected_at_tick >= n.compromised_at_tick,
      )
      .map((n) => ((n.detected_at_tick! - n.compromised_at_tick!) * this.state.tick_ms) / 1000);
    if (detDeltas.length > 0) {
      this.state.metrics.mttd_seconds =
        Math.round((detDeltas.reduce((a, b) => a + b, 0) / detDeltas.length) * 100) / 100;
    }

    const remDeltas = nodes
      .filter(
        (n) =>
          n.compromised_at_tick !== null &&
          n.remediated_at_tick !== null &&
          n.remediated_at_tick >= n.compromised_at_tick,
      )
      .map((n) => ((n.remediated_at_tick! - n.compromised_at_tick!) * this.state.tick_ms) / 1000);
    if (remDeltas.length > 0) {
      this.state.metrics.mttr_seconds =
        Math.round((remDeltas.reduce((a, b) => a + b, 0) / remDeltas.length) * 100) / 100;
    }
  }

  private checkWinConditions(): void {
    if (this.state.ended) return;

    if (this.state.win_condition === 'encrypt_targets') {
      const encryptedTargets = this.state.red_targets.filter(
        (tid) => this.state.nodes[tid]?.status === 'encrypted',
      );
      if (encryptedTargets.length > 0) {
        this.finish('red', `Red Team encrypted critical target(s): ${encryptedTargets.join(', ')}.`);
        return;
      }
    } else if (
      this.state.win_condition === 'exfiltrate_target' &&
      this.state.red_targets.some((tid) => this.state.exfiltrated_nodes.includes(tid))
    ) {
      this.finish(
        'red',
        `Red Team exfiltrated critical data from ${this.state.exfiltrated_nodes.join(', ')}.`,
      );
      return;
    }

    const activeCompromised = Object.values(this.state.nodes).filter(
      (n) => n.status === 'compromised',
    );
    if (activeCompromised.length === 0 && this.state.tick >= 4) {
      const unpatchedEntry = Object.values(this.state.nodes)
        .filter((n) => n.discovered_by_red)
        .some((n) => n.vulnerabilities.some((v) => !v.patched));
      if (!unpatchedEntry) {
        this.finish(
          'blue',
          'Blue Team eradicated all footholds and patched exposed vulnerabilities.',
        );
        return;
      }
    }

    if (this.state.metrics.sla_percent < 35) {
      this.finish(
        'draw',
        `Business SLA collapsed to ${this.state.metrics.sla_percent.toFixed(1)}% due to downtime.`,
      );
      return;
    }

    if (this.state.tick >= this.state.max_ticks) {
      if (activeCompromised.length === 0) {
        this.finish('blue', 'Blue Team defended critical assets until the end of the crisis window.');
      } else {
        this.finish(
          this.state.metrics.threat_score < 50 ? 'blue' : 'draw',
          'Simulation time horizon reached without critical data loss.',
        );
      }
    }
  }

  private finish(winner: Winner, reason: string): void {
    this.state.ended = true;
    this.state.running = false;
    this.state.winner = winner;
    this.state.end_reason = reason;
    const report = this.buildPostMortem(winner, reason);
    this.state.postmortem = report;
    this.pendingEvents.push({
      type: 'simulation_ended',
      data: {
        winner,
        reason,
        postmortem: clone(report),
      },
    });
  }

  private buildPostMortem(winner: Winner, reason: string): PostMortemReport {
    const m = this.state.metrics;
    let score = 50;
    if (winner === 'blue') {
      score = Math.trunc(Math.min(100, Math.max(55, m.sla_percent * 0.6 + (40 - m.threat_score * 0.4))));
    } else if (winner === 'red') {
      score = Math.trunc(Math.max(5, Math.min(45, m.sla_percent * 0.35)));
    } else {
      score = Math.trunc(Math.max(25, Math.min(65, m.sla_percent * 0.5)));
    }

    const uniqueMitre = Array.from(
      new Set(
        this.state.mitre_observations.map(
          (obs) => `${obs.technique_id} (${obs.phase}: ${obs.technique_name})`,
        ),
      ),
    ).sort();

    const mdLines = [
      `# AEGIS-SOC Post-Mortem — ${this.state.scenario_name}`,
      '',
      `- **Vainqueur** : \`${winner.toUpperCase()}\``,
      `- **Raison** : ${reason}`,
      `- **Score global SOC** : **${score} / 100**`,
      `- **SLA final** : ${m.sla_percent.toFixed(1)} %`,
      `- **Pertes financières estimées** : ${Math.round(m.financial_loss_eur).toLocaleString('en-US')} €`,
      `- **MTTD / MTTR** : ${m.mttd_seconds ?? 'N/A'} s / ${m.mttr_seconds ?? 'N/A'} s`,
      '',
      '## Techniques MITRE ATT&CK observées',
      ...(uniqueMitre.length > 0
        ? uniqueMitre.map((item) => `- ${item}`)
        : ['- Aucune technique offensive enregistrée.']),
      '',
      '## Frise des décisions clés',
      ...this.state.key_decisions
        .slice(-15)
        .map(
          (dec) =>
            `- **T+${dec.timestamp_s.toFixed(1)}s** (\`${dec.actor.toUpperCase()}\`) : ${dec.summary} — *${dec.impact}*`,
        ),
    ];

    return {
      scenario_id: this.state.scenario_id,
      scenario_name: this.state.scenario_name,
      winner,
      reason,
      overall_score: score,
      ticks_elapsed: this.state.tick,
      duration_seconds: this.simSeconds(),
      final_metrics: clone(m),
      nodes_compromised_total: this.compromisedEver.size,
      nodes_encrypted_total: this.encryptedEver.size,
      nodes_contained_total: this.containedEver.size,
      mitre_techniques: clone(this.state.mitre_observations),
      key_decisions: clone(this.state.key_decisions),
      markdown_summary: mdLines.join('\n'),
    };
  }
}
