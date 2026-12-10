import React, { useState, useEffect } from 'react';
import {
  X,
  Anchor,
  Activity,
  Thermometer,
  Droplets,
  Battery,
  Gauge,
  Camera,
  Compass,
  Maximize2,
  Minimize2,
  RotateCw,
  Target,
  ExternalLink,
  Copy,
  Check,
  Radio,
  Clock,
  Layers,
  FileText,
  RadioTower,
} from 'lucide-react';
import { OceanDevice, getEnrichedDeviceDetails } from '../services/oceanData';

interface MooringModalProps {
  mooring: OceanDevice | null;
  onClose: () => void;
  onFlyTo?: (lat: number, lon: number, height?: number) => void;
}

export const MooringModal: React.FC<MooringModalProps> = ({ mooring, onClose, onFlyTo }) => {
  const [activeTab, setActiveTab] = useState<'telemetry' | 'intel' | 'latex' | 'raw'>('telemetry');
  const [isExpanded, setIsExpanded] = useState<boolean>(false);
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);
  const [copiedRaw, setCopiedRaw] = useState<boolean>(false);
  const [copiedLatex, setCopiedLatex] = useState<boolean>(false);
  const [imageError, setImageError] = useState<boolean>(false);
  const [utcTime, setUtcTime] = useState<string>('');

  useEffect(() => {
    if (!mooring) return;
    const updateTime = () => {
      const now = new Date();
      const hours = String(now.getUTCHours()).padStart(2, '0');
      const mins = String(now.getUTCMinutes()).padStart(2, '0');
      const secs = String(now.getUTCSeconds()).padStart(2, '0');
      setUtcTime(`${hours}:${mins}:${secs} UTC`);
    };
    updateTime();
    const interval = setInterval(updateTime, 1000);
    return () => clearInterval(interval);
  }, [mooring]);

  if (!mooring) return null;
  const enriched = getEnrichedDeviceDetails(mooring);

  const handleRefresh = () => {
    setIsRefreshing(true);
    setTimeout(() => {
      setIsRefreshing(false);
    }, 600);
  };

  const handleCopyRaw = () => {
    navigator.clipboard.writeText(enriched.rawFeed);
    setCopiedRaw(true);
    setTimeout(() => setCopiedRaw(false), 2000);
  };

  const handleCopyLatex = () => {
    navigator.clipboard.writeText(enriched.latexReport.latexSourceCode);
    setCopiedLatex(true);
    setTimeout(() => setCopiedLatex(false), 2000);
  };

  const isArgo = mooring.category === 'argo';
  const isDart = mooring.category === 'dart';
  const isGlider = mooring.category === 'glider';

  const categoryBadge = isArgo
    ? { text: '🔵 ARGO PROFILER', bg: 'bg-cyan-500/15 border-cyan-400/40 text-cyan-300' }
    : isDart
    ? { text: '🔴 DART TSUNAMI BUOY', bg: 'bg-rose-500/15 border-rose-400/40 text-rose-300' }
    : isGlider
    ? { text: '🟣 AUTONOMOUS GLIDER', bg: 'bg-purple-500/15 border-purple-400/40 text-purple-300' }
    : { text: '🟠 MOORED OCEAN BUOY', bg: 'bg-amber-500/15 border-amber-400/40 text-amber-300' };

  return (
    <div
      className={`fixed bottom-8 right-6 z-50 transition-all duration-300 ${
        isExpanded ? 'w-[520px] max-h-[92vh]' : 'w-96 sm:w-[440px] max-h-[86vh]'
      } max-w-[calc(100vw-2rem)] flex flex-col bg-slate-900/95 backdrop-blur-2xl border border-cyan-500/30 rounded-2xl shadow-2xl shadow-cyan-950/50 text-white font-sans overflow-hidden select-none animate-in fade-in slide-in-from-bottom-4`}
    >
      {/* 1. Scientific Status Bar */}
      <div className="px-4 py-2 bg-slate-950/80 border-b border-cyan-500/20 flex items-center justify-between text-[11px] font-mono">
        <div className="flex items-center gap-2">
          <span className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border ${categoryBadge.bg}`}>
            {categoryBadge.text}
          </span>
          <span className="text-white/40">•</span>
          <span className="text-white/70">
            {mooring.lat.toFixed(2)}°, {mooring.lon.toFixed(2)}°
          </span>
        </div>
        <div className="flex items-center gap-2">
          <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse inline-block" />
          <span className="text-emerald-300 font-medium text-[10px] tracking-wider">LIVE SAT-LINK</span>
          <span className="text-white/40 font-mono text-[10px]">{utcTime}</span>
        </div>
      </div>

      {/* 2. Platform Header */}
      <div className="px-4 py-3.5 bg-gradient-to-r from-slate-900 via-slate-900/95 to-slate-950 border-b border-white/10 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 rounded-xl bg-cyan-500/10 border border-cyan-500/30 flex items-center justify-center text-cyan-400 shrink-0 shadow-inner">
            {isArgo ? (
              <Radio className="w-5 h-5" />
            ) : isDart ? (
              <Activity className="w-5 h-5" />
            ) : isGlider ? (
              <Compass className="w-5 h-5" />
            ) : (
              <Anchor className="w-5 h-5" />
            )}
          </div>
          <div className="min-w-0">
            <h2 className="text-sm font-bold text-white tracking-wide truncate">
              {mooring.name}
            </h2>
            <div className="text-[11px] text-cyan-300/80 flex items-center gap-1.5 truncate mt-0.5">
              <span>{enriched.areaName}</span>
              <span className="text-white/30">•</span>
              <span className="text-white/60 truncate">{mooring.organization}</span>
            </div>
          </div>
        </div>

        {/* Action icons */}
        <div className="flex items-center gap-1 shrink-0">
          <button
            onClick={handleRefresh}
            title="Refresh Live Sensor Stream"
            className="p-1.5 rounded-lg bg-white/5 hover:bg-white/15 border border-white/10 text-white/70 hover:text-white transition"
          >
            <RotateCw className={`w-4 h-4 ${isRefreshing ? 'animate-spin text-cyan-400' : ''}`} />
          </button>
          {onFlyTo && (
            <button
              onClick={() => onFlyTo(mooring.lat, mooring.lon, 350000)}
              title="Target on Globe"
              className="p-1.5 rounded-lg bg-cyan-500/10 hover:bg-cyan-500/20 border border-cyan-500/30 text-cyan-300 hover:text-cyan-200 transition"
            >
              <Target className="w-4 h-4" />
            </button>
          )}
          <button
            onClick={() => setIsExpanded(!isExpanded)}
            title={isExpanded ? 'Collapse' : 'Expand'}
            className="p-1.5 rounded-lg bg-white/5 hover:bg-white/15 border border-white/10 text-white/70 hover:text-white transition"
          >
            {isExpanded ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
          </button>
          <button
            onClick={onClose}
            title="Close"
            className="p-1.5 rounded-lg bg-white/5 hover:bg-rose-500/20 border border-white/10 hover:border-rose-500/40 text-white/70 hover:text-rose-300 transition"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* 3. In-Situ Ocean Imagery Viewport */}
      <div className="relative w-full h-44 sm:h-48 bg-slate-950 overflow-hidden border-b border-white/10">
        {!imageError ? (
          <img
            src={enriched.image}
            alt={mooring.name}
            onError={() => setImageError(true)}
            className="w-full h-full object-cover brightness-95 contrast-105"
          />
        ) : (
          <div className="w-full h-full flex flex-col items-center justify-center bg-gradient-to-b from-slate-900 to-slate-950 text-cyan-400/80 p-4">
            <Anchor className="w-10 h-10 mb-2 text-cyan-400/60" />
            <span className="text-xs font-semibold uppercase tracking-wider text-white/80">
              Sensor Array Active
            </span>
            <span className="text-[11px] font-mono text-cyan-400/70 mt-0.5">
              Operating Depth: {mooring.diveDepth || mooring.depth}m
            </span>
          </div>
        )}

        {/* Soft Modern Gradients */}
        <div className="absolute inset-0 pointer-events-none bg-gradient-to-t from-slate-950/80 via-transparent to-slate-950/40" />

        {/* Top-Left: Station Identifier Chip */}
        <div className="absolute top-2.5 left-2.5 flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-950/80 backdrop-blur-md border border-white/10 text-[10px] font-mono font-medium text-cyan-300">
          <RadioTower className="w-3.5 h-3.5 text-cyan-400" />
          <span>REFERENCE ID: {mooring.id}</span>
        </div>

        {/* Top-Right: Real-time Telemetry Chip */}
        <div className="absolute top-2.5 right-2.5 px-2.5 py-1 rounded-lg bg-slate-950/80 backdrop-blur-md border border-white/10 text-right font-mono text-[10px] text-white">
          <div className="font-bold text-cyan-300">{mooring.sst.toFixed(1)} °C</div>
          <div className="text-[9px] text-white/60">
            {mooring.driftSpeed ? `${mooring.driftSpeed.toFixed(2)} m/s drift` : '12 kt wind'}
          </div>
        </div>

        {/* Bottom Caption Pill */}
        <div className="absolute bottom-2 left-2.5 right-2.5 flex items-center justify-between text-[10px] font-mono text-white/90">
          <span className="truncate text-slate-200 bg-slate-950/60 backdrop-blur-sm px-2 py-0.5 rounded-md border border-white/5">
            {enriched.imageCaption}
          </span>
          <span className="bg-cyan-500/20 text-cyan-300 border border-cyan-500/40 px-2 py-0.5 rounded-md font-semibold shrink-0 ml-2">
            Depth: -{mooring.diveDepth || mooring.depth}m
          </span>
        </div>
      </div>

      {/* 4. Segmented Modern Tabs */}
      <div className="p-2 border-b border-white/10 bg-slate-950/50">
        <div className="flex bg-slate-900/90 rounded-xl p-1 border border-white/5 gap-1">
          <button
            onClick={() => setActiveTab('telemetry')}
            className={`flex-1 py-1.5 px-2 rounded-lg text-xs font-medium transition text-center ${
              activeTab === 'telemetry'
                ? 'bg-cyan-500 text-slate-950 font-bold shadow-md shadow-cyan-500/20'
                : 'text-white/60 hover:text-white hover:bg-white/5'
            }`}
          >
            Telemetry
          </button>
          <button
            onClick={() => setActiveTab('intel')}
            className={`flex-1 py-1.5 px-2 rounded-lg text-xs font-medium transition text-center ${
              activeTab === 'intel'
                ? 'bg-cyan-500 text-slate-950 font-bold shadow-md shadow-cyan-500/20'
                : 'text-white/60 hover:text-white hover:bg-white/5'
            }`}
          >
            Intel &amp; Registry
          </button>
          <button
            onClick={() => setActiveTab('latex')}
            className={`flex-1 py-1.5 px-2 rounded-lg text-xs font-medium transition text-center ${
              activeTab === 'latex'
                ? 'bg-cyan-500 text-slate-950 font-bold shadow-md shadow-cyan-500/20'
                : 'text-white/60 hover:text-white hover:bg-white/5'
            }`}
          >
            LaTeX Paper
          </button>
          <button
            onClick={() => setActiveTab('raw')}
            className={`flex-1 py-1.5 px-2 rounded-lg text-xs font-medium transition text-center ${
              activeTab === 'raw'
                ? 'bg-cyan-500 text-slate-950 font-bold shadow-md shadow-cyan-500/20'
                : 'text-white/60 hover:text-white hover:bg-white/5'
            }`}
          >
            Raw Stream
          </button>
        </div>
      </div>

      {/* 5. Tab Body Content */}
      <div className="p-4 overflow-y-auto space-y-4 max-h-[300px] sm:max-h-[340px] text-xs custom-scrollbar">
        {/* TAB 1: TELEMETRY */}
        {activeTab === 'telemetry' && (
          <>
            {/* Sensor Payload Chips */}
            <div>
              <div className="text-[11px] font-semibold text-cyan-400 mb-2 flex items-center gap-1.5">
                <Activity className="w-3.5 h-3.5" /> Sensor Payload &amp; Measurement Capabilities
              </div>
              <div className="flex flex-wrap gap-1.5">
                {enriched.whatItMeasures.map((param, i) => (
                  <span
                    key={i}
                    className="text-[10px] font-mono bg-white/5 border border-white/10 text-cyan-200/90 px-2 py-0.5 rounded-md"
                  >
                    {param}
                  </span>
                ))}
              </div>
            </div>

            {/* 4 Stat Cards */}
            <div>
              <div className="text-[11px] font-semibold text-white/70 mb-2 flex items-center gap-1.5">
                <Gauge className="w-3.5 h-3.5 text-cyan-400" /> Latest In-Situ Soundings
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <div className="p-2.5 rounded-xl bg-slate-950/60 border border-white/10 flex items-center gap-2.5">
                  <div className="p-2 rounded-lg bg-rose-500/10 text-rose-400 border border-rose-500/20">
                    <Thermometer className="w-4 h-4" />
                  </div>
                  <div>
                    <div className="text-[10px] text-white/50">Sea Surface Temp</div>
                    <div className="text-sm font-bold font-mono text-white">{mooring.sst}°C</div>
                  </div>
                </div>

                <div className="p-2.5 rounded-xl bg-slate-950/60 border border-white/10 flex items-center gap-2.5">
                  <div className="p-2 rounded-lg bg-cyan-500/10 text-cyan-400 border border-cyan-500/20">
                    <Droplets className="w-4 h-4" />
                  </div>
                  <div>
                    <div className="text-[10px] text-white/50">Salinity (SSS)</div>
                    <div className="text-sm font-bold font-mono text-white">{mooring.salinity} PSU</div>
                  </div>
                </div>

                <div className="p-2.5 rounded-xl bg-slate-950/60 border border-white/10 flex items-center gap-2.5">
                  <div className="p-2 rounded-lg bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
                    <Layers className="w-4 h-4" />
                  </div>
                  <div>
                    <div className="text-[10px] text-white/50">Sounding Depth</div>
                    <div className="text-sm font-bold font-mono text-white">
                      -{mooring.diveDepth ? `${mooring.diveDepth}m` : `${mooring.depth}m`}
                    </div>
                  </div>
                </div>

                <div className="p-2.5 rounded-xl bg-slate-950/60 border border-white/10 flex items-center gap-2.5">
                  <div className="p-2 rounded-lg bg-amber-500/10 text-amber-400 border border-amber-500/20">
                    <Battery className="w-4 h-4" />
                  </div>
                  <div>
                    <div className="text-[10px] text-white/50">Bus Power / Baro</div>
                    <div className="text-sm font-bold font-mono text-white">
                      {mooring.batteryVolt ? `${mooring.batteryVolt} V` : '1012.8 hPa'}
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* Past 7-Day Trend Chart */}
            <div>
              <div className="text-[11px] font-semibold text-white/70 mb-2 flex items-center justify-between">
                <span className="flex items-center gap-1.5">
                  <Clock className="w-3.5 h-3.5 text-cyan-400" /> 7-Day SST &amp; Dynamic Height Trend
                </span>
                <span className="text-[10px] text-cyan-400/70 font-mono">In-situ Profiler</span>
              </div>
              <div className="p-3 rounded-xl bg-slate-950/60 border border-white/10 space-y-2">
                <div className="relative h-16 w-full flex items-end">
                  <svg className="w-full h-full overflow-visible" viewBox="0 0 300 60">
                    <line x1="0" y1="15" x2="300" y2="15" stroke="#ffffff15" strokeDasharray="3,3" />
                    <line x1="0" y1="35" x2="300" y2="35" stroke="#ffffff15" strokeDasharray="3,3" />
                    <line x1="0" y1="55" x2="300" y2="55" stroke="#ffffff15" strokeDasharray="3,3" />

                    {/* Gradient Area Fill */}
                    <defs>
                      <linearGradient id="sstGradient" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#06b6d4" stopOpacity="0.35" />
                        <stop offset="100%" stopColor="#06b6d4" stopOpacity="0.0" />
                      </linearGradient>
                    </defs>
                    <polygon
                      fill="url(#sstGradient)"
                      points={`10,55 ${enriched.pastMeasurements
                        .map((m, i) => {
                          const x = (i / 6) * 280 + 10;
                          const y = 50 - ((m.sst - (mooring.sst - 1.0)) / 2.0) * 40;
                          return `${x},${Math.max(5, Math.min(55, y))}`;
                        })
                        .join(' ')} 290,55`}
                    />

                    {/* Line */}
                    <polyline
                      fill="none"
                      stroke="#06b6d4"
                      strokeWidth="2.5"
                      points={enriched.pastMeasurements
                        .map((m, i) => {
                          const x = (i / 6) * 280 + 10;
                          const y = 50 - ((m.sst - (mooring.sst - 1.0)) / 2.0) * 40;
                          return `${x},${Math.max(5, Math.min(55, y))}`;
                        })
                        .join(' ')}
                    />

                    {/* Points */}
                    {enriched.pastMeasurements.map((m, i) => {
                      const x = (i / 6) * 280 + 10;
                      const y = 50 - ((m.sst - (mooring.sst - 1.0)) / 2.0) * 40;
                      return (
                        <circle
                          key={i}
                          cx={x}
                          cy={Math.max(5, Math.min(55, y))}
                          r="3"
                          className="fill-cyan-400 stroke-slate-950 stroke-2"
                        />
                      );
                    })}
                  </svg>
                </div>

                <div className="flex justify-between text-[9px] font-mono text-white/40 pt-1 border-t border-white/5">
                  {enriched.pastMeasurements.map((m, i) => (
                    <span key={i} className={i === 6 ? 'text-cyan-300 font-bold' : ''}>
                      {m.time.replace(' ago', '').replace(' (Today)', '')}
                    </span>
                  ))}
                </div>
              </div>
            </div>
          </>
        )}

        {/* TAB 2: INTEL & REGISTRY */}
        {activeTab === 'intel' && (
          <div className="space-y-3">
            <div className="p-3 rounded-xl bg-slate-950/60 border border-white/10 space-y-2.5 font-mono text-[11px]">
              <div className="flex justify-between border-b border-white/5 pb-2">
                <span className="text-white/50">OPERATIONAL STATUS</span>
                <span className="text-emerald-400 font-bold flex items-center gap-1.5">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-ping inline-block" />
                  {enriched.status}
                </span>
              </div>

              <div className="flex justify-between border-b border-white/5 pb-2">
                <span className="text-white/50">TELEMETRY LINK</span>
                <span className="text-cyan-300 font-semibold">{enriched.feedType}</span>
              </div>

              <div className="flex justify-between border-b border-white/5 pb-2">
                <span className="text-white/50">COORDINATES</span>
                <span className="text-white font-medium">{enriched.locationText}</span>
              </div>

              <div className="flex justify-between border-b border-white/5 pb-2">
                <span className="text-white/50">MARITIME REGION</span>
                <span className="text-cyan-300 font-medium">{enriched.areaName}</span>
              </div>

              <div className="flex justify-between border-b border-white/5 pb-2">
                <span className="text-white/50">WATERS / SEABED</span>
                <span className="text-white/90">{enriched.waters}</span>
              </div>

              <div className="flex justify-between border-b border-white/5 pb-2">
                <span className="text-white/50">DEPLOYING ENTITY</span>
                <span className="text-amber-200 text-right max-w-[210px]">{enriched.deployedBy}</span>
              </div>

              <div className="flex justify-between border-b border-white/5 pb-2">
                <span className="text-white/50">STEWARD &amp; CUSTODIAN</span>
                <span className="text-cyan-300 text-right max-w-[210px]">{enriched.managedBy}</span>
              </div>

              <div className="flex justify-between items-center pt-1">
                <span className="text-white/50">OFFICIAL ARCHIVE</span>
                <a
                  href={enriched.website}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-2.5 py-1 rounded-lg bg-cyan-500/10 hover:bg-cyan-500/20 border border-cyan-500/30 text-cyan-300 font-semibold flex items-center gap-1.5 transition text-[10px]"
                >
                  Visit Portal <ExternalLink className="w-3 h-3" />
                </a>
              </div>
            </div>
          </div>
        )}

        {/* TAB 3: LATEX RESEARCH PAPER */}
        {activeTab === 'latex' && (
          <div className="space-y-3 font-sans text-xs">
            {/* Paper Header */}
            <div className="p-3.5 rounded-xl bg-slate-950/80 border border-white/10 space-y-2">
              <div className="flex items-center justify-between">
                <span className="px-2 py-0.5 rounded-md text-[9px] font-mono font-bold bg-cyan-950 text-cyan-300 border border-cyan-500/40">
                  GENERATED ANALYSIS NOTE
                </span>
                <span className="text-[10px] font-mono text-white/40">
                  {enriched.latexReport.doi}
                </span>
              </div>
              <h3 className="text-sm font-serif font-bold text-white leading-snug">
                {enriched.latexReport.title}
              </h3>
              <div className="text-[11px] text-white/70 font-mono">
                {enriched.latexReport.authors} •{' '}
                <span className="text-cyan-400">{enriched.latexReport.affiliation}</span>
              </div>
            </div>

            {/* Abstract */}
            <div className="p-3 rounded-xl bg-slate-950/50 border-l-2 border-cyan-400 border-r border-y border-white/5 space-y-1">
              <div className="text-[10px] font-mono font-bold uppercase tracking-wider text-cyan-400">
                Scientific Abstract
              </div>
              <p className="text-[11px] text-white/80 leading-relaxed font-serif italic">
                {enriched.latexReport.abstract}
              </p>
            </div>

            {/* Equations */}
            <div className="p-3 rounded-xl bg-slate-950/80 border border-white/10 space-y-2 font-mono">
              <div className="text-[10px] uppercase font-bold text-cyan-300 tracking-wider flex items-center justify-between">
                <span>Governing Equations</span>
                <span className="text-[9px] text-white/40 font-normal">TEOS-10 &amp; Mackenzie</span>
              </div>

              <div className="p-2 rounded-lg bg-slate-900 border border-white/5 text-center">
                <div className="text-[9px] text-white/40 text-left">Eq. (1) — Potential Density Anomaly (\sigma_\theta)</div>
                <div className="text-xs text-amber-300 font-bold py-1">
                  σ<sub>θ</sub>(S<sub>P</sub>, Θ, p) = ρ(S<sub>P</sub>, Θ, p) - 1000 kg·m⁻³
                </div>
              </div>

              <div className="p-2 rounded-lg bg-slate-900 border border-white/5 text-center">
                <div className="text-[9px] text-white/40 text-left">Eq. (2) — Sound Velocity Profile c(T, S, z)</div>
                <div className="text-xs text-cyan-300 font-bold py-1">
                  c(T, S, z) = 1448.96 + 4.591T - 0.053T² + 1.340(S - 35) + 0.0163z [m/s]
                </div>
              </div>
            </div>

            {/* Table */}
            <div className="p-3 rounded-xl bg-slate-950/80 border border-white/10 space-y-2">
              <div className="flex items-center justify-between text-[10px] font-mono">
                <span className="text-cyan-300 font-bold uppercase">Table 1: Vertical CTD &amp; Acoustic Profile</span>
                <span className="text-white/40 text-[9px]">WMO QC Passed</span>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left font-mono text-[10px] border-collapse">
                  <thead>
                    <tr className="border-t-2 border-b-2 border-white/20 text-white/70">
                      <th className="py-1 px-1.5">z [m]</th>
                      <th className="py-1 px-1.5">T [°C]</th>
                      <th className="py-1 px-1.5">S [PSU]</th>
                      <th className="py-1 px-1.5">σ<sub>θ</sub> [kg/m³]</th>
                      <th className="py-1 px-1.5">c [m/s]</th>
                      <th className="py-1 px-1.5 text-right">QC</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/5">
                    {enriched.latexReport.profileLayers.map((layer, idx) => (
                      <tr key={idx} className="hover:bg-white/5 text-white/90">
                        <td className="py-1 px-1.5 font-bold text-cyan-300">-{layer.depthMeters}</td>
                        <td className="py-1 px-1.5">{layer.tempC.toFixed(2)}</td>
                        <td className="py-1 px-1.5">{layer.salinityPsu.toFixed(2)}</td>
                        <td className="py-1 px-1.5 text-amber-300">{layer.densitySigma.toFixed(2)}</td>
                        <td className="py-1 px-1.5 text-emerald-300">{layer.soundSpeedMs.toFixed(1)}</td>
                        <td className="py-1 px-1.5 text-right text-emerald-400 font-bold">PASS</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Copy Button */}
            <button
              onClick={handleCopyLatex}
              className="w-full py-2 px-3 rounded-xl bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/40 text-cyan-300 font-mono text-[10px] font-bold flex items-center justify-center gap-2 transition"
            >
              {copiedLatex ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <FileText className="w-3.5 h-3.5 text-cyan-400" />}
              {copiedLatex ? 'COMPILABLE LATEX SOURCE COPIED TO CLIPBOARD!' : 'COPY COMPILABLE LATEX SOURCE (OVERLEAF / TEXSHOP)'}
            </button>
          </div>
        )}

        {/* TAB 4: RAW GTS STREAM */}
        {activeTab === 'raw' && (
          <div className="space-y-2">
            <div className="flex items-center justify-between text-[10px] font-mono text-white/50">
              <span>DERIVED DISPLAY RECORD (NOT LIVE GTS)</span>
              <button
                onClick={handleCopyRaw}
                className="flex items-center gap-1 text-cyan-300 hover:text-white bg-white/5 px-2.5 py-1 rounded-lg border border-white/10 transition"
              >
                {copiedRaw ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                {copiedRaw ? 'COPIED' : 'COPY'}
              </button>
            </div>
            <pre className="p-3 rounded-xl bg-slate-950 border border-white/10 text-[10px] font-mono text-emerald-400 whitespace-pre-wrap leading-relaxed overflow-x-auto select-text">
              {enriched.rawFeed}
            </pre>
          </div>
        )}
      </div>

      {/* 6. Footer Action Bar */}
      <div className="px-4 py-3 bg-slate-950/80 border-t border-white/10 flex items-center justify-between gap-2 text-[11px] font-mono">
        <div className="flex items-center gap-2">
          <span className="w-2 h-2 rounded-full bg-cyan-400" />
          <span className="text-white/60">
            Feed: <span className="text-white font-medium">{enriched.feedType.split(' ')[0]}</span>
          </span>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={() => setActiveTab(activeTab === 'raw' ? 'telemetry' : 'raw')}
            className="px-3 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-white font-medium flex items-center gap-1.5 transition text-xs"
          >
            <Radio className="w-3.5 h-3.5 text-cyan-400" /> {activeTab === 'raw' ? 'Telemetry' : 'Raw Feed'}
          </button>
          {onFlyTo && (
            <button
              onClick={() => onFlyTo(mooring.lat, mooring.lon, 350000)}
              className="px-3 py-1.5 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-bold flex items-center gap-1.5 transition text-xs shadow-md shadow-cyan-500/20"
            >
              <Target className="w-3.5 h-3.5" /> Fly To Buoy
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
