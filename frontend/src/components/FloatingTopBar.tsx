import React, { useEffect, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ChevronDown,
  Download,
  FileBarChart2,
  FolderOpen,
  Pause,
  Play,
  Radio,
  RotateCcw,
  Shield,
  ShieldAlert,
  Upload,
  Volume2,
  VolumeX,
  Zap,
} from 'lucide-react';
import { getShortScenarioLabel, isHeuristicMode } from '../types/effects';
import type { CrisisEventType, ReplayFile, SimulationMode } from '../types/simulation';
import { useSimulationStore } from '../store/useSimulationStore';

const CRISIS_INJECTIONS: { id: CrisisEventType; label: string; desc: string }[] = [
  { id: 'phishing_click', label: 'Mail phishing cliqué', desc: 'Compromet un poste interne' },
  { id: 'infected_usb', label: 'Clé USB infectée', desc: 'Initial access média amovible' },
  { id: 'dmz_zero_day', label: 'Faille Zero-Day DMZ', desc: 'Injecte une CVE critique DMZ' },
  {
    id: 'ransomware_countdown',
    label: 'Compte à rebours Ransomware',
    desc: 'Chiffrement forcé dans 12 ticks',
  },
];

const DEFCON_STYLES: Record<number, string> = {
  5: 'border-emerald-500/40 bg-emerald-500/12 text-emerald-300',
  4: 'border-cyan-500/40 bg-cyan-500/12 text-cyan-200',
  3: 'border-amber-500/45 bg-amber-500/15 text-amber-200',
  2: 'border-orange-500/50 bg-orange-500/15 text-orange-200',
  1: 'border-rose-500/60 bg-rose-500/20 text-rose-200 animate-pulse',
};

type OpenMenu = 'config' | 'telemetry' | 'crisis' | null;

export function FloatingTopBar() {
  const {
    connectionStatus,
    backendAvailable,
    adapterMode,
    scenarios,
    selectedScenarioId,
    selectedMode,
    selectedModel,
    ollamaStatus,
    availableReplays,
    replayMeta,
    state,
    soundEnabled,
    setSelectedScenarioId,
    setSelectedModeAndModel,
    startSimulation,
    togglePause,
    resetSimulation,
    setSpeed,
    setHitlGate,
    injectCrisis,
    exportReplay,
    loadReplay,
    loadReplayById,
    fetchReplays,
    returnToLive,
    setShowPostMortem,
    toggleSound,
  } = useSimulationStore();

  const [openMenu, setOpenMenu] = useState<OpenMenu>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const barRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const handleOutsideClick = (e: MouseEvent) => {
      if (barRef.current && !barRef.current.contains(e.target as Node)) {
        setOpenMenu(null);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpenMenu(null);
      }
    };
    window.addEventListener('mousedown', handleOutsideClick);
    window.addEventListener('keydown', handleKey);
    return () => {
      window.removeEventListener('mousedown', handleOutsideClick);
      window.removeEventListener('keydown', handleKey);
    };
  }, []);

  const toggleMenu = (menu: Exclude<OpenMenu, null>) => {
    setOpenMenu((curr) => {
      const next = curr === menu ? null : menu;
      if (next === 'config') {
        void fetchReplays();
      }
      return next;
    });
  };

  const metrics = state?.metrics;
  const defcon = metrics?.defcon ?? 5;
  const sla = metrics?.sla_percent ?? 100;
  const threat = metrics?.threat_score ?? 0;
  const loss = metrics?.financial_loss_eur ?? 0;
  const mttd = metrics?.mttd_seconds;
  const mttr = metrics?.mttr_seconds;
  const countdown = metrics?.ransomware_countdown_ticks;

  const isLiveRunning = Boolean(state && !state.ended && !state.paused);
  const heuristic = isHeuristicMode(adapterMode, state, replayMeta);

  const shortScenario = getShortScenarioLabel(
    state?.scenario_id ?? selectedScenarioId,
    state?.scenario_name ?? scenarios.find((s) => s.id === selectedScenarioId)?.name,
  );

  const modeBadgeLabel =
    adapterMode === 'replay'
      ? 'Replay'
      : adapterMode === 'standalone'
        ? 'Demo'
        : selectedMode === 'ollama'
          ? 'Ollama'
          : selectedMode === 'gemini'
            ? 'Gemini'
            : selectedMode === 'openai'
              ? 'OpenAI'
              : 'Demo';

  const modeBadgeClass =
    adapterMode === 'replay'
      ? 'border-fuchsia-500/35 bg-fuchsia-500/12 text-fuchsia-200'
      : selectedMode === 'ollama' && backendAvailable
        ? 'border-emerald-500/35 bg-emerald-500/12 text-emerald-200'
        : 'border-cyan-500/35 bg-cyan-500/12 text-cyan-200';

  const statusDotColor =
    connectionStatus === 'connected'
      ? 'bg-emerald-400'
      : connectionStatus === 'connecting'
        ? 'bg-amber-400 animate-pulse'
        : 'bg-rose-500';

  const slaBarColor =
    sla >= 80 ? 'bg-emerald-400' : sla >= 55 ? 'bg-amber-400' : 'bg-rose-500';
  const slaTextColor =
    sla >= 80 ? 'text-emerald-300' : sla >= 55 ? 'text-amber-200' : 'text-rose-300';

  const handleModeChange = (value: string) => {
    if (value.startsWith('ollama::')) {
      setSelectedModeAndModel('ollama', value.slice('ollama::'.length));
    } else {
      setSelectedModeAndModel(value as Exclude<SimulationMode, 'replay'>);
    }
  };

  const baseOllamaModels = ['gemma4:12b', 'qwen3.5:4b'];
  const extraOllamaModels = (ollamaStatus?.installed_models ?? []).filter(
    (m) => !baseOllamaModels.includes(m),
  );
  const ollamaModels = [...baseOllamaModels, ...extraOllamaModels];
  const modeSelectValue =
    selectedMode === 'ollama' ? `ollama::${selectedModel}` : selectedMode;

  const handleReplayUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as ReplayFile;
      if (parsed && parsed.schema_version === '1.0' && Array.isArray(parsed.events)) {
        loadReplay(parsed, { autoPlay: true });
        setOpenMenu(null);
      }
    } catch {
      // Ignore malformed JSON files cleanly
    } finally {
      e.target.value = '';
    }
  };

  const currentSpeed = state?.speed ?? 1;
  const hitlEnabled = state?.hitl_gate_enabled ?? true;

  return (
    <header
      ref={barRef}
      className="pointer-events-none fixed inset-x-4 top-4 z-30 flex items-start justify-between gap-4"
    >
      {/* 1. LEFT ISLAND — Context & Configuration Popover */}
      <div className="pointer-events-auto relative">
        <button
          type="button"
          onClick={() => toggleMenu('config')}
          aria-expanded={openMenu === 'config'}
          aria-label="Contexte et configuration"
          className="flex h-11 items-center gap-2.5 rounded-full border border-slate-700/55 bg-[#0B1120]/78 px-3.5 shadow-[0_8px_32px_rgba(0,0,0,0.45)] backdrop-blur-xl transition hover:border-slate-500/70 cursor-pointer"
        >
          <span className="flex h-7 w-7 items-center justify-center rounded-full border border-cyan-500/40 bg-cyan-500/12 text-cyan-300">
            <Shield className="h-3.5 w-3.5" />
          </span>
          <span className="flex items-center gap-1.5 whitespace-nowrap text-xs font-bold tracking-wider text-slate-100">
            <span>AEGIS-SOC</span>
            <span
              className={`h-1.5 w-1.5 rounded-full ${statusDotColor}`}
              title={
                !backendAvailable
                  ? 'Mode autonome (0 backend requis)'
                  : `Connexion: ${connectionStatus}`
              }
            />
          </span>
          <span className="h-4 w-px bg-slate-700/60" />
          <span className="whitespace-nowrap text-xs font-medium text-slate-300">
            {shortScenario}
          </span>
          <span
            className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full border px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wide ${modeBadgeClass}`}
          >
            {backendAvailable && selectedMode === 'ollama' && adapterMode !== 'replay' && (
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  ollamaStatus?.available ? 'bg-emerald-400' : 'bg-amber-400'
                }`}
              />
            )}
            {modeBadgeLabel}
          </span>
          <ChevronDown
            className={`h-3.5 w-3.5 text-slate-400 transition-transform ${
              openMenu === 'config' ? 'rotate-180 text-cyan-300' : ''
            }`}
          />
        </button>

        {openMenu === 'config' && (
          <div
            role="dialog"
            aria-label="Configuration"
            className="absolute left-0 top-14 w-[320px] rounded-2xl border border-slate-700/60 bg-[#0B1120]/94 p-3.5 shadow-2xl backdrop-blur-2xl"
          >
            <div className="mb-3 flex items-center justify-between">
              <span className="font-mono text-[10px] font-semibold uppercase tracking-widest text-slate-400">
                Configuration
              </span>
              {adapterMode === 'replay' && (
                <button
                  type="button"
                  onClick={() => {
                    returnToLive();
                    setOpenMenu(null);
                  }}
                  className="inline-flex items-center gap-1 rounded-full border border-emerald-500/40 bg-emerald-500/15 px-2 py-0.5 text-[10px] font-medium text-emerald-200 hover:bg-emerald-500/25 cursor-pointer"
                >
                  <Radio className="h-3 w-3" />
                  {backendAvailable ? 'Retour Live' : 'Retour Demo'}
                </button>
              )}
            </div>

            {/* Scenarios */}
            <div className="space-y-1.5">
              <label
                htmlFor="cfg-scenario"
                className="block text-[11px] font-medium text-slate-300"
              >
                Scénario de crise
              </label>
              <select
                id="cfg-scenario"
                aria-label="Sélectionner un scénario"
                value={selectedScenarioId}
                onChange={(e) => {
                  const nextId = e.target.value;
                  setSelectedScenarioId(nextId);
                  if (state) {
                    startSimulation(nextId);
                    setOpenMenu(null);
                  }
                }}
                className="h-9 w-full rounded-lg border border-slate-700/70 bg-[#070B14] px-2.5 text-xs text-slate-100 focus:border-cyan-500/60 focus:outline-none"
              >
                {scenarios.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>

            {/* AI Provider */}
            <div className="mt-3 space-y-1.5">
              <label
                htmlFor="cfg-provider"
                className="block text-[11px] font-medium text-slate-300"
              >
                Moteur IA / Provider
              </label>
              <select
                id="cfg-provider"
                aria-label="Sélectionner le mode IA"
                value={backendAvailable ? modeSelectValue : 'demo'}
                onChange={(e) => handleModeChange(e.target.value)}
                className="h-9 w-full rounded-lg border border-slate-700/70 bg-[#070B14] px-2.5 text-xs text-slate-100 focus:border-cyan-500/60 focus:outline-none"
              >
                <option value="demo">
                  {backendAvailable ? 'Demo · Heuristique' : 'Demo · Autonome'}
                </option>
                {ollamaModels.map((m) => (
                  <option key={m} value={`ollama::${m}`} disabled={!backendAvailable}>
                    Ollama · {m}
                    {backendAvailable ? '' : ' (Local requis)'}
                  </option>
                ))}
                <option value="gemini" disabled={!backendAvailable}>
                  Gemini · Cloud{backendAvailable ? '' : ' (Local requis)'}
                </option>
                <option value="openai" disabled={!backendAvailable}>
                  OpenAI · Compat{backendAvailable ? '' : ' (Local requis)'}
                </option>
              </select>
            </div>

            {/* Toggles */}
            <div className="mt-3 grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setHitlGate(!hitlEnabled)}
                className={`flex items-center justify-center gap-1.5 rounded-lg border px-2.5 py-2 text-[11px] font-medium transition cursor-pointer ${
                  hitlEnabled
                    ? 'border-amber-500/50 bg-amber-500/15 text-amber-200'
                    : 'border-slate-700/60 bg-[#070B14]/70 text-slate-400 hover:text-slate-200'
                }`}
              >
                <ShieldAlert className="h-3.5 w-3.5" />
                <span>HITL {hitlEnabled ? 'ON' : 'OFF'}</span>
              </button>

              <button
                type="button"
                onClick={toggleSound}
                className={`flex items-center justify-center gap-1.5 rounded-lg border px-2.5 py-2 text-[11px] font-medium transition cursor-pointer ${
                  soundEnabled
                    ? 'border-cyan-500/50 bg-cyan-500/15 text-cyan-200'
                    : 'border-slate-700/60 bg-[#070B14]/70 text-slate-400 hover:text-slate-200'
                }`}
              >
                {soundEnabled ? (
                  <Volume2 className="h-3.5 w-3.5" />
                ) : (
                  <VolumeX className="h-3.5 w-3.5" />
                )}
                <span>Son {soundEnabled ? 'ON' : 'OFF'}</span>
              </button>
            </div>

            {/* Replays */}
            <div className="mt-3 border-t border-slate-700/50 pt-3">
              <div className="mb-1.5 flex items-center justify-between text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                <span className="flex items-center gap-1.5">
                  <FolderOpen className="h-3 w-3 text-cyan-400" />
                  {backendAvailable ? 'Replays serveur' : 'Replays gemma4:12b'} (
                  {availableReplays.length})
                </span>
              </div>
              <div className="max-h-36 space-y-1 overflow-y-auto pr-0.5">
                {availableReplays.length === 0 ? (
                  <div className="rounded-lg bg-[#070B14]/70 px-2.5 py-2 text-[11px] text-slate-500">
                    Aucun replay disponible.
                  </div>
                ) : (
                  availableReplays.map((r) => (
                    <button
                      key={r.id}
                      type="button"
                      onClick={() => {
                        void loadReplayById(r.id, { autoPlay: true });
                        setOpenMenu(null);
                      }}
                      className="flex w-full items-center justify-between gap-2 rounded-lg border border-slate-800 bg-[#070B14]/80 px-2.5 py-2 text-left transition hover:border-cyan-500/45 hover:bg-cyan-500/10 cursor-pointer"
                    >
                      <div className="min-w-0">
                        <div className="truncate text-[11px] font-medium text-slate-100">
                          {getShortScenarioLabel(r.scenario_id ?? r.id, r.scenario_name ?? undefined)}
                          {' · '}
                          <span className="text-slate-400">{r.model}</span>
                        </div>
                        <div className="font-mono text-[9.5px] text-slate-500">
                          {r.event_count} événements
                        </div>
                      </div>
                      <span
                        className={`shrink-0 rounded border px-1.5 py-0.5 font-mono text-[9px] font-bold uppercase ${
                          r.winner === 'blue'
                            ? 'border-cyan-500/40 bg-cyan-500/15 text-cyan-200'
                            : r.winner === 'red'
                              ? 'border-rose-500/40 bg-rose-500/15 text-rose-200'
                              : 'border-amber-500/40 bg-amber-500/15 text-amber-200'
                        }`}
                      >
                        {r.winner ? r.winner : '—'}
                      </span>
                    </button>
                  ))
                )}
              </div>

              <div className="mt-2 flex gap-2">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-slate-700/60 bg-slate-900/70 py-1.5 text-[11px] font-medium text-slate-200 transition hover:border-cyan-500/45 hover:text-cyan-200 cursor-pointer"
                >
                  <Upload className="h-3.5 w-3.5" />
                  Importer .json
                </button>
                <button
                  type="button"
                  disabled={!state || adapterMode === 'replay'}
                  onClick={() => {
                    exportReplay();
                    setOpenMenu(null);
                  }}
                  className="flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-slate-700/60 bg-slate-900/70 py-1.5 text-[11px] font-medium text-slate-200 transition hover:border-cyan-500/45 hover:text-cyan-200 disabled:opacity-35 cursor-pointer"
                >
                  <Download className="h-3.5 w-3.5" />
                  Exporter JSON
                </button>
              </div>
              <input
                ref={fileInputRef}
                type="file"
                accept="application/json"
                className="hidden"
                onChange={handleReplayUpload}
              />
            </div>
          </div>
        )}
      </div>

      {/* 2. CENTER ISLAND — 3 Vital KPIs + Telemetry Popover */}
      <div className="pointer-events-auto relative">
        <button
          type="button"
          onClick={() => toggleMenu('telemetry')}
          aria-expanded={openMenu === 'telemetry'}
          aria-label="Indicateurs vitaux et télémétrie"
          className="flex h-11 items-center gap-3.5 rounded-full border border-slate-700/55 bg-[#0B1120]/78 px-4 font-mono shadow-[0_8px_32px_rgba(0,0,0,0.45)] backdrop-blur-xl transition hover:border-slate-500/70 cursor-pointer"
        >
          <span
            className={`inline-flex items-center whitespace-nowrap rounded-full border px-2.5 py-0.5 text-[11px] font-bold tracking-wide ${
              DEFCON_STYLES[defcon] ?? DEFCON_STYLES[5]
            }`}
          >
            DEFCON {defcon}
          </span>

          <span className="h-4 w-px bg-slate-700/60" />

          <div className="flex items-center gap-2 whitespace-nowrap">
            <span className="text-[10px] uppercase tracking-wider text-slate-400">SLA</span>
            <div className="h-1.5 w-14 overflow-hidden rounded-full bg-slate-800">
              <div
                className={`h-full rounded-full transition-all duration-300 ${slaBarColor}`}
                style={{ width: `${Math.min(100, Math.max(0, sla))}%` }}
              />
            </div>
            <span className={`text-xs font-bold ${slaTextColor}`}>{sla.toFixed(1)}%</span>
          </div>

          <span className="h-4 w-px bg-slate-700/60" />

          <div className="flex items-center gap-1.5 whitespace-nowrap">
            <span className="text-[10px] uppercase tracking-wider text-slate-400">Pertes</span>
            <span className="text-xs font-bold text-amber-200">
              {Math.round(loss).toLocaleString('fr-FR')} €
            </span>
          </div>

          {countdown !== null && countdown !== undefined && (
            <>
              <span className="h-4 w-px bg-slate-700/60" />
              <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-full border border-rose-500/70 bg-rose-500/20 px-2 py-0.5 text-[10.5px] font-bold text-rose-200 animate-pulse">
                <AlertTriangle className="h-3 w-3" />
                T-{countdown}
              </span>
            </>
          )}
        </button>

        {openMenu === 'telemetry' && (
          <div
            role="dialog"
            aria-label="Télémétrie"
            className="absolute left-1/2 top-14 w-[312px] -translate-x-1/2 rounded-2xl border border-slate-700/60 bg-[#0B1120]/94 p-3.5 font-mono shadow-2xl backdrop-blur-2xl"
          >
            <div className="mb-3 flex items-center justify-between">
              <span className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-widest text-slate-400">
                <Activity className="h-3.5 w-3.5 text-cyan-400" />
                Télémétrie
              </span>
              {state && (
                <span className="text-[10px] text-slate-400">
                  Tick <strong className="text-slate-100">{state.tick}</strong>/{state.max_ticks} ·
                  Seed {state.seed}
                </span>
              )}
            </div>

            <div className="space-y-2.5">
              {/* Threat */}
              <div className="rounded-xl border border-slate-800/90 bg-[#070B14]/80 p-2.5">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="uppercase tracking-wider text-slate-400">Menace</span>
                  <span
                    className={`font-bold ${
                      threat >= 60
                        ? 'text-rose-300'
                        : threat >= 30
                          ? 'text-amber-300'
                          : 'text-cyan-300'
                    }`}
                  >
                    {threat}/100
                  </span>
                </div>
                <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                  <div
                    className={`h-full rounded-full transition-all duration-300 ${
                      threat >= 60
                        ? 'bg-rose-500'
                        : threat >= 30
                          ? 'bg-amber-400'
                          : 'bg-cyan-400'
                    }`}
                    style={{ width: `${Math.min(100, Math.max(0, threat))}%` }}
                  />
                </div>
              </div>

              {/* MTTD / MTTR */}
              <div className="grid grid-cols-2 gap-2">
                <div className="rounded-xl border border-slate-800/90 bg-[#070B14]/80 p-2.5">
                  <div className="text-[9.5px] uppercase tracking-wider text-slate-400">MTTD</div>
                  <div className="mt-0.5 text-sm font-bold text-slate-100">
                    {mttd !== null && mttd !== undefined ? `${mttd}s` : '—'}
                  </div>
                </div>
                <div className="rounded-xl border border-slate-800/90 bg-[#070B14]/80 p-2.5">
                  <div className="text-[9.5px] uppercase tracking-wider text-slate-400">MTTR</div>
                  <div className="mt-0.5 text-sm font-bold text-slate-100">
                    {mttr !== null && mttr !== undefined ? `${mttr}s` : '—'}
                  </div>
                </div>
              </div>

              {/* AI Engine Telemetry */}
              <div className="rounded-xl border border-slate-800/90 bg-[#070B14]/80 p-2.5">
                <div className="flex items-center justify-between text-[10px]">
                  <span className="uppercase tracking-wider text-slate-400">Moteur IA</span>
                  {heuristic ? (
                    <span className="rounded-full border border-cyan-500/35 bg-cyan-500/12 px-2 py-0.5 text-[10px] font-semibold text-cyan-200">
                      Heuristique (local)
                    </span>
                  ) : (
                    <span className="text-emerald-300">
                      {adapterMode === 'replay' ? replayMeta?.model : selectedModel}
                    </span>
                  )}
                </div>

                {!heuristic && metrics ? (
                  <div className="mt-2 grid grid-cols-3 gap-1.5 text-center text-[10px]">
                    <div className="rounded-lg bg-slate-900/70 px-1.5 py-1.5">
                      <div className="text-slate-500">Appels</div>
                      <div className="mt-0.5 font-bold text-slate-100">
                        {metrics.llm_calls_used}/{metrics.llm_calls_max}
                      </div>
                    </div>
                    <div className="rounded-lg bg-slate-900/70 px-1.5 py-1.5">
                      <div className="text-slate-500">Tokens</div>
                      <div className="mt-0.5 font-bold text-slate-100">
                        {metrics.total_tokens.toLocaleString('fr-FR')}
                      </div>
                    </div>
                    <div className="rounded-lg bg-slate-900/70 px-1.5 py-1.5">
                      <div className="text-slate-500">Débit</div>
                      <div className="mt-0.5 font-bold text-cyan-200">
                        {metrics.avg_tokens_per_sec > 0
                          ? `${metrics.avg_tokens_per_sec.toFixed(1)} t/s`
                          : '—'}
                      </div>
                    </div>
                  </div>
                ) : (
                  <p className="mt-1.5 font-sans text-[11px] text-slate-400">
                    Agents déterministes exécutés localement sans inférence LLM.
                  </p>
                )}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* 3. RIGHT ISLAND — Direct Playback, Crisis & Report */}
      <div className="pointer-events-auto relative">
        <div className="flex h-11 items-center gap-1.5 rounded-full border border-slate-700/55 bg-[#0B1120]/78 px-2 shadow-[0_8px_32px_rgba(0,0,0,0.45)] backdrop-blur-xl">
          {!state || state.ended ? (
            <button
              type="button"
              onClick={() => startSimulation(selectedScenarioId)}
              aria-label="Lancer la simulation"
              className="flex h-8 items-center gap-1.5 rounded-full border border-cyan-500/50 bg-cyan-500/18 px-3 text-xs font-semibold text-cyan-100 transition hover:bg-cyan-500/28 cursor-pointer"
            >
              <Play className="h-3.5 w-3.5" />
              <span>Play</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={togglePause}
              aria-label={isLiveRunning ? 'Mettre en pause' : 'Reprendre'}
              className="flex h-8 items-center gap-1.5 rounded-full border border-slate-600/60 bg-slate-800/80 px-3 text-xs font-medium text-slate-100 transition hover:border-cyan-500/50 cursor-pointer"
            >
              {isLiveRunning ? (
                <Pause className="h-3.5 w-3.5" />
              ) : (
                <Play className="h-3.5 w-3.5" />
              )}
              <span>{isLiveRunning ? 'Pause' : 'Play'}</span>
            </button>
          )}

          <button
            type="button"
            onClick={resetSimulation}
            disabled={!state}
            title="Réinitialiser"
            aria-label="Réinitialiser la simulation"
            className="flex h-8 w-8 items-center justify-center rounded-full border border-transparent text-slate-300 transition hover:border-slate-700 hover:bg-slate-800/70 hover:text-white disabled:opacity-35 cursor-pointer"
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </button>

          <div className="flex items-center rounded-full border border-slate-700/60 bg-[#070B14]/90 p-0.5 font-mono text-[10px]">
            {[1, 2].map((spd) => {
              const active = currentSpeed === spd;
              return (
                <button
                  key={spd}
                  type="button"
                  onClick={() => setSpeed(spd)}
                  className={`rounded-full px-2 py-0.5 transition cursor-pointer ${
                    active
                      ? 'bg-cyan-500/25 font-bold text-cyan-200'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {spd}x
                </button>
              );
            })}
          </div>

          <span className="mx-0.5 h-4 w-px bg-slate-700/60" />

          <button
            type="button"
            disabled={!state || state.ended || adapterMode === 'replay'}
            onClick={() => toggleMenu('crisis')}
            aria-expanded={openMenu === 'crisis'}
            className="flex h-8 items-center gap-1 whitespace-nowrap rounded-full border border-rose-500/40 bg-rose-500/12 px-2.5 text-xs font-medium text-rose-200 transition hover:bg-rose-500/22 disabled:opacity-35 cursor-pointer"
          >
            <Zap className="h-3.5 w-3.5" />
            <span>Crise</span>
          </button>

          <button
            type="button"
            disabled={!state?.postmortem}
            onClick={() => {
              setOpenMenu(null);
              setShowPostMortem(true);
            }}
            title="Ouvrir le Débriefing Post-Mortem"
            className="flex h-8 items-center gap-1 whitespace-nowrap rounded-full border border-emerald-500/35 bg-emerald-500/12 px-2.5 text-xs font-medium text-emerald-200 transition hover:bg-emerald-500/22 disabled:border-slate-700/50 disabled:bg-transparent disabled:text-slate-500 disabled:opacity-60 cursor-pointer"
          >
            <FileBarChart2 className="h-3.5 w-3.5" />
            <span>Bilan</span>
          </button>
        </div>

        {openMenu === 'crisis' && (
          <div
            role="dialog"
            aria-label="Injections de crise"
            className="absolute right-0 top-14 w-64 rounded-2xl border border-slate-700/60 bg-[#0B1120]/94 p-2 shadow-2xl backdrop-blur-2xl"
          >
            <div className="px-2.5 py-1 font-mono text-[10px] font-semibold uppercase tracking-widest text-rose-300/80">
              Maître du Jeu · 1 clic
            </div>
            <div className="mt-1 space-y-0.5">
              {CRISIS_INJECTIONS.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    injectCrisis(item.id);
                    setOpenMenu(null);
                  }}
                  className="flex w-full flex-col rounded-xl px-2.5 py-2 text-left transition hover:bg-rose-500/15 cursor-pointer"
                >
                  <span className="text-xs font-semibold text-rose-100">{item.label}</span>
                  <span className="text-[10.5px] text-slate-400">{item.desc}</span>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </header>
  );
}
