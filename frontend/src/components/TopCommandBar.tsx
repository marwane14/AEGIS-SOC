import React, { useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Download,
  FileBarChart2,
  Pause,
  Play,
  RotateCcw,
  Shield,
  ShieldAlert,
  Upload,
  Volume2,
  VolumeX,
  Zap,
} from 'lucide-react';
import type { CrisisEventType, ReplayFile } from '../types/simulation';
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
  5: 'border-emerald-500/40 bg-emerald-500/10 text-emerald-400',
  4: 'border-cyan-500/40 bg-cyan-500/10 text-cyan-300',
  3: 'border-amber-500/40 bg-amber-500/10 text-amber-300',
  2: 'border-orange-500/50 bg-orange-500/15 text-orange-300',
  1: 'border-rose-500/60 bg-rose-500/20 text-rose-300 animate-pulse',
};

export function TopCommandBar() {
  const {
    connectionStatus,
    adapterMode,
    scenarios,
    selectedScenarioId,
    state,
    soundEnabled,
    setSelectedScenarioId,
    startSimulation,
    togglePause,
    resetSimulation,
    setSpeed,
    setHitlGate,
    injectCrisis,
    exportReplay,
    loadReplay,
    setShowPostMortem,
    toggleSound,
  } = useSimulationStore();

  const [gmOpen, setGmOpen] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const metrics = state?.metrics;
  const defcon = metrics?.defcon ?? 5;
  const sla = metrics?.sla_percent ?? 100;
  const threat = metrics?.threat_score ?? 0;
  const loss = metrics?.financial_loss_eur ?? 0;
  const mttd = metrics?.mttd_seconds;
  const mttr = metrics?.mttr_seconds;
  const countdown = metrics?.ransomware_countdown_ticks;

  const isLiveRunning = Boolean(state && !state.ended && !state.paused);
  const statusColor =
    connectionStatus === 'connected'
      ? 'bg-emerald-400'
      : connectionStatus === 'connecting'
        ? 'bg-amber-400 animate-pulse'
        : 'bg-rose-500';

  const handleReplayUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as ReplayFile;
      if (parsed && parsed.schema_version === '1.0' && Array.isArray(parsed.events)) {
        loadReplay(parsed);
      }
    } catch {
      // Ignored cleanly
    } finally {
      e.target.value = '';
    }
  };

  return (
    <header className="relative z-30 flex h-14 shrink-0 items-center justify-between gap-2 border-b border-slate-700/40 bg-[#0B1120]/95 px-3 backdrop-blur-md">
      {/* Left: Brand & Controls */}
      <div className="flex min-w-0 items-center gap-2.5">
        <div className="flex items-center gap-2">
          <div className="flex h-8 w-8 items-center justify-center rounded-md border border-cyan-500/40 bg-cyan-500/10 text-cyan-400">
            <Shield className="h-4 w-4" />
          </div>
          <div className="leading-none">
            <div className="flex items-center gap-1.5 text-sm font-bold tracking-wider text-slate-100">
              <span>AEGIS-SOC</span>
              <span
                className={`h-2 w-2 rounded-full ${statusColor}`}
                title={`Statut: ${connectionStatus}`}
              />
            </div>
            <div className="mt-0.5 font-mono text-[10px] uppercase tracking-widest text-slate-400">
              {adapterMode === 'replay' ? 'REPLAY MODE' : 'LIVE COMMAND'}
            </div>
          </div>
        </div>

        <div className="h-6 w-px bg-slate-700/50" />

        <select
          aria-label="Sélectionner un scénario"
          value={selectedScenarioId}
          onChange={(e) => setSelectedScenarioId(e.target.value)}
          className="h-8 max-w-[270px] rounded-md border border-slate-700/60 bg-[#070B14] px-2 text-xs text-slate-200 focus:border-cyan-500/60 focus:outline-none"
        >
          {scenarios.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>

        {!state || state.ended ? (
          <button
            type="button"
            onClick={() => startSimulation(selectedScenarioId)}
            className="flex h-8 items-center gap-1.5 rounded-md border border-cyan-500/50 bg-cyan-500/15 px-3 text-xs font-semibold text-cyan-200 transition hover:bg-cyan-500/25 cursor-pointer"
          >
            <Play className="h-3.5 w-3.5" />
            <span>Lancer</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={togglePause}
            className="flex h-8 items-center gap-1.5 rounded-md border border-slate-600/60 bg-slate-800/70 px-2.5 text-xs font-medium text-slate-100 transition hover:border-cyan-500/50 cursor-pointer"
          >
            {isLiveRunning ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
            <span>{isLiveRunning ? 'Pause' : 'Reprendre'}</span>
          </button>
        )}

        <button
          type="button"
          onClick={resetSimulation}
          disabled={!state}
          title="Réinitialiser la simulation"
          className="flex h-8 w-8 items-center justify-center rounded-md border border-slate-700/60 bg-slate-900/70 text-slate-300 transition hover:border-cyan-500/50 hover:text-white disabled:opacity-35 cursor-pointer"
        >
          <RotateCcw className="h-3.5 w-3.5" />
        </button>

        <div className="hidden xl:flex items-center rounded-md border border-slate-700/60 bg-[#070B14] p-0.5 font-mono text-[10px]">
          {[0.5, 1, 2].map((spd) => {
            const active = (state?.speed ?? 1) === spd;
            return (
              <button
                key={spd}
                type="button"
                onClick={() => setSpeed(spd)}
                className={`rounded px-1.5 py-1 transition cursor-pointer ${
                  active ? 'bg-cyan-500/25 text-cyan-200' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {spd}x
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={() => setHitlGate(!(state?.hitl_gate_enabled ?? true))}
          title="Activer/désactiver la validation humaine (HITL) sur nœuds critiques"
          className={`hidden lg:flex h-8 items-center gap-1 rounded-md border px-2 text-[11px] font-medium transition cursor-pointer ${
            (state?.hitl_gate_enabled ?? true)
              ? 'border-amber-500/50 bg-amber-500/15 text-amber-300'
              : 'border-slate-700/60 bg-slate-900/70 text-slate-400'
          }`}
        >
          <ShieldAlert className="h-3.5 w-3.5" />
          <span>HITL</span>
        </button>
      </div>

      {/* Center: Tactical KPI Telemetry */}
      <div className="flex items-center gap-2 font-mono">
        <div
          className={`flex h-8 items-center gap-1 rounded-md border px-2 text-xs font-bold ${
            DEFCON_STYLES[defcon] ?? DEFCON_STYLES[5]
          }`}
        >
          <span>DEFCON {defcon}</span>
        </div>

        <div className="flex h-8 flex-col justify-center rounded-md border border-slate-700/50 bg-[#070B14] px-2.5 leading-tight">
          <span className="text-[9px] uppercase tracking-wider text-slate-400">SLA</span>
          <span
            className={`text-xs font-semibold ${
              sla >= 80 ? 'text-emerald-400' : sla >= 55 ? 'text-amber-300' : 'text-rose-400'
            }`}
          >
            {sla.toFixed(1)}%
          </span>
        </div>

        <div className="flex h-8 flex-col justify-center rounded-md border border-slate-700/50 bg-[#070B14] px-2.5 leading-tight">
          <span className="text-[9px] uppercase tracking-wider text-slate-400">Menace</span>
          <span
            className={`text-xs font-semibold ${
              threat >= 60 ? 'text-rose-400' : threat >= 30 ? 'text-amber-300' : 'text-cyan-300'
            }`}
          >
            {threat}/100
          </span>
        </div>

        <div className="flex h-8 flex-col justify-center rounded-md border border-slate-700/50 bg-[#070B14] px-2.5 leading-tight">
          <span className="text-[9px] uppercase tracking-wider text-slate-400">Pertes</span>
          <span className="text-xs font-semibold text-amber-300">
            {Math.round(loss).toLocaleString('fr-FR')} €
          </span>
        </div>

        <div className="hidden 2xl:flex h-8 flex-col justify-center rounded-md border border-slate-700/50 bg-[#070B14] px-2.5 leading-tight">
          <span className="text-[9px] uppercase tracking-wider text-slate-400">MTTD / MTTR</span>
          <span className="text-xs font-semibold text-slate-200">
            {mttd !== null && mttd !== undefined ? `${mttd}s` : '—'} /{' '}
            {mttr !== null && mttr !== undefined ? `${mttr}s` : '—'}
          </span>
        </div>

        <div className="hidden xl:flex h-8 flex-col justify-center rounded-md border border-slate-700/50 bg-[#070B14] px-2.5 leading-tight">
          <span className="flex items-center gap-1 text-[9px] uppercase tracking-wider text-slate-400">
            <Activity className="h-2.5 w-2.5 text-cyan-400" />
            LLM
          </span>
          <span className="text-xs font-semibold text-cyan-200">
            {metrics ? `${metrics.llm_calls_used}/${metrics.llm_calls_max}` : '0/60'} ·{' '}
            {metrics?.total_tokens ?? 0} tok
          </span>
        </div>

        {countdown !== null && countdown !== undefined && (
          <div className="flex h-8 items-center gap-1.5 rounded-md border border-rose-500/70 bg-rose-500/20 px-2.5 text-xs font-bold text-rose-200 animate-pulse">
            <AlertTriangle className="h-3.5 w-3.5" />
            <span>T-{countdown}</span>
          </div>
        )}
      </div>

      {/* Right: Game Master & Utilities */}
      <div className="flex items-center gap-1.5">
        <div className="relative">
          <button
            type="button"
            disabled={!state || state.ended || adapterMode === 'replay'}
            onClick={() => setGmOpen((v) => !v)}
            className="flex h-8 items-center gap-1 rounded-md border border-rose-500/40 bg-rose-500/10 px-2.5 text-xs font-medium text-rose-200 transition hover:bg-rose-500/20 disabled:opacity-35 cursor-pointer"
          >
            <Zap className="h-3.5 w-3.5" />
            <span className="hidden xl:inline">Maître du Jeu</span>
          </button>

          {gmOpen && (
            <div className="absolute right-0 top-10 z-50 w-64 rounded-lg border border-slate-700/70 bg-[#0B1120] p-1.5 shadow-2xl">
              <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                Injections de crise (1 clic)
              </div>
              {CRISIS_INJECTIONS.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    injectCrisis(item.id);
                    setGmOpen(false);
                  }}
                  className="flex w-full flex-col rounded-md px-2.5 py-2 text-left transition hover:bg-rose-500/15 cursor-pointer"
                >
                  <span className="text-xs font-semibold text-rose-200">{item.label}</span>
                  <span className="text-[10px] text-slate-400">{item.desc}</span>
                </button>
              ))}
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={exportReplay}
          disabled={!state || adapterMode === 'replay'}
          title="Exporter la partie en Replay JSON"
          className="flex h-8 w-8 items-center justify-center rounded-md border border-slate-700/60 bg-slate-900/70 text-slate-300 transition hover:border-cyan-500/50 hover:text-cyan-200 disabled:opacity-35 cursor-pointer"
        >
          <Download className="h-3.5 w-3.5" />
        </button>

        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          title="Charger un fichier Replay JSON"
          className="flex h-8 w-8 items-center justify-center rounded-md border border-slate-700/60 bg-slate-900/70 text-slate-300 transition hover:border-cyan-500/50 hover:text-cyan-200 cursor-pointer"
        >
          <Upload className="h-3.5 w-3.5" />
        </button>
        <input
          ref={fileInputRef}
          type="file"
          accept="application/json"
          className="hidden"
          onChange={handleReplayUpload}
        />

        <button
          type="button"
          onClick={toggleSound}
          title={soundEnabled ? 'Désactiver les alertes sonores' : 'Activer les alertes sonores'}
          className={`flex h-8 w-8 items-center justify-center rounded-md border transition cursor-pointer ${
            soundEnabled
              ? 'border-cyan-500/50 bg-cyan-500/15 text-cyan-200'
              : 'border-slate-700/60 bg-slate-900/70 text-slate-400 hover:text-slate-200'
          }`}
        >
          {soundEnabled ? <Volume2 className="h-3.5 w-3.5" /> : <VolumeX className="h-3.5 w-3.5" />}
        </button>

        {state?.postmortem && (
          <button
            type="button"
            onClick={() => setShowPostMortem(true)}
            title="Ouvrir le Débriefing Post-Mortem"
            className="flex h-8 items-center gap-1 rounded-md border border-emerald-500/50 bg-emerald-500/15 px-2.5 text-xs font-medium text-emerald-200 hover:bg-emerald-500/25 cursor-pointer"
          >
            <FileBarChart2 className="h-3.5 w-3.5" />
            <span className="hidden lg:inline">Bilan</span>
          </button>
        )}
      </div>
    </header>
  );
}
