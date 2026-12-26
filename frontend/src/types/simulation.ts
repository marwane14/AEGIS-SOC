/**
 * Strict TypeScript mirrors of backend Pydantic v2 schemas:
 * - backend/app/engine/models.py
 * - backend/app/engine/tools.py
 * - backend/app/engine/recorder.py
 * - backend/app/api/schemas.py
 */

export type Zone = 'dmz' | 'internal' | 'restricted';

export type NodeStatus =
  | 'healthy'
  | 'scanned'
  | 'compromised'
  | 'contained'
  | 'offline'
  | 'encrypted';

export type PrivilegeLevel = 'none' | 'user' | 'admin' | 'system';

export type BusinessCriticality = 'low' | 'medium' | 'high' | 'critical';

export type LinkState = 'open' | 'monitored' | 'blocked';

export type Severity = 'info' | 'low' | 'medium' | 'high' | 'critical';

export type Team = 'red' | 'blue' | 'human' | 'system';

export type MitrePhase =
  | 'Reconnaissance'
  | 'Initial Access'
  | 'Execution'
  | 'Credential Access'
  | 'Lateral Movement'
  | 'Defense Evasion'
  | 'Exfiltration'
  | 'Impact';

export type WinConditionType = 'encrypt_targets' | 'exfiltrate_target';

export type CrisisEventType =
  | 'phishing_click'
  | 'infected_usb'
  | 'dmz_zero_day'
  | 'ransomware_countdown';

export type SimulationMode = 'demo' | 'ollama' | 'gemini' | 'openai' | 'replay';

export type Winner = 'red' | 'blue' | 'draw';

export interface ServiceInfo {
  name: string;
  port: number;
  protocol: string;
  version: string;
  running: boolean;
}

export interface Vulnerability {
  id: string;
  name: string;
  service: string;
  severity: Severity;
  exploitable: boolean;
  patched: boolean;
  discovered_by_red: boolean;
  discovered_by_blue: boolean;
}

export interface NodeLog {
  tick: number;
  timestamp_s: number;
  severity: Severity;
  source: string;
  message: string;
  hidden: boolean;
}

export interface NetworkNode {
  id: string;
  label: string;
  role: string;
  zone: Zone;
  ip: string;
  os: string;
  status: NodeStatus;
  privilege_level: PrivilegeLevel;
  business_criticality: BusinessCriticality;
  downtime_cost_per_tick_eur: number;
  sla_weight: number;
  services: ServiceInfo[];
  vulnerabilities: Vulnerability[];
  has_credentials_for: string[];
  edr_rules: string[];
  recent_logs: NodeLog[];
  discovered_by_red: boolean;
  compromise_detected_by_blue: boolean;
  compromised_at_tick: number | null;
  detected_at_tick: number | null;
  remediated_at_tick: number | null;
  is_critical_target: boolean;
  x: number;
  y: number;
}

export interface NetworkLink {
  id: string;
  source: string;
  target: string;
  protocol: string;
  port: number;
  bidirectional: boolean;
  state: LinkState;
}

export interface SIEMEvent {
  id: string;
  tick: number;
  timestamp_s: number;
  severity: Severity;
  source: string;
  team: Team;
  node_id: string | null;
  message: string;
  mitre_phase: MitrePhase | null;
  mitre_technique: string | null;
}

export interface ApprovalRequest {
  id: string;
  tick: number;
  expires_at_tick: number;
  requested_by: Team;
  tool: string;
  args: Record<string, unknown>;
  target_node: string | null;
  reason: string;
  estimated_sla_impact: number;
  estimated_cost_per_tick_eur: number;
  status: 'pending' | 'approved' | 'rejected' | 'expired';
}

export interface MitreObservation {
  phase: MitrePhase;
  technique_id: string;
  technique_name: string;
  tick: number;
  node_id: string | null;
  succeeded: boolean;
}

export interface KeyDecision {
  tick: number;
  timestamp_s: number;
  actor: Team;
  summary: string;
  impact: string;
}

export interface SimulationMetrics {
  defcon: number;
  threat_score: number;
  sla_percent: number;
  financial_loss_eur: number;
  mttd_seconds: number | null;
  mttr_seconds: number | null;
  ransomware_countdown_ticks: number | null;
  llm_calls_used: number;
  llm_calls_max: number;
  total_tokens: number;
  avg_tokens_per_sec: number;
}

export interface PostMortemReport {
  scenario_id: string;
  scenario_name: string;
  winner: Winner;
  reason: string;
  overall_score: number;
  ticks_elapsed: number;
  duration_seconds: number;
  final_metrics: SimulationMetrics;
  nodes_compromised_total: number;
  nodes_encrypted_total: number;
  nodes_contained_total: number;
  mitre_techniques: MitreObservation[];
  key_decisions: KeyDecision[];
  markdown_summary: string;
}

export interface SimulationState {
  scenario_id: string;
  scenario_name: string;
  sector: string;
  mode: SimulationMode;
  seed: number;
  tick: number;
  max_ticks: number;
  tick_ms: number;
  speed: number;
  running: boolean;
  paused: boolean;
  ended: boolean;
  winner: Winner | null;
  end_reason: string | null;
  hitl_gate_enabled: boolean;
  win_condition: WinConditionType;
  red_targets: string[];
  exfiltrated_nodes: string[];
  harvested_credentials: string[];
  revoked_credentials: string[];
  edr_global_rules: string[];
  nodes: Record<string, NetworkNode>;
  links: NetworkLink[];
  siem_logs: SIEMEvent[];
  pending_approvals: ApprovalRequest[];
  mitre_observations: MitreObservation[];
  key_decisions: KeyDecision[];
  metrics: SimulationMetrics;
  postmortem: PostMortemReport | null;
}

export interface ToolExecutionResult {
  ok: boolean;
  team: Team;
  tool: string;
  args: Record<string, unknown>;
  target_node: string | null;
  summary: string;
  pending_approval_id: string | null;
  mitre_phase: MitrePhase | null;
  mitre_technique_id: string | null;
  mitre_technique_name: string | null;
  details: Record<string, unknown>;
}

export interface ReplayEventEntry {
  t_ms: number;
  event: ServerEvent;
}

export interface ReplayFile {
  schema_version: '1.0';
  id: string;
  created_at: string;
  scenario_id: string;
  scenario_name: string;
  provider: string;
  model: string;
  seed: number;
  winner: Winner | null;
  events: ReplayEventEntry[];
}

// REST Responses
export interface HealthResponse {
  status: 'ok';
  service: string;
  default_provider: string;
  ollama_model: string;
  scenarios_available: number;
}

export interface ScenarioSummary {
  id: string;
  name: string;
  sector: string;
  description: string;
  difficulty: 'standard' | 'hard';
  node_count: number;
  max_ticks: number;
  win_condition: string;
}

export interface ScenariosResponse {
  scenarios: ScenarioSummary[];
}

export interface ReplaySummary {
  id: string;
  scenario_id: string | null;
  scenario_name: string | null;
  provider: string | null;
  model: string | null;
  winner: Winner | null;
  created_at: string | null;
  event_count: number;
}

export interface ReplaysResponse {
  replays: ReplaySummary[];
}

export interface OllamaStatusResponse {
  available: boolean;
  base_url: string;
  configured_model: string;
  installed_models: string[];
  error: string | null;
}

// WebSocket Client -> Server Commands
export type ClientCommand =
  | {
      type: 'start';
      scenario_id: string;
      mode?: SimulationMode;
      model?: string | null;
      seed?: number;
      hitl_gate_enabled?: boolean;
      tick_ms?: number;
      agent_interval_ticks?: number;
    }
  | { type: 'pause' }
  | { type: 'resume' }
  | { type: 'reset' }
  | { type: 'set_speed'; speed: number }
  | { type: 'set_hitl_gate'; enabled: boolean }
  | { type: 'human_action'; tool: string; args: Record<string, unknown> }
  | { type: 'approval_decision'; request_id: string; approved: boolean }
  | { type: 'inject_event'; event_type: CrisisEventType; target_node?: string | null }
  | { type: 'export_replay' };

// WebSocket Server -> Client Event Payloads & Envelopes
export interface StateDiffData {
  tick: number;
  nodes: Record<string, NetworkNode>;
  links: NetworkLink[];
  pending_approvals: ApprovalRequest[];
  metrics: SimulationMetrics;
  mitre_observations: MitreObservation[];
}

export interface AgentThoughtData {
  tick: number;
  team: Team;
  agent_name: string;
  thinking: string | null;
  summary: string;
  latency_ms: number;
  tokens: number;
}

export interface SimulationEndedData {
  winner: Winner;
  reason: string;
  postmortem: PostMortemReport;
}

export interface ReplayExportedData {
  id: string;
  filename: string;
  replay: ReplayFile;
}

export interface ErrorData {
  message: string;
}

export type ServerEvent =
  | { type: 'state_snapshot'; data: SimulationState }
  | { type: 'state_diff'; data: StateDiffData }
  | { type: 'siem_log'; data: SIEMEvent }
  | { type: 'agent_thought'; data: AgentThoughtData }
  | { type: 'agent_action'; data: ToolExecutionResult }
  | { type: 'approval_requested'; data: ApprovalRequest }
  | { type: 'metrics_update'; data: SimulationMetrics }
  | { type: 'simulation_ended'; data: SimulationEndedData }
  | { type: 'replay_exported'; data: ReplayExportedData }
  | { type: 'error'; data: ErrorData };

export type ConnectionStatus = 'disconnected' | 'connecting' | 'connected' | 'error';
export type SiemFilter = 'all' | 'red' | 'blue' | 'tools';
export type WarRoomTab = 'all' | 'red' | 'blue';
