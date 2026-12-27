import { create } from 'zustand';
import type { DataSourceAdapter } from '../adapters/DataSourceAdapter';
import { ReplayAdapter, type ReplayProgress } from '../adapters/ReplayAdapter';
import { StandaloneDemoAdapter } from '../adapters/StandaloneDemoAdapter';
import { WebSocketAdapter } from '../adapters/WebSocketAdapter';
import { STANDALONE_SCENARIO_SUMMARIES } from '../standalone/scenarios';
import {
  formatActionCaption,
  formatCrisisCaption,
  mapEventToEffects,
  mapEventToNodeBubbles,
  type NodeToastBubble,
  type TacticalCaption,
  type TacticalEffect,
} from '../types/effects';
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

  // Phase 5 — Canvas-First UI, Effects & Tactical Caption
  warRoomOpen: boolean;
  siemOpen: boolean;
  unreadSiemCount: number;
  visualEffects: TacticalEffect[];
  nodeBubbles: Record<string, NodeToastBubble>;
  compromisedCredNodes: string[];
  exfiltratedNodes: string[];
  tacticalCaption: TacticalCaption | null;
  captionThinkingOpen: boolean;
  lastActivityTeam: 'red' | 'blue' | null;
  lastActivityAt: number;
  nextExpectedTeam: 'red' | 'blue';
  lastServerEventAt: number;

  // Actions
  setSelectedScenarioId: (id: string) => void;
  setSelectedModeAndModel: (mode: Exclude<SimulationMode, 'replay'>, model?: string) => void;
  setSiemFilter: (filter: SiemFilter) => void;
  setWarRoomTab: (tab: WarRoomTab) => void;
  setSelectedNodeId: (nodeId: string | null) => void;
  setShowPostMortem: (show: boolean) => void;
  setWarRoomOpen: (open: boolean) => void;
  toggleWarRoom: () => void;
  setSiemOpen: (open: boolean) => void;
  toggleSiem: () => void;
  setCaptionThinkingOpen: (open: boolean) => void;
  clearVisualEffects: () => void;
  removeVisualEffect: (id: string) => void;
  pushVisualEffects: (effects: Omit<TacticalEffect, 'id' | 'createdAt'>[]) => void;
  pushNodeBubbles: (bubbles: Omit<NodeToastBubble, 'id' | 'createdAt'>[]) => void;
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
let effectSeq = 0;
let bubbleSeq = 0;
let captionSeq = 0;
let suppressVisualEffects = false;
const effectTimers = new Map<string, ReturnType<typeof setTimeout>>();
const bubbleTimers = new Map<string, ReturnType<typeof setTimeout>>();

function clearAllEffectTimers(): void {
  for (const timer of effectTimers.values()) {
    clearTimeout(timer);
  }
  effectTimers.clear();
  for (const timer of bubbleTimers.values()) {
    clearTimeout(timer);
  }
  bubbleTimers.clear();
}

function deriveCompromisedCredNodes(state: SimulationState): string[] {
  const revoked = new Set(state.revoked_credentials ?? []);
  const nodes = new Set<string>();
  for (const cred of state.harvested_credentials ?? []) {
    if (revoked.has(cred)) continue;
    const src = cred.split('->')[0];
    if (src) nodes.add(src);
  }
  return Array.from(nodes);
}

function extractCredSourceNodes(rawList: unknown): string[] {
  if (!Array.isArray(rawList)) return [];
  const out: string[] = [];
  for (const item of rawList) {
    if (typeof item !== 'string') continue;
    const src = item.split('->')[0];
    if (src) out.push(src);
  }
  return out;
}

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

  // Phase 5 defaults (drawers closed by default for canvas-first)
  warRoomOpen: false,
  siemOpen: false,
  unreadSiemCount: 0,
  visualEffects: [],
  nodeBubbles: {},
  compromisedCredNodes: [],
  exfiltratedNodes: [],
  tacticalCaption: null,
  captionThinkingOpen: false,
  lastActivityTeam: null,
  lastActivityAt: 0,
  nextExpectedTeam: 'red',
  lastServerEventAt: 0,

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
  setWarRoomOpen: (open) => set({ warRoomOpen: open }),
  toggleWarRoom: () => set((s) => ({ warRoomOpen: !s.warRoomOpen })),
  setSiemOpen: (open) =>
    set((s) => ({
      siemOpen: open,
      unreadSiemCount: open ? 0 : s.unreadSiemCount,
    })),
  toggleSiem: () =>
    set((s) => {
      const next = !s.siemOpen;
      return {
        siemOpen: next,
        unreadSiemCount: next ? 0 : s.unreadSiemCount,
      };
    }),
  setCaptionThinkingOpen: (open) => set({ captionThinkingOpen: open }),
  clearVisualEffects: () => {
    clearAllEffectTimers();
    set({ visualEffects: [], nodeBubbles: {} });
  },
  removeVisualEffect: (id) => {
    const timer = effectTimers.get(id);
    if (timer !== undefined) {
      clearTimeout(timer);
      effectTimers.delete(id);
    }
    set((s) => ({
      visualEffects: s.visualEffects.filter((eff) => eff.id !== id),
    }));
  },
  pushVisualEffects: (effects) => {
    if (effects.length === 0) return;
    const now = Date.now();
    const created: TacticalEffect[] = effects.map((eff) => {
      effectSeq += 1;
      const id = `fx-${effectSeq}`;
      const duration = Math.max(400, eff.durationMs);
      const timer = setTimeout(() => {
        effectTimers.delete(id);
        set((s) => ({
          visualEffects: s.visualEffects.filter((item) => item.id !== id),
        }));
      }, duration);
      effectTimers.set(id, timer);
      return {
        ...eff,
        id,
        createdAt: now,
      };
    });
    set((s) => ({
      visualEffects: [...s.visualEffects, ...created].slice(-18),
    }));
  },
  pushNodeBubbles: (bubbles) => {
    if (bubbles.length === 0) return;
    const now = Date.now();
    const updates: Record<string, NodeToastBubble> = {};
    for (const b of bubbles) {
      const prevTimer = bubbleTimers.get(b.nodeId);
      if (prevTimer !== undefined) {
        clearTimeout(prevTimer);
      }
      bubbleSeq += 1;
      const id = `bubble-${bubbleSeq}`;
      const duration = Math.max(800, b.durationMs);
      const nodeId = b.nodeId;
      const timer = setTimeout(() => {
        bubbleTimers.delete(nodeId);
        set((s) => {
          if (s.nodeBubbles[nodeId]?.id !== id) return s;
          const next = { ...s.nodeBubbles };
          delete next[nodeId];
          return { nodeBubbles: next };
        });
      }, duration);
      bubbleTimers.set(nodeId, timer);
      updates[nodeId] = {
        ...b,
        id,
        createdAt: now,
      };
    }
    set((s) => ({
      nodeBubbles: {
        ...s.nodeBubbles,
        ...updates,
      },
    }));
  },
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
    clearAllEffectTimers();
    const wsAdapter = new WebSocketAdapter(
      (event) => get().applyServerEvent(event),
      (status) => set({ connectionStatus: status }),
    );
    activeAdapter = wsAdapter;
    set({
      adapterMode: 'websocket',
      replayMeta: null,
      replayProgress: null,
      visualEffects: [],
      lastError: null,
    });
    wsAdapter.connect();
  },

  connectStandalone: () => {
    if (activeAdapter) {
      activeAdapter.disconnect();
    }
    clearAllEffectTimers();
    const adapter = new StandaloneDemoAdapter(
      (event) => get().applyServerEvent(event),
      (status) => set({ connectionStatus: status }),
    );
    activeAdapter = adapter;
    set({
      adapterMode: 'standalone',
      replayMeta: null,
      replayProgress: null,
      visualEffects: [],
      lastError: null,
    });
    adapter.connect();
  },

  disconnectAdapter: () => {
    if (activeAdapter) {
      activeAdapter.disconnect();
      activeAdapter = null;
    }
    clearAllEffectTimers();
    set({ connectionStatus: 'disconnected', visualEffects: [] });
  },

  startSimulation: (scenarioId) => {
    const sid = scenarioId ?? get().selectedScenarioId;
    const useStandalone = !get().backendAvailable || isStandaloneBuild();
    const mode = useStandalone ? 'demo' : get().selectedMode;
    const model = !useStandalone && mode === 'ollama' ? get().selectedModel : null;
    clearAllEffectTimers();
    set({
      selectedScenarioId: sid,
      thoughts: [],
      actions: [],
      visualEffects: [],
      nodeBubbles: {},
      compromisedCredNodes: [],
      exfiltratedNodes: [],
      tacticalCaption: null,
      captionThinkingOpen: false,
      unreadSiemCount: 0,
      lastActivityTeam: null,
      lastActivityAt: 0,
      nextExpectedTeam: 'red',
      lastServerEventAt: Date.now(),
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
    clearAllEffectTimers();
    set({
      thoughts: [],
      actions: [],
      visualEffects: [],
      nodeBubbles: {},
      compromisedCredNodes: [],
      exfiltratedNodes: [],
      tacticalCaption: null,
      captionThinkingOpen: false,
      unreadSiemCount: 0,
      lastActivityTeam: null,
      lastActivityAt: 0,
      nextExpectedTeam: 'red',
      showPostMortem: false,
      lastError: null,
    });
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
    clearAllEffectTimers();
    thoughtSeq = 0;
    actionSeq = 0;
    const adapter = new ReplayAdapter(
      replay,
      (event) => get().applyServerEvent(event),
      (status) => set({ connectionStatus: status }),
      {
        onProgress: (progress) => set({ replayProgress: progress }),
        onResetState: () => {
          clearAllEffectTimers();
          set({
            thoughts: [],
            actions: [],
            visualEffects: [],
            nodeBubbles: {},
            compromisedCredNodes: [],
            exfiltratedNodes: [],
            tacticalCaption: null,
            captionThinkingOpen: false,
            unreadSiemCount: 0,
            lastActivityTeam: null,
            lastActivityAt: 0,
            nextExpectedTeam: 'red',
            showPostMortem: false,
            lastError: null,
          });
        },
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
      visualEffects: [],
      nodeBubbles: {},
      captionThinkingOpen: false,
    });
    adapter.connect();
    if (options?.autoPlay) {
      adapter.play();
    }
  },

  returnToLive: () => {
    clearAllEffectTimers();
    set({
      state: null,
      thoughts: [],
      actions: [],
      visualEffects: [],
      nodeBubbles: {},
      compromisedCredNodes: [],
      exfiltratedNodes: [],
      tacticalCaption: null,
      captionThinkingOpen: false,
      unreadSiemCount: 0,
      selectedNodeId: null,
      showPostMortem: false,
      lastActivityTeam: null,
      lastActivityAt: 0,
      nextExpectedTeam: 'red',
      lastError: null,
    });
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
    if (!(activeAdapter instanceof ReplayAdapter)) return;
    get().clearVisualEffects();
    const prog = activeAdapter.getProgress();
    if (index >= prog.totalEvents - 1 && prog.playing) {
      activeAdapter.pause();
    }
    suppressVisualEffects = true;
    try {
      activeAdapter.seek(index);
    } finally {
      suppressVisualEffects = false;
    }
  },

  replayStep: (dir) => {
    if (!(activeAdapter instanceof ReplayAdapter)) return;
    if (dir === 1) {
      activeAdapter.stepForward();
      return;
    }
    get().clearVisualEffects();
    suppressVisualEffects = true;
    try {
      activeAdapter.stepBackward();
    } finally {
      suppressVisualEffects = false;
    }
  },

  replaySetSpeed: (speed) => {
    if (activeAdapter instanceof ReplayAdapter) activeAdapter.setSpeed(speed);
  },

  applyServerEvent: (event) => {
    const soundEnabled = get().soundEnabled;
    if (!suppressVisualEffects) {
      set({ lastServerEventAt: Date.now() });
    }

    switch (event.type) {
      case 'state_snapshot': {
        const isFresh = event.data.tick === 0;
        if (isFresh) {
          clearAllEffectTimers();
        }
        const compromisedCredNodes = deriveCompromisedCredNodes(event.data);
        const exfiltratedNodes = [...(event.data.exfiltrated_nodes ?? [])];
        set((s) => ({
          state: event.data,
          compromisedCredNodes,
          exfiltratedNodes,
          ...(isFresh
            ? {
                thoughts: [],
                actions: [],
                visualEffects: [],
                nodeBubbles: {},
                tacticalCaption: null,
                captionThinkingOpen: false,
                unreadSiemCount: 0,
                lastActivityTeam: null,
                lastActivityAt: 0,
                nextExpectedTeam: 'red',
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
        if (event.data.severity === 'critical' && !suppressVisualEffects) {
          playAlertSound('critical', soundEnabled);
        }
        const isCrisis = event.data.source.startsWith('GameMaster');
        set((s) => {
          if (!s.state) return s;
          if (s.state.siem_logs.some((e) => e.id === event.data.id)) return s;
          const nextLogs = [...s.state.siem_logs, event.data].slice(-200);
          let nextCaption = s.tacticalCaption;
          if (isCrisis) {
            captionSeq += 1;
            nextCaption = {
              id: `cap-${captionSeq}`,
              tick: event.data.tick,
              team: 'system',
              text: formatCrisisCaption(event.data, s.state.nodes),
              targetNodeId: event.data.node_id,
              ok: true,
              mitreTechniqueId: event.data.mitre_technique,
              thoughtId: null,
              createdAt: Date.now(),
            };
          }
          return {
            state: {
              ...s.state,
              siem_logs: nextLogs,
            },
            tacticalCaption: nextCaption,
            unreadSiemCount:
              !s.siemOpen && !suppressVisualEffects ? s.unreadSiemCount + 1 : s.unreadSiemCount,
          };
        });
        if (isCrisis && !suppressVisualEffects) {
          get().pushVisualEffects(mapEventToEffects(event, get().state));
          get().pushNodeBubbles(mapEventToNodeBubbles(event, get().state));
        }
        break;
      }

      case 'agent_thought': {
        thoughtSeq += 1;
        const entry: ThoughtEntry = {
          ...event.data,
          id: `thought-${thoughtSeq}`,
        };
        const isRedOrBlue = event.data.team === 'red' || event.data.team === 'blue';
        set((s) => ({
          thoughts: [entry, ...s.thoughts].slice(0, 80),
          ...(isRedOrBlue
            ? {
                lastActivityTeam: event.data.team as 'red' | 'blue',
                lastActivityAt: Date.now(),
                nextExpectedTeam: event.data.team === 'red' ? 'blue' : 'red',
              }
            : {}),
        }));
        break;
      }

      case 'agent_action': {
        actionSeq += 1;
        captionSeq += 1;
        const current = get();
        const tick = current.state?.tick ?? 0;
        const action = event.data;
        const entry: ActionEntry = {
          ...action,
          id: `action-${actionSeq}`,
          tick,
        };

        // Link to corresponding thought for the compact thinking bubble
        const linkedThought =
          current.thoughts.find((t) => t.team === action.team && t.tick === tick) ??
          current.thoughts.find(
            (t) => t.team === action.team && Math.abs(t.tick - tick) <= 1,
          ) ??
          null;

        const caption: TacticalCaption = {
          id: `cap-${captionSeq}`,
          tick,
          team: action.team,
          text: formatActionCaption(action, current.state?.nodes ?? {}),
          tool: action.tool,
          targetNodeId: action.target_node,
          ok: action.ok,
          mitreTechniqueId: action.mitre_technique_id,
          thoughtId: linkedThought?.id ?? null,
          createdAt: Date.now(),
        };

        set((s) => {
          const credSet = new Set(s.compromisedCredNodes);
          const exfilSet = new Set(s.exfiltratedNodes);
          const args = action.args ?? {};
          const targetId =
            action.target_node ??
            (typeof args.target_node === 'string'
              ? args.target_node
              : typeof args.node_id === 'string'
                ? args.node_id
                : null);

          if (action.ok) {
            if (action.tool === 'harvest_credentials') {
              if (targetId) credSet.add(targetId);
              for (const src of extractCredSourceNodes(action.details?.harvested)) {
                credSet.add(src);
              }
            } else if (action.tool === 'revoke_credentials') {
              if (targetId) credSet.delete(targetId);
              for (const src of extractCredSourceNodes(action.details?.revoked)) {
                credSet.delete(src);
              }
            } else if (action.tool === 'restore_host' || action.tool === 'restore_backup') {
              if (targetId) {
                credSet.delete(targetId);
                exfilSet.delete(targetId);
              }
            } else if (action.tool === 'exfiltrate_data') {
              if (targetId) exfilSet.add(targetId);
            }
          }

          const isRedOrBlue = action.team === 'red' || action.team === 'blue';
          return {
            actions: [entry, ...s.actions].slice(0, 120),
            compromisedCredNodes: Array.from(credSet),
            exfiltratedNodes: Array.from(exfilSet),
            tacticalCaption: caption,
            ...(isRedOrBlue
              ? {
                  lastActivityTeam: action.team as 'red' | 'blue',
                  lastActivityAt: Date.now(),
                }
              : {}),
          };
        });

        if (!suppressVisualEffects) {
          get().pushVisualEffects(mapEventToEffects(event, get().state));
          get().pushNodeBubbles(mapEventToNodeBubbles(event, get().state));
        }
        break;
      }

      case 'approval_requested': {
        if (!suppressVisualEffects) {
          playAlertSound('hitl', soundEnabled);
        }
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
        if (!suppressVisualEffects) {
          playAlertSound('victory', soundEnabled);
        }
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
