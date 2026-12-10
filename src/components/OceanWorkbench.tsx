import React, { useState } from 'react';
import {
  X,
  Waves,
  Box,
  Compass,
  Thermometer,
  Droplets,
  Activity,
  ArrowRight,
  Anchor,
  Search,
  Eye,
  Layers,
  Sparkles,
} from 'lucide-react';
import { OceanSample, OceanCutawayRegion, GlobalOceanConfig } from '../types';
import { INCOIS_MOORINGS, OceanDevice, DeviceCategory } from '../services/oceanData';
import { CUTAWAY_REGIONS } from '../services/oceanCutawayData';

interface OceanWorkbenchProps {
  isOpen: boolean;
  onClose: () => void;
  currentSample: OceanSample | null;
  waterBoxPos: { lat: number; lon: number } | null;
  onToggleWaterBox: (pos: { lat: number; lon: number } | null) => void;
  showCurrents: boolean;
  onToggleCurrents: () => void;
  showMoorings: boolean;
  onToggleMoorings: () => void;
  onFlyTo: (lat: number, lon: number, height?: number, heading?: number, pitch?: number) => void;
  onSelectMooring: (mooring: OceanDevice) => void;
  onOpenCutaway: (region?: OceanCutawayRegion) => void;
  isCutawayActive: boolean;
  globalOceanConfig: GlobalOceanConfig;
  onChangeGlobalOceanConfig: (updater: (prev: GlobalOceanConfig) => GlobalOceanConfig) => void;
  onOpenSimulation?: () => void;
}

export const OceanWorkbench: React.FC<OceanWorkbenchProps> = ({
  isOpen,
  onClose,
  currentSample,
  waterBoxPos,
  onToggleWaterBox,
  showCurrents,
  onToggleCurrents,
  showMoorings,
  onToggleMoorings,
  onFlyTo,
  onSelectMooring,
  onOpenCutaway,
  isCutawayActive,
  globalOceanConfig,
  onChangeGlobalOceanConfig,
  onOpenSimulation,
}) => {
  const [deviceFilter, setDeviceFilter] = useState<DeviceCategory | 'all'>('all');
  const [searchQuery, setSearchQuery] = useState('');

  if (!isOpen) return null;

  const filteredDevices = INCOIS_MOORINGS.filter((d) => {
    const matchesCat = deviceFilter === 'all' || d.category === deviceFilter;
    const matchesQuery =
      !searchQuery.trim() ||
      d.id.toLowerCase().includes(searchQuery.toLowerCase()) ||
      d.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      d.organization.toLowerCase().includes(searchQuery.toLowerCase());
    return matchesCat && matchesQuery;
  });

  return (
    <div className="absolute top-16 left-16 z-30 w-84 sm:w-96 max-h-[85vh] bg-slate-900/95 backdrop-blur-xl rounded-2xl border border-cyan-500/30 shadow-2xl flex flex-col overflow-hidden animate-in fade-in slide-in-from-left duration-200">
      {/* Header */}
      <div className="flex items-center justify-between px-5 py-4 border-b border-cyan-500/20 bg-cyan-950/30">
        <div className="flex items-center gap-2.5">
          <Waves className="w-5 h-5 text-cyan-400" />
          <div>
            <h2 className="text-base font-semibold text-white tracking-wide">
              Ocean &amp; Bathymetry Lab
            </h2>
            <p className="text-[10px] text-cyan-300/70 font-mono">
              Global Float &amp; Buoy Network ({INCOIS_MOORINGS.length} Stations)
            </p>
          </div>
        </div>
        <button
          onClick={onClose}
          className="p-1 rounded-full text-white/50 hover:text-white hover:bg-white/10 transition"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto px-5 py-4 space-y-5 custom-scrollbar">
        {/* 1. OceanLens 3D Volumetric Cutaway (Highlighted Feature) */}
        <div className="p-4 bg-gradient-to-br from-cyan-950/40 via-slate-950/80 to-slate-950/90 rounded-xl border border-cyan-500/40 space-y-3 shadow-lg shadow-cyan-950/30">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-cyan-400 animate-pulse" />
              <span className="text-xs font-bold text-white tracking-wide">
                OceanLens 3D Cutaway
              </span>
            </div>
            <button
              onClick={() => onOpenCutaway('indian-ocean')}
              className={`px-3 py-1.5 text-xs font-bold rounded-lg transition ${
                isCutawayActive
                  ? 'bg-rose-500/20 text-rose-300 border border-rose-500/40 hover:bg-rose-500/30'
                  : 'bg-cyan-500 text-slate-950 hover:bg-cyan-400 shadow-md shadow-cyan-500/25'
              }`}
            >
              {isCutawayActive ? 'Active Cutaway' : 'Launch 3D Block'}
            </button>
          </div>

          <p className="text-[11px] text-white/70 leading-relaxed">
            Volumetric ocean cutaway with dynamic SST/salinity heatmap surface, translucent water column stratification, in-situ vertical Argo profiling tracks, and 3D bathymetric seafloor bedrock.
          </p>

          {/* Cutaway Region Presets */}
          <div className="space-y-1.5 pt-1">
            <div className="text-[10px] font-mono text-cyan-300/80 uppercase">
              Select Cutaway Basin:
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              {Object.values(CUTAWAY_REGIONS).map((reg) => (
                <button
                  key={reg.id}
                  onClick={() => onOpenCutaway(reg.id)}
                  className="px-2.5 py-1.5 bg-white/5 hover:bg-cyan-500/15 hover:border-cyan-500/40 border border-white/5 rounded-lg text-[11px] text-white/90 hover:text-cyan-300 text-left transition truncate flex items-center justify-between"
                >
                  <span className="truncate">{reg.title.split('&')[0]}</span>
                  <ArrowRight className="w-3 h-3 text-cyan-400 shrink-0 ml-1" />
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* 2. Multi-Depth Current & Particle Simulator (SIH 2026) */}
        {onOpenSimulation && (
          <div className="p-4 bg-gradient-to-br from-indigo-950/40 via-slate-950/80 to-slate-950/90 rounded-xl border border-blue-500/40 space-y-3 shadow-lg shadow-indigo-950/30">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Compass className="w-4 h-4 text-cyan-400" />
                <span className="text-xs font-bold text-white tracking-wide">
                  Multi-Depth Current Simulator
                </span>
              </div>
              <button
                onClick={onOpenSimulation}
                className="px-3 py-1.5 text-xs font-bold rounded-lg bg-gradient-to-r from-cyan-500 to-blue-600 text-white hover:from-cyan-400 hover:to-blue-500 shadow-md shadow-blue-500/25 transition flex items-center gap-1.5"
              >
                <span>Launch Sim</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
            <p className="text-[11px] text-white/70 leading-relaxed">
              Run spherical Runge-Kutta advection and predict vector flows across 5 strata (0m, 250m, 500m, 1,000m, 2,000m) with 5,000 km in-situ float calibration.
            </p>
          </div>
        )}

        {/* 3. Global Ocean Translucency / Drained Seafloor Mode */}
        <div className="p-4 bg-slate-950/80 rounded-xl border border-white/10 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Eye className="w-4 h-4 text-cyan-400" />
              <span className="text-xs font-semibold text-white">Global Water Translucency</span>
            </div>
            <span className="text-xs font-mono font-bold text-cyan-300">
              {Math.round(globalOceanConfig.waterTranslucency * 100)}% Opacity
            </span>
          </div>

          <p className="text-[11px] text-white/60 leading-relaxed">
            Drain or make water translucent across the globe to inspect the underlying GEBCO bathymetric seafloor depth map, mid-ocean ridges, and trenches.
          </p>

          <input
            type="range"
            min={0.0}
            max={1.0}
            step={0.05}
            value={globalOceanConfig.waterTranslucency}
            onChange={(e) =>
              onChangeGlobalOceanConfig((prev) => ({
                ...prev,
                waterTranslucency: Number(e.target.value),
              }))
            }
            className="w-full accent-cyan-400 cursor-pointer h-1.5 bg-slate-800 rounded-lg"
          />

          <div className="grid grid-cols-3 gap-1.5 pt-1">
            <button
              onClick={() =>
                onChangeGlobalOceanConfig((prev) => ({ ...prev, waterTranslucency: 0.0 }))
              }
              className={`py-1 text-[10px] font-mono rounded-lg border transition ${
                globalOceanConfig.waterTranslucency === 0.0
                  ? 'bg-cyan-500 text-slate-950 font-bold border-cyan-400'
                  : 'bg-white/5 text-white/70 border-white/10 hover:bg-white/10'
              }`}
            >
              Drain Sea (0%)
            </button>
            <button
              onClick={() =>
                onChangeGlobalOceanConfig((prev) => ({ ...prev, waterTranslucency: 0.35 }))
              }
              className={`py-1 text-[10px] font-mono rounded-lg border transition ${
                globalOceanConfig.waterTranslucency === 0.35
                  ? 'bg-cyan-500 text-slate-950 font-bold border-cyan-400'
                  : 'bg-white/5 text-white/70 border-white/10 hover:bg-white/10'
              }`}
            >
              Glass (35%)
            </button>
            <button
              onClick={() =>
                onChangeGlobalOceanConfig((prev) => ({ ...prev, waterTranslucency: 1.0 }))
              }
              className={`py-1 text-[10px] font-mono rounded-lg border transition ${
                globalOceanConfig.waterTranslucency === 1.0
                  ? 'bg-cyan-500 text-slate-950 font-bold border-cyan-400'
                  : 'bg-white/5 text-white/70 border-white/10 hover:bg-white/10'
              }`}
            >
              Opaque (100%)
            </button>
          </div>
        </div>

        {/* 3. Live Bathymetry & Seabed Sounder */}
        <div className="p-4 bg-slate-950/80 rounded-xl border border-white/10 space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-cyan-400 flex items-center gap-1.5">
              <Activity className="w-3.5 h-3.5 animate-pulse" /> Live GEBCO Bathymetry Probe
            </span>
            <span className="text-[10px] text-white/40 font-mono">Hovering Cursor</span>
          </div>

          {currentSample ? (
            <div className="space-y-2.5">
              <div className="flex items-baseline justify-between">
                <span className="text-xs text-white/60">Seafloor Depth</span>
                <span
                  className={`text-lg font-bold font-mono ${
                    currentSample.isOcean ? 'text-cyan-300' : 'text-amber-400'
                  }`}
                >
                  {currentSample.isOcean
                    ? `-${currentSample.depthMeters.toLocaleString()} m`
                    : `+${Math.abs(currentSample.depthMeters).toLocaleString()} m (Land)`}
                </span>
              </div>

              {/* Depth Bar Indicator */}
              {currentSample.isOcean && (
                <div className="space-y-1">
                  <div className="w-full bg-slate-800 h-1.5 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-gradient-to-r from-cyan-400 via-blue-500 to-indigo-700 transition-all duration-300"
                      style={{
                        width: `${Math.min(100, (currentSample.depthMeters / 11000) * 100)}%`,
                      }}
                    />
                  </div>
                  <div className="flex justify-between text-[9px] text-white/40 font-mono">
                    <span>Surface (0m)</span>
                    <span>Abyssal (4000m)</span>
                    <span>Trench (11,000m)</span>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-2 gap-2 pt-1 border-t border-white/5">
                <div className="flex items-center gap-2">
                  <Thermometer className="w-3.5 h-3.5 text-rose-400 flex-shrink-0" />
                  <div>
                    <div className="text-[10px] text-white/50">Sea Surface Temp</div>
                    <div className="text-xs font-semibold text-white font-mono">
                      {currentSample.temperatureC}°C
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <Droplets className="w-3.5 h-3.5 text-blue-400 flex-shrink-0" />
                  <div>
                    <div className="text-[10px] text-white/50">Salinity (SSS)</div>
                    <div className="text-xs font-semibold text-white font-mono">
                      {currentSample.salinityPsu} PSU
                    </div>
                  </div>
                </div>
              </div>

              <div className="pt-2 border-t border-white/5 flex items-center justify-between text-[11px]">
                <span className="text-white/50">Stratification Zone:</span>
                <span className="text-cyan-300 font-medium truncate ml-2">
                  {currentSample.zoneName}
                </span>
              </div>
            </div>
          ) : (
            <div className="text-xs text-white/40 italic py-2 text-center">
              Move cursor over the globe to probe underwater depths
            </div>
          )}
        </div>

        {/* 4. Ocean Surface Currents Simulation */}
        <div className="p-4 bg-slate-950/80 rounded-xl border border-white/10 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Compass className="w-4 h-4 text-cyan-400" />
              <span className="text-xs font-semibold text-white">Ocean Current Streamlines</span>
            </div>
            <button
              onClick={onToggleCurrents}
              className={`w-10 h-5 rounded-full transition-colors flex items-center px-0.5 ${
                showCurrents ? 'bg-cyan-500 justify-end' : 'bg-white/20 justify-start'
              }`}
            >
              <div className="w-4 h-4 rounded-full bg-slate-950 shadow" />
            </button>
          </div>

          <p className="text-[11px] text-white/60 leading-relaxed">
            Vector flow streaks derived from velocity field (<code>uo/vo</code>) showing East/West India Coastal Currents, Monsoon Drifts, and Equatorial Jets.
          </p>

          <div className="flex items-center justify-between pt-1 text-[10px] font-mono">
            <div className="flex items-center gap-1.5">
              <span className="w-3 h-1 rounded bg-cyan-400 inline-block" />
              <span className="text-white/60">&lt; 0.5 m/s</span>
            </div>
            <div className="flex items-center gap-1.5">
              <span className="w-3 h-1 rounded bg-amber-400 inline-block" />
              <span className="text-white/60">0.5–0.8 m/s</span>
            </div>
            <div className="flex items-center gap-1.5">
              <span className="w-3 h-1 rounded bg-rose-500 inline-block" />
              <span className="text-white/60">&gt; 0.8 m/s</span>
            </div>
          </div>
        </div>

        {/* 5. Global Ocean Observation Devices Network */}
        <div className="p-4 bg-slate-950/80 rounded-xl border border-white/10 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Anchor className="w-4 h-4 text-cyan-400" />
              <span className="text-xs font-semibold text-white">Global Ocean Devices</span>
            </div>
            <button
              onClick={onToggleMoorings}
              className={`w-10 h-5 rounded-full transition-colors flex items-center px-0.5 ${
                showMoorings ? 'bg-cyan-500 justify-end' : 'bg-white/20 justify-start'
              }`}
            >
              <div className="w-4 h-4 rounded-full bg-slate-950 shadow" />
            </button>
          </div>

          <p className="text-[11px] text-white/60 leading-relaxed">
            Locations of every float, moored buoy, and tsunami gauge worldwide (Argo, OMNI, RAMA, TAO, PIRATA, DART).
          </p>

          <div className="flex flex-wrap gap-1 pt-1">
            {[
              { id: 'all', label: `All (${INCOIS_MOORINGS.length})` },
              { id: 'argo', label: 'Argo Floats 🔵' },
              { id: 'mooring', label: 'Moorings 🟠' },
              { id: 'dart', label: 'DART Tsunami 🔴' },
              { id: 'glider', label: 'Gliders 🟣' },
            ].map((f) => (
              <button
                key={f.id}
                onClick={() => setDeviceFilter(f.id as any)}
                className={`px-2 py-0.5 rounded-md text-[10px] font-medium transition ${
                  deviceFilter === f.id
                    ? 'bg-cyan-500 text-slate-950 font-bold'
                    : 'bg-white/5 text-white/60 hover:text-white hover:bg-white/10'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>

          <div className="relative">
            <Search className="w-3.5 h-3.5 absolute left-2.5 top-2 text-white/40" />
            <input
              type="text"
              placeholder="Filter float ID or ocean..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full bg-slate-900 border border-white/10 rounded-lg pl-8 pr-3 py-1 text-xs text-white placeholder-white/30 outline-none focus:border-cyan-500 font-mono"
            />
          </div>

          {showMoorings && (
            <div className="space-y-1.5 max-h-52 overflow-y-auto custom-scrollbar pt-1">
              {filteredDevices.slice(0, 50).map((m) => {
                const badgeColor =
                  m.category === 'argo'
                    ? 'text-cyan-400 bg-cyan-950/60 border-cyan-800'
                    : m.category === 'dart'
                    ? 'text-rose-400 bg-rose-950/60 border-rose-800'
                    : m.category === 'glider'
                    ? 'text-purple-400 bg-purple-950/60 border-purple-800'
                    : 'text-amber-400 bg-amber-950/60 border-amber-800';

                return (
                  <button
                    key={m.id}
                    onClick={() => {
                      onSelectMooring(m);
                      onFlyTo(m.lat, m.lon, 200000, 0, -50);
                    }}
                    className="w-full p-2 bg-white/5 hover:bg-cyan-500/10 rounded-lg border border-white/5 text-left transition flex items-center justify-between group"
                  >
                    <div className="min-w-0 flex-1 pr-2">
                      <div className="flex items-center gap-1.5">
                        <span className={`text-[9px] font-mono px-1.5 py-0.2 rounded border ${badgeColor}`}>
                          {m.id}
                        </span>
                        <span className="text-xs font-medium text-white group-hover:text-cyan-300 truncate">
                          {m.name}
                        </span>
                      </div>
                      <div className="text-[10px] text-white/50 truncate mt-0.5">
                        {m.organization} • {m.lat.toFixed(1)}°, {m.lon.toFixed(1)}°
                      </div>
                    </div>
                    <div className="flex items-center gap-1 text-[10px] text-cyan-400 font-mono flex-shrink-0">
                      <span>{m.depth}m</span>
                      <ArrowRight className="w-3 h-3 group-hover:translate-x-0.5 transition-transform" />
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
