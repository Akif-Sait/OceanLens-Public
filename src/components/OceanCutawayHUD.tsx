import React, { useState } from 'react';
import {
  Play,
  Pause,
  ChevronDown,
  RotateCcw,
  Bookmark,
  ArrowRight,
  HelpCircle,
  Settings,
  Layers,
  Activity,
  Compass,
} from 'lucide-react';
import { OceanCutawayConfig, OceanCutawayRegion, ActiveAppMode } from '../types';
import { CUTAWAY_REGIONS, CutawayFloat } from '../services/oceanCutawayData';

interface OceanCutawayHUDProps {
  config: OceanCutawayConfig;
  onChangeConfig: (updater: (prev: OceanCutawayConfig) => OceanCutawayConfig) => void;
  onFlyToRegion: (region: OceanCutawayRegion) => void;
  activeFloat: CutawayFloat | null;
  onSelectFloat: (float: CutawayFloat | null) => void;
  onOpenCompareProfile?: (profileId: string) => void;
  onClose: () => void;
  onChangeMode?: (mode: ActiveAppMode) => void;
}

export const OceanCutawayHUD: React.FC<OceanCutawayHUDProps> = ({
  config,
  onChangeConfig,
  onFlyToRegion,
  activeFloat,
  onSelectFloat,
  onOpenCompareProfile,
  onClose,
  onChangeMode,
}) => {
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [currentDay, setCurrentDay] = useState<number>(4);

  if (!config.enabled) return null;

  const regionData = CUTAWAY_REGIONS[config.region] || CUTAWAY_REGIONS['indian-ocean'];
  const curFloat = activeFloat || regionData.floats[0] || null;

  const handleOpenCompare = (profileId: string = 'demo-argo-03') => {
    if (onOpenCompareProfile) {
      onOpenCompareProfile(profileId);
    } else if (onChangeMode) {
      onChangeMode('compare');
    }
  };

  return (
    <div className="absolute inset-0 z-20 pointer-events-none overflow-hidden select-none font-sans">
      {/* 1. TOP SUBHEADER (Indian Ocean / Temperature & Bounds) */}
      <div className="absolute top-16 left-84 pointer-events-auto">
        <h1 className="text-xl font-bold text-white tracking-tight drop-shadow-md">
          {config.region === 'indian-ocean'
            ? 'Indian Ocean / Temperature'
            : config.region === 'arabian-sea'
            ? 'Arabian Sea / Temperature'
            : 'Bay of Bengal / Temperature'}
        </h1>
        <p className="text-xs text-cyan-300/90 font-mono drop-shadow-sm mt-0.5">
          {regionData.coordinatesLabel}
        </p>
      </div>

      {/* 2. TOP RIGHT QUICK ACTIONS */}
      <div className="absolute top-16 right-6 flex items-center gap-2 pointer-events-auto">
        <button
          onClick={() => onFlyToRegion(config.region)}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#091523]/80 hover:bg-[#091523] border border-white/15 text-xs text-white/90 hover:text-white backdrop-blur-md transition shadow-lg cursor-pointer"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          <span>Reset view</span>
        </button>
        <button
          onClick={() => alert('View saved to OceanLens workspace!')}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#091523]/80 hover:bg-[#091523] border border-white/15 text-xs text-white/90 hover:text-white backdrop-blur-md transition shadow-lg cursor-pointer"
        >
          <Bookmark className="w-3.5 h-3.5" />
          <span>Save view</span>
        </button>
      </div>

      {/* 3. LEFT CONTROL SIDEBAR (Dataset, Variable, Display Mode, Sliders, Layers, Region) */}
      <div className="absolute top-16 left-4 bottom-16 w-76 bg-[#091523]/88 backdrop-blur-xl border border-white/10 rounded-2xl p-4 flex flex-col justify-between shadow-2xl pointer-events-auto overflow-y-auto">
        <div className="space-y-3.5 text-xs">
          <div>
            <h2 className="text-sm font-bold text-white tracking-tight">Explore the ocean</h2>
            <p className="text-[11px] text-white/50 leading-tight mt-0.5">
              Visualize ocean data in 3D, explore patterns and select observations.
            </p>
          </div>

          {/* Dataset Dropdown */}
          <div>
            <label className="text-[10px] text-white/60 block mb-1 font-medium">Dataset</label>
            <div className="relative">
              <select className="w-full bg-[#070e17] border border-white/15 rounded-lg px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-cyan-400 appearance-none cursor-pointer">
                <option>Demo ocean</option>
              </select>
              <ChevronDown className="w-3.5 h-3.5 text-white/40 absolute right-2.5 top-2 pointer-events-none" />
            </div>
            <span className="text-[10px] text-white/40 block mt-0.5 font-mono">
              Global ocean (1/12°) · 2019 – 2024
            </span>
          </div>

          {/* Variable Dropdown */}
          <div>
            <label className="text-[10px] text-white/60 block mb-1 font-medium">Variable</label>
            <div className="relative">
              <select
                value={config.variable}
                onChange={(e) =>
                  onChangeConfig((p) => ({ ...p, variable: e.target.value as any }))
                }
                className="w-full bg-[#070e17] border border-white/15 rounded-lg px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-cyan-400 appearance-none cursor-pointer"
              >
                <option value="temperature">Temperature</option>
                <option value="salinity">Salinity</option>
              </select>
              <ChevronDown className="w-3.5 h-3.5 text-white/40 absolute right-2.5 top-2 pointer-events-none" />
            </div>
          </div>

          {/* Display Mode Tabs (Volume, Slice, Isosurface) */}
          <div>
            <label className="text-[10px] text-white/60 block mb-1 font-medium">Display</label>
            <div className="grid grid-cols-3 gap-1 p-0.5 bg-[#070e17] rounded-lg border border-white/10">
              {(['volume', 'slice', 'isosurface'] as const).map((mode) => (
                <button
                  key={mode}
                  onClick={() => onChangeConfig((p) => ({ ...p, displayMode: mode }))}
                  className={`py-1 text-[10px] font-semibold rounded-md transition cursor-pointer capitalize ${
                    config.displayMode === mode
                      ? 'bg-cyan-400 text-slate-950 shadow-sm'
                      : 'text-white/60 hover:text-white'
                  }`}
                >
                  {mode}
                </button>
              ))}
            </div>
          </div>

          {/* Depth Slice Slider */}
          <div>
            <div className="flex items-center justify-between text-[10px] text-white/60 mb-1">
              <span>Depth (slice)</span>
              <span className="font-mono text-cyan-300 font-bold">{config.depthSliceM} m</span>
            </div>
            <input
              type="range"
              min={0}
              max={1000}
              step={25}
              value={config.depthSliceM}
              onChange={(e) =>
                onChangeConfig((p) => ({ ...p, depthSliceM: Number(e.target.value) }))
              }
              className="w-full accent-cyan-400 bg-white/15 h-1 rounded cursor-pointer"
            />
          </div>

          {/* Volume Opacity Slider */}
          <div>
            <div className="flex items-center justify-between text-[10px] text-white/60 mb-1">
              <span>Volume opacity</span>
              <span className="font-mono text-cyan-300 font-bold">{config.volumeOpacity.toFixed(1)}</span>
            </div>
            <input
              type="range"
              min={0.1}
              max={1.0}
              step={0.05}
              value={config.volumeOpacity}
              onChange={(e) =>
                onChangeConfig((p) => ({ ...p, volumeOpacity: Number(e.target.value) }))
              }
              className="w-full accent-cyan-400 bg-white/15 h-1 rounded cursor-pointer"
            />
          </div>

          {/* Vertical Exaggeration Slider */}
          <div>
            <div className="flex items-center justify-between text-[10px] text-white/60 mb-1">
              <span>Vertical exaggeration</span>
              <span className="font-mono text-cyan-300 font-bold">{config.verticalExaggeration}×</span>
            </div>
            <input
              type="range"
              min={10}
              max={200}
              step={5}
              value={config.verticalExaggeration}
              onChange={(e) =>
                onChangeConfig((p) => ({ ...p, verticalExaggeration: Number(e.target.value) }))
              }
              className="w-full accent-cyan-400 bg-white/15 h-1 rounded cursor-pointer"
            />
            <div className="flex justify-between text-[9px] font-mono text-white/40 mt-0.5">
              <span>1×</span>
              <span>200×</span>
            </div>
          </div>

          {/* Layers Checkboxes */}
          <div className="space-y-1.5 pt-1 border-t border-white/10">
            <span className="text-[10px] text-white/60 block font-medium">Layers</span>

            <label className="flex items-center justify-between text-xs text-white/80 cursor-pointer hover:text-white">
              <span className="flex items-center gap-2">
                <span className="w-2 h-2 rounded-full bg-cyan-400" />
                Currents
              </span>
              <input
                type="checkbox"
                checked={config.showCurrents}
                onChange={(e) =>
                  onChangeConfig((p) => ({ ...p, showCurrents: e.target.checked }))
                }
                className="accent-cyan-400 rounded cursor-pointer"
              />
            </label>

            <label className="flex items-center justify-between text-xs text-white/80 cursor-pointer hover:text-white">
              <span className="flex items-center gap-2">
                <span className="w-2 h-2 rounded-full bg-amber-400" />
                Argo profiles
              </span>
              <input
                type="checkbox"
                checked={config.showArgo}
                onChange={(e) =>
                  onChangeConfig((p) => ({ ...p, showArgo: e.target.checked }))
                }
                className="accent-cyan-400 rounded cursor-pointer"
              />
            </label>

            <label className="flex items-center justify-between text-xs text-white/80 cursor-pointer hover:text-white">
              <span className="flex items-center gap-2">
                <span className="w-2 h-2 rounded-full bg-slate-400" />
                Bathymetry
              </span>
              <input
                type="checkbox"
                checked={config.showBathymetry}
                onChange={(e) =>
                  onChangeConfig((p) => ({ ...p, showBathymetry: e.target.checked }))
                }
                className="accent-cyan-400 rounded cursor-pointer"
              />
            </label>
          </div>
        </div>

        {/* Region Dropdown at Bottom of Sidebar */}
        <div className="pt-3 border-t border-white/10">
          <label className="text-[10px] text-white/60 block mb-1 font-medium">Region</label>
          <div className="relative">
            <select
              value={config.region}
              onChange={(e) => onFlyToRegion(e.target.value as OceanCutawayRegion)}
              className="w-full bg-[#070e17] border border-white/15 rounded-lg px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-cyan-400 appearance-none cursor-pointer"
            >
              <option value="indian-ocean">Indian Ocean</option>
              <option value="arabian-sea">Arabian Sea</option>
              <option value="bay-of-bengal">Bay of Bengal</option>
            </select>
            <ChevronDown className="w-3.5 h-3.5 text-white/40 absolute right-2.5 top-2 pointer-events-none" />
          </div>
        </div>
      </div>

      {/* 4. RIGHT ARGO PROFILER CARD (Matches Image 3 Right Card DITTO) */}
      <div className="absolute top-28 right-6 w-64 bg-[#091523]/90 backdrop-blur-xl border border-white/10 rounded-2xl p-3.5 shadow-2xl pointer-events-auto space-y-2.5">
        <div className="flex items-center justify-between pb-2 border-b border-white/10">
          <div className="flex items-center gap-2">
            <span className="w-2.5 h-2.5 rounded-full bg-amber-400 animate-ping" />
            <span className="font-bold text-white text-xs">
              {curFloat ? curFloat.name.split('•')[1] || curFloat.name : 'ARGO • Demo 03'}
            </span>
          </div>
          <span className="text-[9px] font-mono text-white/40">Active</span>
        </div>

        <div className="text-[10px] text-white/50">
          Last update: 04 Jun 2024
        </div>

        {/* "Open profile ->" Primary Action Button (Direct Bridge to Compare Mode) */}
        <button
          onClick={() => handleOpenCompare(curFloat?.id || 'demo-argo-03')}
          className="w-full py-1.5 px-3 rounded-lg bg-cyan-400 hover:bg-cyan-300 text-slate-950 font-bold text-xs flex items-center justify-center gap-1.5 transition shadow-md shadow-cyan-400/20 cursor-pointer group"
        >
          <span>Open profile</span>
          <ArrowRight className="w-3.5 h-3.5 transition transform group-hover:translate-x-0.5" />
        </button>

        {/* Mini SVG Temperature Profile Chart */}
        <div className="pt-1">
          <div className="flex justify-between text-[9px] font-mono text-white/40 pb-1">
            <span>Depth (m)</span>
            <span>Temp (°C)</span>
          </div>
          <div className="h-28 w-full bg-[#06101c] rounded-lg border border-white/10 p-2 relative">
            <svg className="w-full h-full" viewBox="0 0 160 80">
              {/* Depth Grid Lines */}
              <line x1="20" y1="10" x2="155" y2="10" stroke="rgba(255,255,255,0.06)" strokeDasharray="2,2" />
              <line x1="20" y1="40" x2="155" y2="40" stroke="rgba(255,255,255,0.06)" strokeDasharray="2,2" />
              <line x1="20" y1="70" x2="155" y2="70" stroke="rgba(255,255,255,0.06)" strokeDasharray="2,2" />

              {/* Ticks Text */}
              <text x="5" y="13" fill="rgba(255,255,255,0.4)" fontSize="7" fontFamily="monospace">0m</text>
              <text x="5" y="43" fill="rgba(255,255,255,0.4)" fontSize="7" fontFamily="monospace">500</text>
              <text x="5" y="73" fill="rgba(255,255,255,0.4)" fontSize="7" fontFamily="monospace">1k</text>

              {/* Profile Curve */}
              <path
                d="M 145 10 C 120 20, 55 45, 45 70"
                fill="none"
                stroke="#f59e0b"
                strokeWidth="2"
              />

              {/* Observation Point Dots */}
              <circle cx="145" cy="10" r="2.5" fill="#f59e0b" />
              <circle cx="120" cy="20" r="2.5" fill="#f59e0b" />
              <circle cx="85" cy="32" r="2.5" fill="#f59e0b" />
              <circle cx="55" cy="45" r="2.5" fill="#f59e0b" />
              <circle cx="45" cy="70" r="2.5" fill="#f59e0b" />
            </svg>
          </div>
        </div>

        {/* Telemetry Summary */}
        <div className="space-y-1 text-[10px] font-mono text-white/60 pt-1 border-t border-white/10">
          <div className="flex justify-between">
            <span>Float ID</span>
            <span className="text-white font-bold">{curFloat?.wmoId || 3902456}</span>
          </div>
          <div className="flex justify-between">
            <span>Status</span>
            <span className="text-emerald-400 font-bold">Active (demo)</span>
          </div>
        </div>
      </div>

      {/* 5. BOTTOM COLORMAP BAR (Potential temperature · °C) */}
      <div className="absolute bottom-16 left-84 bg-[#091523]/88 backdrop-blur-md px-3 py-2 rounded-xl border border-white/10 pointer-events-auto">
        <span className="text-[10px] text-white/70 block mb-1 font-medium">Potential temperature · °C</span>
        <div className="flex items-center gap-2">
          <div className="w-48 h-2.5 rounded bg-gradient-to-r from-[#1e3a8a] via-[#06b6d4] via-[#facc15] to-[#ef4444] border border-white/20" />
        </div>
        <div className="flex justify-between text-[9px] font-mono text-white/50 mt-1">
          <span>0</span>
          <span>5</span>
          <span>10</span>
          <span>15</span>
          <span>20</span>
          <span>25</span>
          <span>30</span>
        </div>
      </div>

      {/* 6. BOTTOM TIMELINE PLAYER */}
      <div className="absolute bottom-3 left-84 right-6 bg-[#091523]/90 backdrop-blur-xl border border-white/10 rounded-xl px-4 py-2 flex items-center gap-4 text-xs pointer-events-auto shadow-2xl">
        <button
          onClick={() => setIsPlaying(!isPlaying)}
          className="w-7 h-7 rounded-full bg-cyan-400 hover:bg-cyan-300 text-slate-950 flex items-center justify-center transition shadow-md shadow-cyan-400/20 cursor-pointer shrink-0"
        >
          {isPlaying ? (
            <Pause className="w-3.5 h-3.5 fill-current" />
          ) : (
            <Play className="w-3.5 h-3.5 fill-current ml-0.5" />
          )}
        </button>

        <span className="text-[11px] font-mono text-white/80 shrink-0">
          0{currentDay} Jun 2024
        </span>

        {/* Interactive Timeline Slider */}
        <div className="flex-1 relative flex flex-col justify-center">
          <input
            type="range"
            min={1}
            max={7}
            step={1}
            value={currentDay}
            onChange={(e) => setCurrentDay(Number(e.target.value))}
            className="w-full accent-cyan-400 bg-white/15 h-1 rounded cursor-pointer"
          />
          <div className="flex justify-between text-[8px] font-mono text-white/40 mt-1">
            <span>01 Jun</span>
            <span>02 Jun</span>
            <span>03 Jun</span>
            <span>04 Jun</span>
            <span>05 Jun</span>
            <span>06 Jun</span>
            <span>07 Jun</span>
          </div>
        </div>

        <div className="px-2 py-0.5 rounded bg-white/5 border border-white/10 text-[10px] font-mono text-white/60 shrink-0">
          1 day
        </div>

        <div className="text-[10px] text-white/40 font-sans shrink-0">
          Illustrative dataset · Not live
        </div>
      </div>
    </div>
  );
};
