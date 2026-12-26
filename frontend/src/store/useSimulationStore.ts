import { create } from 'zustand';
import type { DataSourceAdapter } from '../adapters/DataSourceAdapter';
import { ReplayAdapter, type ReplayProgress } from '../adapters/ReplayAdapter';
import { StandaloneDemoAdapter } from '../adapters/StandaloneDemoAdapter';
import { WebSocketAdapter } from '../adapters/WebSocketAdapter';
import { STANDALONE_SCENARIO_SUMMARIES } from '../standalone/scenarios';
import type {
  AgentThoughtData,
  ConnectionStatus,
  CrisisEventType,
  HealthResponse,
  OllamaStatusResponse,
  ReplayFile,
  ReplaySummary,
  ScenarioSummary,
  ServerEvent,
  SiemFilter,
  SimulationMode,
  SimulationState,
  ToolExecutionResult,
  WarRoomTab,
} from '../types/simulation';
import { playAlertSound } from '../utils/sound';

export function isStandaloneBuild(): boolean {
  if (import.meta.env.VITE_STANDALONE === 'true') return true;
  if (import.meta.env.VITE_BACKEND_MODE === 'true' || import.meta.env.VITE_WS_URL) return false;
  if (typeof window !== 'undefined') {
    const params = new URLSearchParams(window.location.search);
    if (params.get('live') === '1') return false;
  }
  return Boolean(import.meta.env.PROD);
}

function embeddedReplayUrl(relativePath: string): string {
  const base = import.meta.env.BASE_URL || './';
  const normalizedBase = base.endsWith('/') ? base : `${base}/`;
  return `${normalizedBase}${relativePath.replace(/^\/+/, '')}`;
}

export interface ThoughtEntry extends AgentThoughtData {
  id: string;
}

export interface ActionEntry extends ToolExecutionResult {
  id: string;
  tick: number;
}

interface SimulationStore {
  connectionStatus: ConnectionStatus;
  backendAvailable: boolean;
  adapterMode: 'websocket' | 'replay' | 'standalone';
  scenarios: ScenarioSummary[];
  selectedScenarioId: string;
  selectedMode: Exclude<SimulationMode, 'replay'>;
  selectedModel: string;
  ollamaStatus: OllamaStatusResponse | null;
  availableReplays: ReplaySummary[];
  state: SimulationState | null;
  thoughts: ThoughtEntry[];
  actions: ActionEntry[];
  siemFilter: SiemFilter;
  warRoomTab: WarRoomTab;
  selectedNodeId: string | null;
  showPostMortem: boolean;
  soundEnabled: boolean;
  lastError: string | null;
  lastExportedReplay: ReplayFile | null;
  replayMeta: { id: string; scenarioName: string; provider: string; model: string } | null;
  replayProgress: ReplayProgress | null;

  // Actions
  setSelectedScenarioId: (id: string) => void;
  setSelectedModeAndModel: (mode: Exclude<SimulationMode, 'replay'>, model?: string) => void;
  setSiemFilter: (filter: SiemFilter) => void;
  setWarRoomTab: (tab: WarRoomTab) => void;
  setSelectedNodeId: (nodeId: string | null) => void;
  setShowPostMortem: (show: boolean) => void;
  toggleSound: () => void;
  clearError: () => void;
  initializeSession: () => Promise<void>;
  fetchScenarios: () => Promise<void>;
  fetchProviderStatus: () => Promise<void>;
  fetchReplays: () => Promise<void>;
  loadReplayById: (replayId: string, options?: { autoPlay?: boolean }) => Promise<void>;
  connectWebSocket: () => void;
  connectStandalone: () => void;
  disconnectAdapter: () => void;
  startSimulation: (scenarioId?: string) => void;
  togglePause: () => void;
  resetSimulation: () => void;
  setSpeed: (speed: number) => void;
  setHitlGate: (enabled: boolean) => void;
  injectCrisis: (eventType: CrisisEventType, targetNode?: string | null) => void;
  executeHumanAction: (tool: string, args: Record<string, unknown>) => void;
  resolveApproval: (requestId: string, approved: boolean) => void;
  exportReplay: () => void;
  loadReplay: (replay: ReplayFile, options?: { autoPlay?: boolean }) => void;
  returnToLive: () => void;
  replayPlay: () => void;
  replayPause: () => void;
  replaySeek: (index: number) => void;
  replayStep: (dir: 1 | -1) => void;
  replaySetSpeed: (speed: number) => void;
  applyServerEvent: (event: ServerEvent) => void;
}

const FALLBACK_SCENARIOS: ScenarioSummary[] = STANDALONE_SCENARIO_SUMMARIES;

let activeAdapter: DataSourceAdapter | null = null;
let thoughtSeq = 0;
let actionSeq = 0;

export function downloadTextFile(filename: string, content: string, mime: string): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

export const useSimulationStore = create<SimulationStore>((set, get) => ({
  connectionStatus: 'disconnected',
  backendAvailable: !isStandaloneBuild(),
  adapterMode: isStandaloneBuild() ? 'standalone' : 'websocket',
  scenarios: FALLBACK_SCENARIOS,
  selectedScenarioId: 'hospital-ransomware',
  selectedMode: 'demo',
  selectedModel: 'gemma4:12b',
  ollamaStatus: null,
  availableReplays: [],
  state: null,
  thoughts: [],
  actions: [],
  siemFilter: 'all',
  warRoomTab: 'all',
  selectedNodeId: null,
  showPostMortem: false,
  soundEnabled: false,
  lastError: null,
  lastExportedReplay: null,
  replayMeta: null,
  replayProgress: null,

  setSelectedScenarioId: (id) => set({ selectedScenarioId: id }),
  setSelectedModeAndModel: (mode, model) =>
    set((s) => ({
      selectedMode: mode,
      selectedModel: model ?? s.selectedModel,
    })),
  setSiemFilter: (filter) => set({ siemFilter: filter }),
  setWarRoomTab: (tab) => set({ warRoomTab: tab }),
  setSelectedNodeId: (nodeId) => set({ selectedNodeId: nodeId }),
  setShowPostMortem: (show) => set({ showPostMortem: show }),
  toggleSound: () => set((s) => ({ soundEnabled: !s.soundEnabled })),
  clearError: () => set({ lastError: null }),

  initializeSession: async () => {
    if (isStandaloneBuild()) {
      set({ backendAvailable: false, selectedMode: 'demo' });
      get().connectStandalone();
      await get().fetchReplays();
      return;
    }

    try {
      const healthRes = await fetch('/api/health');
      if (healthRes.ok) {
        const health = (await healthRes.json()) as HealthResponse;
        if (health && health.service === 'aegis-soc-backend') {
          set({
            backendAvailable: true,
            ...(health.ollama_model ? { selectedModel: health.ollama_model } : {}),
          });
          get().connectWebSocket();
          await Promise.all([
            get().fetchScenarios(),
            get().fetchProviderStatus(),
            get().fetchReplays(),
          ]);
          return;
        }
      }
    } catch {
      // Backend offline — fall through cleanly to standalone demo mode
    }

    set({ backendAvailable: false, selectedMode: 'demo' });
    get().connectStandalone();
    await get().fetchReplays();
  },

  fetchScenarios: async () => {
    if (!get().backendAvailable) return;
    try {
      const res = await fetch('/api/scenarios');
      if (!res.ok) return;
      const payload = (await res.json()) as { scenarios?: ScenarioSummary[] };
      if (Array.isArray(payload.scenarios) && payload.scenarios.length > 0) {
        set({ scenarios: payload.scenarios });
      }
    } catch {
      // Keep fallback scenarios cleanly when backend is offline
    }
  },

  fetchProviderStatus: async () => {
    if (!get().backendAvailable) return;
    try {
      const healthRes = await fetch('/api/health');
      if (healthRes.ok) {
        const health = (await healthRes.json()) as HealthResponse;
        if (health.ollama_model) {
          set({ selectedModel: health.ollama_model });
        }
      }
    } catch {
      // Ignore cleanly when backend is offline
    }
    try {
      const ollamaRes = await fetch('/api/providers/ollama/status');
      if (ollamaRes.ok) {
        const status = (await ollamaRes.json()) as OllamaStatusResponse;
        set({ ollamaStatus: status });
      }
    } catch {
      // Ignore cleanly when Ollama status route is unavailable
    }
  },

  fetchReplays: async () => {
    if (get().backendAvailable) {
      try {
        const res = await fetch('/api/replays');
        if (res.ok) {
          const payload = (await res.json()) as { replays?: ReplaySummary[] };
          if (Array.isArray(payload.replays) && payload.replays.length > 0) {
            set({ availableReplays: payload.replays });
            return;
          }
        }
      } catch {
        // Fallback to embedded replay manifest below
      }
    }

    try {
      const manifestRes = await fetch(embeddedReplayUrl('replays/manifest.json'));
      if (!manifestRes.ok) return;
      const payload = (await manifestRes.json()) as { replays?: ReplaySummary[] };
      if (Array.isArray(payload.replays)) {
        set({ availableReplays: payload.replays });
      }
    } catch {
      // Keep existing replay list when embedded manifest is unavailable
    }
  },

  loadReplayById: async (replayId, options) => {
    const safeId = encodeURIComponent(replayId);
    const urls = get().backendAvailable
      ? [`/api/replays/${safeId}`, embeddedReplayUrl(`replays/${safeId}.json`)]
      : [embeddedReplayUrl(`replays/${safeId}.json`)];

    for (const url of urls) {
      try {
        const res = await fetch(url);
        if (!res.ok) continue;
        const replay = (await res.json()) as ReplayFile;
        if (replay && replay.schema_version === '1.0' && Array.isArray(replay.events)) {
          get().loadReplay(replay, options);
          return;
        }
      } catch {
        // Try next candidate URL
      }
    }
    set({ lastError: `Impossible de charger le replay '${replayId}'.` });
  },

  connectWebSocket: () => {
    if (activeAdapter) {
      activeAdapter.disconnect();
    }
    const wsAdapter = new WebSocketAdapter(
      (event) => get().applyServerEvent(event),
      (status) => set({ connectionStatus: status }),
    );
    activeAdapter = wsAdapter;
    set({
      adapterMode: 'websocket',
      replayMeta: null,
      replayProgress: null,
      lastError: null,
    });
    wsAdapter.connect();
  },

  connectStandalone: () => {
    if (activeAdapter) {
      activeAdapter.disconnect();
    }
    const adapter = new StandaloneDemoAdapter(
      (event) => get().applyServerEvent(event),
      (status) => set({ connectionStatus: status }),
    );
    activeAdapter = adapter;
    set({
      adapterMode: 'standalone',
      replayMeta: null,
      replayProgress: null,
      lastError: null,
    });
    adapter.connect();
  },

  disconnectAdapter: () => {
    if (activeAdapter) {
      activeAdapter.disconnect();
      activeAdapter = null;
    }
    set({ connectionStatus: 'disconnected' });
  },

  startSimulation: (scenarioId) => {
    const sid = scenarioId ?? get().selectedScenarioId;
    const useStandalone = !get().backendAvailable || isStandaloneBuild();
    const mode = useStandalone ? 'demo' : get().selectedMode;
    const model = !useStandalone && mode === 'ollama' ? get().selectedModel : null;
    set({
      selectedScenarioId: sid,
      thoughts: [],
      actions: [],
      showPostMortem: false,
      lastError: null,
    });
    if (useStandalone) {
      if (!activeAdapter || activeAdapter.kind !== 'standalone') {
        get().connectStandalone();
      }
    } else if (!activeAdapter || activeAdapter.kind !== 'websocket') {
      get().connectWebSocket();
    }
    activeAdapter?.sendCommand({
      type: 'start',
      scenario_id: sid,
      mode,
      ...(model ? { model } : {}),
      seed: 42,
      hitl_gate_enabled: get().state?.hitl_gate_enabled ?? true,
    });
  },

  togglePause: () => {
    const st = get().state;
    if (!st || st.ended) return;
    if (get().adapterMode === 'replay' && activeAdapter instanceof ReplayAdapter) {
      const prog = activeAdapter.getProgress();
      if (prog.playing) activeAdapter.pause();
      else activeAdapter.play();
      return;
    }
    activeAdapter?.sendCommand({ type: st.paused ? 'resume' : 'pause' });
  },

  resetSimulation: () => {
    set({ thoughts: [], actions: [], showPostMortem: false, lastError: null });
    activeAdapter?.sendCommand({ type: 'reset' });
  },

  setSpeed: (speed) => {
    if (get().adapterMode === 'replay' && activeAdapter instanceof ReplayAdapter) {
      activeAdapter.setSpeed(speed);
      return;
    }
    activeAdapter?.sendCommand({ type: 'set_speed', speed });
  },

  setHitlGate: (enabled) => {
    activeAdapter?.sendCommand({ type: 'set_hitl_gate', enabled });
  },

  injectCrisis: (eventType, targetNode) => {
    activeAdapter?.sendCommand({
      type: 'inject_event',
      event_type: eventType,
      target_node: targetNode ?? null,
    });
  },

  executeHumanAction: (tool, args) => {
    activeAdapter?.sendCommand({ type: 'human_action', tool, args });
  },

  resolveApproval: (requestId, approved) => {
    activeAdapter?.sendCommand({
      type: 'approval_decision',
      request_id: requestId,
      approved,
    });
  },

  exportReplay: () => {
    activeAdapter?.sendCommand({ type: 'export_replay' });
  },

  loadReplay: (replay, options) => {
    if (activeAdapter) activeAdapter.disconnect();
    thoughtSeq = 0;
    actionSeq = 0;
    const adapter = new ReplayAdapter(
      replay,
      (event) => get().applyServerEvent(event),
      (status) => set({ connectionStatus: status }),
      {
        onProgress: (progress) => set({ replayProgress: progress }),
        onResetState: () =>
          set({
            thoughts: [],
            actions: [],
            showPostMortem: false,
            lastError: null,
          }),
      },
    );
    activeAdapter = adapter;
    set({
      adapterMode: 'replay',
      selectedScenarioId: replay.scenario_id,
      replayMeta: {
        id: replay.id,
        scenarioName: replay.scenario_name,
        provider: replay.provider,
        model: replay.model,
      },
      lastExportedReplay: replay,
    });
    adapter.connect();
    if (options?.autoPlay) {
      adapter.play();
    }
  },

  returnToLive: () => {
    if (get().backendAvailable) {
      get().connectWebSocket();
    } else {
      get().connectStandalone();
    }
  },

  replayPlay: () => {
    if (activeAdapter instanceof ReplayAdapter) activeAdapter.play();
  },

  replayPause: () => {
    if (activeAdapter instanceof ReplayAdapter) activeAdapter.pause();
  },

  replaySeek: (index) => {
    if (activeAdapter instanceof ReplayAdapter) activeAdapter.seek(index);
  },

  replayStep: (dir) => {
    if (activeAdapter instanceof ReplayAdapter) {
      if (dir === 1) activeAdapter.stepForward();
      else activeAdapter.stepBackward();
    }
  },

  replaySetSpeed: (speed) => {
    if (activeAdapter instanceof ReplayAdapter) activeAdapter.setSpeed(speed);
  },

  applyServerEvent: (event) => {
    const soundEnabled = get().soundEnabled;

    switch (event.type) {
      case 'state_snapshot': {
        const isFresh = event.data.tick === 0;
        set((s) => ({
          state: event.data,
          ...(isFresh
            ? {
                thoughts: [],
                actions: [],
                showPostMortem: false,
                selectedNodeId:
                  s.selectedNodeId && event.data.nodes[s.selectedNodeId]
                    ? s.selectedNodeId
                    : null,
              }
            : {}),
        }));
        break;
      }

      case 'state_diff': {
        set((s) => {
          if (!s.state) return s;
          return {
            state: {
              ...s.state,
              tick: event.data.tick,
              nodes: event.data.nodes,
              links: event.data.links,
              pending_approvals: event.data.pending_approvals,
              metrics: event.data.metrics,
              mitre_observations: event.data.mitre_observations,
            },
          };
        });
        break;
      }

      case 'siem_log': {
        if (event.data.severity === 'critical') {
          playAlertSound('critical', soundEnabled);
        }
        set((s) => {
          if (!s.state) return s;
          if (s.state.siem_logs.some((e) => e.id === event.data.id)) return s;
          const nextLogs = [...s.state.siem_logs, event.data].slice(-200);
          return {
            state: {
              ...s.state,
              siem_logs: nextLogs,
            },
          };
        });
        break;
      }

      case 'agent_thought': {
        thoughtSeq += 1;
        const entry: ThoughtEntry = {
          ...event.data,
          id: `thought-${thoughtSeq}`,
        };
        set((s) => ({
          thoughts: [entry, ...s.thoughts].slice(0, 80),
        }));
        break;
      }

      case 'agent_action': {
        actionSeq += 1;
        const tick = get().state?.tick ?? 0;
        const entry: ActionEntry = {
          ...event.data,
          id: `action-${actionSeq}`,
          tick,
        };
        set((s) => ({
          actions: [entry, ...s.actions].slice(0, 120),
        }));
        break;
      }

      case 'approval_requested': {
        playAlertSound('hitl', soundEnabled);
        set((s) => {
          if (!s.state) return s;
          const exists = s.state.pending_approvals.some((r) => r.id === event.data.id);
          if (exists) return s;
          return {
            state: {
              ...s.state,
              pending_approvals: [...s.state.pending_approvals, event.data],
            },
          };
        });
        break;
      }

      case 'metrics_update': {
        set((s) => {
          if (!s.state) return s;
          return {
            state: {
              ...s.state,
              metrics: event.data,
            },
          };
        });
        break;
      }

      case 'simulation_ended': {
        playAlertSound('victory', soundEnabled);
        set((s) => {
          if (!s.state) return { showPostMortem: true };
          return {
            state: {
              ...s.state,
              ended: true,
              running: false,
              winner: event.data.winner,
              end_reason: event.data.reason,
              postmortem: event.data.postmortem,
            },
            showPostMortem: true,
          };
        });
        break;
      }

      case 'replay_exported': {
        set({ lastExportedReplay: event.data.replay });
        downloadTextFile(
          event.data.filename,
          JSON.stringify(event.data.replay, null, 2),
          'application/json',
        );
        void get().fetchReplays();
        break;
      }

      case 'error': {
        set({ lastError: event.data.message });
        break;
      }
    }
  },
}));
