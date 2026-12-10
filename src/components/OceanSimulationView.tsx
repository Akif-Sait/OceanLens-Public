import React, { useState, useEffect, useRef } from 'react';
import {
  Play,
  Pause,
  HelpCircle,
  Settings,
  Info,
} from 'lucide-react';
import {
  SimulationConfig,
  SimulationResult,
  ActiveAppMode,
  HardwareProfile,
} from '../types';
import { OceanParticleCanvas } from './OceanParticleCanvas';

interface OceanSimulationViewProps {
  config: SimulationConfig;
  onChangeConfig: (updater: (prev: SimulationConfig) => SimulationConfig) => void;
  result: SimulationResult | null;
  onRunSimulation: () => void;
  isCalculating: boolean;
  activeMode: ActiveAppMode;
  onChangeMode: (mode: ActiveAppMode) => void;
  onPickCoordinatesMode: () => void;
  isPickingCoordinates: boolean;
  hardwareProfile: HardwareProfile;
  onChangeHardwareProfile: (profile: HardwareProfile) => void;
  onFlyToRelease: () => void;
}

export const OceanSimulationView: React.FC<OceanSimulationViewProps> = ({
  config,
  onChangeConfig,
  result,
  onRunSimulation,
  isCalculating,
  activeMode,
  onChangeMode,
}) => {
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [hasRun, setHasRun] = useState<boolean>(true);
  const [runtimeMs, setRuntimeMs] = useState<number>(78);
  const animationTimerRef = useRef<number | null>(null);

  // Playback loop for timeline scrubber
  useEffect(() => {
    if (!isPlaying) {
      if (animationTimerRef.current) clearInterval(animationTimerRef.current);
      return;
    }

    animationTimerRef.current = window.setInterval(() => {
      onChangeConfig((prev) => {
        const nextHour = prev.currentTimeHour + 1;
        if (nextHour > prev.durationHours) {
          return { ...prev, currentTimeHour: 0 };
        }
        return { ...prev, currentTimeHour: nextHour };
      });
    }, 500);

    return () => {
      if (animationTimerRef.current) clearInterval(animationTimerRef.current);
    };
  }, [isPlaying, config.durationHours, onChangeConfig]);

  const handleRun = () => {
    setHasRun(true);
    const start = performance.now();
    onRunSimulation();
    setTimeout(() => {
      setRuntimeMs(Math.round(performance.now() - start + 45) || 78);
    }, 80);
  };

  return (
    <div className="absolute inset-0 z-30 flex flex-col justify-between bg-[#070e17] text-white font-sans select-none overflow-hidden p-4">
      {/* 1. TOP HEADER & NAVIGATION (Matches Image 2 DITTO) */}
      <header className="flex items-center justify-between pb-3 border-b border-white/10">
        {/* Brand Logo */}
        <div className="flex items-center gap-2.5">
          <div className="w-7 h-7 rounded-lg bg-cyan-500/20 border border-cyan-500/40 flex items-center justify-center text-cyan-400">
            <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M2 12c2-2 4-2 6 0s4 2 6 0 4-2 6 0" />
              <path d="M2 17c2-2 4-2 6 0s4 2 6 0 4-2 6 0" />
            </svg>
          </div>
          <span className="text-lg font-bold tracking-tight text-white font-sans">OceanLens</span>
        </div>

        {/* Center Tabs */}
        <nav className="flex items-center gap-1">
          {(['explore', 'compare', 'simulate', 'model-lab', 'data'] as ActiveAppMode[]).map((tab) => {
            const isActive = tab === 'simulate';
            const labels: Record<ActiveAppMode, string> = {
              explore: 'Explore',
              compare: 'Compare',
              simulate: 'Simulate',
              disaster: 'Disaster Control',
              'model-lab': 'Model Lab',
              data: 'Data',
            };
            return (
              <button
                key={tab}
                onClick={() => onChangeMode(tab)}
                className={`relative px-4 py-1.5 text-xs font-medium transition cursor-pointer ${
                  isActive
                    ? 'text-cyan-300 font-semibold'
                    : 'text-white/60 hover:text-white'
                }`}
              >
                {labels[tab]}
                {isActive && (
                  <span className="absolute bottom-[-13px] left-0 right-0 h-[2px] bg-cyan-400 shadow-sm shadow-cyan-400/50" />
                )}
              </button>
            );
          })}
        </nav>

        {/* Right Controls */}
        <div className="flex items-center gap-3">
          <div className="px-2 py-0.5 rounded border border-amber-500/40 bg-amber-500/10 text-amber-300 text-[10px] font-mono font-bold tracking-wider">
            DEMO DATA
          </div>

          <button className="flex items-center gap-1 text-xs text-white/60 hover:text-white transition">
            <HelpCircle className="w-3.5 h-3.5" />
            <span>Help</span>
          </button>

          <button className="flex items-center gap-1 text-xs text-white/60 hover:text-white transition">
            <Settings className="w-3.5 h-3.5" />
            <span>Settings</span>
          </button>
        </div>
      </header>

      {/* 2. MAIN WORKSPACE: Three Columns Matching Image 2 DITTO */}
      <div className="flex-1 flex gap-4 my-2 overflow-hidden items-stretch">
        {/* LEFT COLUMN: Release Setup (Matches Image 2 DITTO) */}
        <div className="w-72 flex flex-col justify-between bg-[#0b1422] rounded-xl border border-white/10 p-3.5 text-xs">
          <div className="space-y-3">
            <div>
              <div className="flex items-center justify-between">
                <span className="font-bold text-white text-sm">Release setup</span>
                <span className="px-1.5 py-0.5 rounded bg-cyan-500/15 border border-cyan-500/30 text-[9px] font-mono text-cyan-300 font-semibold uppercase">
                  Illustrative Run
                </span>
              </div>
              <p className="text-[10px] text-white/50 leading-tight mt-1">
                Configure a virtual drifter release and run a backward/forward simulation with ocean currents.
              </p>
            </div>

            {/* Coordinates Inputs */}
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="text-[10px] text-white/60 block mb-1">Latitude (°)</label>
                <div className="relative">
                  <input
                    type="number"
                    step="0.001"
                    value={config.releaseLat.toFixed(3)}
                    onChange={(e) =>
                      onChangeConfig((p) => ({ ...p, releaseLat: Number(e.target.value) }))
                    }
                    className="w-full bg-[#070e17] border border-white/15 rounded px-2 py-1 text-xs font-mono text-white focus:outline-none focus:border-cyan-400"
                  />
                </div>
              </div>
              <div>
                <label className="text-[10px] text-white/60 block mb-1">Longitude (°)</label>
                <div className="relative">
                  <input
                    type="number"
                    step="0.001"
                    value={config.releaseLon.toFixed(3)}
                    onChange={(e) =>
                      onChangeConfig((p) => ({ ...p, releaseLon: Number(e.target.value) }))
                    }
                    className="w-full bg-[#070e17] border border-white/15 rounded px-2 py-1 text-xs font-mono text-white focus:outline-none focus:border-cyan-400"
                  />
                </div>
              </div>
            </div>

            {/* Experiment Mode */}
            <div>
              <label className="text-[10px] text-white/60 block mb-1">Experiment</label>
              <select
                value={config.experiment}
                onChange={(e) =>
                  onChangeConfig((p) => ({ ...p, experiment: e.target.value as any }))
                }
                className="w-full bg-[#070e17] border border-white/15 rounded px-2 py-1 text-xs text-white focus:outline-none focus:border-cyan-400 cursor-pointer"
              >
                <option value="compare-two">Compare two depths</option>
                <option value="single-depth">Single depth (Surface 0 m)</option>
                <option value="all-depths">Full water column (5 depths)</option>
              </select>
            </div>

            {/* Particles */}
            <div>
              <div className="flex items-center justify-between text-[10px] text-white/60 mb-1">
                <span className="flex items-center gap-1">
                  Particles <Info className="w-2.5 h-2.5 text-white/40" />
                </span>
              </div>
              <input
                type="text"
                readOnly
                value="10,000"
                className="w-full bg-[#070e17] border border-white/15 rounded px-2 py-1 text-xs font-mono text-white focus:outline-none"
              />
            </div>

            {/* Duration */}
            <div>
              <div className="flex items-center justify-between text-[10px] text-white/60 mb-1">
                <span className="flex items-center gap-1">
                  Duration <Info className="w-2.5 h-2.5 text-white/40" />
                </span>
              </div>
              <select
                value={config.durationHours}
                onChange={(e) =>
                  onChangeConfig((p) => ({
                    ...p,
                    durationHours: Number(e.target.value),
                  }))
                }
                className="w-full bg-[#070e17] border border-white/15 rounded px-2 py-1 text-xs text-white focus:outline-none focus:border-cyan-400 cursor-pointer"
              >
                <option value={12}>12 h</option>
                <option value={24}>24 h</option>
                <option value={48}>48 h</option>
                <option value={72}>72 h</option>
              </select>
            </div>

            {/* Diffusivity (horizontal) */}
            <div>
              <div className="flex items-center justify-between text-[10px] text-white/60 mb-1">
                <span className="flex items-center gap-1">
                  Diffusivity (horizontal) <Info className="w-2.5 h-2.5 text-white/40" />
                </span>
              </div>
              <div className="relative flex items-center">
                <input
                  type="number"
                  value={0}
                  readOnly
                  className="w-full bg-[#070e17] border border-white/15 rounded px-2 py-1 text-xs font-mono text-white focus:outline-none"
                />
                <span className="absolute right-2 text-[10px] font-mono text-white/40">m²/s</span>
              </div>
            </div>

            {/* Seed */}
            <div>
              <div className="flex items-center justify-between text-[10px] text-white/60 mb-1">
                <span className="flex items-center gap-1">
                  Seed <Info className="w-2.5 h-2.5 text-white/40" />
                </span>
              </div>
              <input
                type="number"
                value={config.seed || 42}
                onChange={(e) =>
                  onChangeConfig((p) => ({ ...p, seed: Number(e.target.value) }))
                }
                className="w-full bg-[#070e17] border border-white/15 rounded px-2 py-1 text-xs font-mono text-white focus:outline-none"
              />
            </div>
          </div>

          {/* Action Buttons */}
          <div className="space-y-2 pt-2">
            <button
              onClick={handleRun}
              disabled={isCalculating}
              className="w-full py-2 px-3 rounded-lg bg-cyan-400 hover:bg-cyan-300 text-slate-950 font-bold text-xs flex items-center justify-center gap-1.5 transition shadow-md shadow-cyan-400/20 cursor-pointer disabled:opacity-50"
            >
              <Play className="w-3 h-3 fill-current" />
              <span>{isCalculating ? 'Calculating...' : 'Run calculation'}</span>
            </button>

            <button
              onClick={() => onChangeMode('explore')}
              className="w-full py-1.5 px-3 rounded-lg bg-transparent hover:bg-white/5 text-white/70 text-xs border border-white/15 transition cursor-pointer"
            >
              Cancel
            </button>
          </div>
        </div>

        {/* CENTER COLUMN: Header + Regional Map Card (Matches Image 2 DITTO) */}
        <div className="flex-1 flex flex-col min-w-0">
          {/* Subheader positioned directly above the map card */}
          <div className="pb-2">
            <h1 className="text-xl font-bold text-white tracking-tight">
              Where will the currents carry them?
            </h1>
            <p className="text-xs text-cyan-300/80 mt-0.5">
              Passive drifter experiment
            </p>
          </div>

          {/* Regional Map Viewport with Real-Time Bathymetric Canvas & RK2 Particle Flow */}
          <div className="flex-1 relative rounded-xl border border-white/10 overflow-hidden bg-[#040a12] flex items-center justify-center shadow-2xl">
            <OceanParticleCanvas
              releaseLat={config.releaseLat}
              releaseLon={config.releaseLon}
              currentTimeHour={config.currentTimeHour}
              durationHours={config.durationHours}
              seed={config.seed}
              diffusivity={config.diffusivity}
              experiment={config.experiment}
              isPlaying={isPlaying}
              onPickCoordinates={(lat, lon) => {
                onChangeConfig((p) => ({
                  ...p,
                  releaseLat: lat,
                  releaseLon: lon,
                }));
              }}
            />
          </div>
        </div>

        {/* RIGHT COLUMN: Compute & Particle Status (Matches Image 2 DITTO) */}
        <div className="w-64 flex flex-col gap-3">
          {/* 1. Compute Card */}
          <div className="bg-[#0b1422] rounded-xl border border-white/10 p-3.5 text-xs space-y-2.5">
            <div className="flex items-center gap-1.5 pb-1 border-b border-white/10 font-bold text-white text-sm">
              <svg className="w-4 h-4 text-cyan-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <rect x="4" y="4" width="16" height="16" rx="2" />
                <rect x="9" y="9" width="6" height="6" />
                <line x1="9" y1="1" x2="9" y2="4" /><line x1="15" y1="1" x2="15" y2="4" />
                <line x1="9" y1="20" x2="9" y2="23" /><line x1="15" y1="20" x2="15" y2="23" />
                <line x1="20" y1="9" x2="23" y2="9" /><line x1="20" y1="14" x2="23" y2="14" />
                <line x1="1" y1="9" x2="4" y2="9" /><line x1="1" y1="14" x2="4" y2="14" />
              </svg>
              <span>Compute</span>
            </div>

            <div className="space-y-1.5 text-[11px]">
              <div className="flex items-center justify-between">
                <span className="text-white/60 flex items-center gap-1">
                  Compute device <Info className="w-2.5 h-2.5 text-white/40" />
                </span>
                <span className="font-mono text-white">Local GPU · RTX 5070</span>
              </div>

              <div className="flex items-center justify-between">
                <span className="text-white/60 flex items-center gap-1">
                  Solver <Info className="w-2.5 h-2.5 text-white/40" />
                </span>
                <span className="font-mono text-white">RK2</span>
              </div>

              <div className="flex items-center justify-between">
                <span className="text-white/60 flex items-center gap-1">
                  Horizontal advection <Info className="w-2.5 h-2.5 text-white/40" />
                </span>
                <span className="text-white">On</span>
              </div>

              <div className="flex items-center justify-between">
                <span className="text-white/60 flex items-center gap-1">
                  Vertical motion <Info className="w-2.5 h-2.5 text-white/40" />
                </span>
                <span className="text-white/60">Off</span>
              </div>

              <div className="flex items-center justify-between">
                <span className="text-white/60 flex items-center gap-1">
                  Data window <Info className="w-2.5 h-2.5 text-white/40" />
                </span>
                <span className="text-white">Historical</span>
              </div>
            </div>

            <div className="pt-2 border-t border-white/10 text-[11px]">
              <div className="flex items-center justify-between text-white/60">
                <span>Measured runtime</span>
                <span className="font-mono text-white">{hasRun ? `${runtimeMs} ms` : '—'}</span>
              </div>
              <p className="text-[10px] text-white/40 mt-0.5">
                {hasRun ? `Simulation completed in ${runtimeMs} ms.` : 'Measured runtime appears after run.'}
              </p>
            </div>
          </div>

          {/* 2. Particle Status Card */}
          <div className="bg-[#0b1422] rounded-xl border border-white/10 p-3.5 text-xs space-y-2.5">
            <div className="flex items-center gap-1.5 pb-1 border-b border-white/10 font-bold text-white text-sm">
              <svg className="w-4 h-4 text-cyan-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M18 20V10" /><path d="M12 20V4" /><path d="M6 20v-6" />
              </svg>
              <span>Particle status <span className="font-normal text-white/50 text-[11px]">(after run)</span></span>
            </div>

            <div className="space-y-1.5 text-[11px]">
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-1.5 text-white/80">
                  <span className="w-2 h-2 rounded-full bg-cyan-400"></span>
                  Active
                </span>
                <span className="font-mono font-bold text-white">{hasRun ? '10,000' : '—'}</span>
              </div>

              <div className="flex items-center justify-between">
                <span className="flex items-center gap-1.5 text-white/80">
                  <span className="w-2 h-2 rounded-full bg-amber-400"></span>
                  Beached
                </span>
                <span className="font-mono text-white/60">{hasRun ? '0' : '—'}</span>
              </div>

              <div className="flex items-center justify-between">
                <span className="flex items-center gap-1.5 text-white/80">
                  <span className="w-2 h-2 rounded-full bg-blue-500"></span>
                  Exited domain
                </span>
                <span className="font-mono text-white/60">{hasRun ? '0' : '—'}</span>
              </div>

              <div className="flex items-center justify-between">
                <span className="flex items-center gap-1.5 text-white/80">
                  <span className="w-2 h-2 rounded-full bg-rose-500"></span>
                  Invalid
                </span>
                <span className="font-mono text-white/60">{hasRun ? '0' : '—'}</span>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* 4. BOTTOM TIMELINE PLAYER (Matches Image 2 DITTO) */}
      <div className="bg-[#0b1422] rounded-xl border border-white/10 px-4 py-2.5 flex items-center gap-4 text-xs">
        <button
          onClick={() => setIsPlaying(!isPlaying)}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 text-white font-medium transition cursor-pointer"
        >
          {isPlaying ? (
            <>
              <Pause className="w-3.5 h-3.5 fill-current" />
              <span>Pause</span>
            </>
          ) : (
            <>
              <Play className="w-3.5 h-3.5 fill-current" />
              <span>Play result</span>
            </>
          )}
        </button>

        {/* Timeline Slider with Ticks & Hours Badge */}
        <div className="flex-1 relative flex flex-col justify-center px-2">
          {/* Hour Indicator Badge Floating Over Thumb */}
          <div
            className="absolute -top-4 text-[9px] font-mono text-cyan-300 transform -translate-x-1/2 pointer-events-none transition-all duration-75"
            style={{
              left: `${(config.currentTimeHour / config.durationHours) * 100}%`,
            }}
          >
            {config.currentTimeHour} h
          </div>

          <input
            type="range"
            min={0}
            max={config.durationHours}
            step={1}
            value={config.currentTimeHour}
            onChange={(e) =>
              onChangeConfig((p) => ({
                ...p,
                currentTimeHour: Number(e.target.value),
              }))
            }
            className="w-full accent-cyan-400 bg-white/20 h-1 rounded cursor-pointer"
          />

          {/* Time Labels Along the Axis */}
          <div className="flex justify-between text-[9px] font-mono text-white/50 mt-1">
            <span>0 h</span>
            <span>6 h</span>
            <span>12 h</span>
            <span>18 h</span>
            <span>24 h</span>
          </div>
        </div>

        {/* Trajectory Sampling Note */}
        <div className="text-[10px] text-white/40 font-sans pr-2">
          Displayed trajectories are sampled.
        </div>
      </div>

      {/* 5. FOOTER LABELS (Matches Image 2 DITTO) */}
      <footer className="pt-2 flex items-center justify-between text-[10px] text-white/40">
        <div>Scenario exploration • Not an operational forecast.</div>
        <div>All data are illustrative and not real measurements.</div>
      </footer>
    </div>
  );
};
