import React, { useState } from 'react';
import {
  Waves,
  HelpCircle,
  Settings,
  Share2,
  AlertTriangle,
  ChevronRight,
  Download,
  Info,
  Compass,
} from 'lucide-react';
import { ActiveAppMode } from '../types';

interface CompareProfile {
  id: string;
  name: string;
  dateObs: string;
  dateModel: string;
  timeOffset: string;
  latObs: number;
  lonObs: number;
  latModel: number;
  lonModel: number;
  distanceKm: number;
  status: 'Pass' | 'Flagged';
  depthRange: string;
  flaggedCount: number;
  notes: string;
  obsFile: string;
  modelFile: string;
  corrFile: string;
  // CTD Sounding Profile Data points (0 to 1000m)
  tempObs: { depth: number; val: number }[];
  tempModel: { depth: number; val: number }[];
  tempCorr: { depth: number; val: number }[];
  salObs: { depth: number; val: number }[];
  salModel: { depth: number; val: number }[];
  salCorr: { depth: number; val: number }[];
}

const PROFILES: CompareProfile[] = [
  {
    id: 'demo-argo-03',
    name: 'demo-argo-03',
    dateObs: '2023-11-14 06:12 UTC',
    dateModel: '2023-11-14 00:00 UTC',
    timeOffset: '6.2 hours',
    latObs: 6.1,
    lonObs: 81.2,
    latModel: 6.3,
    lonModel: 81.0,
    distanceKm: 112,
    status: 'Pass',
    depthRange: '8 – 995 m',
    flaggedCount: 0,
    notes: 'No issues detected (in demo data)',
    obsFile: 'demo-argo-03.nc',
    modelFile: 'ocean_model_demo.nc',
    corrFile: 'ocean_model_demo_v2.nc',
    tempObs: [
      { depth: 8, val: 28.9 }, { depth: 50, val: 28.5 }, { depth: 100, val: 26.8 },
      { depth: 150, val: 23.2 }, { depth: 200, val: 19.4 }, { depth: 250, val: 16.5 },
      { depth: 300, val: 14.1 }, { depth: 400, val: 11.5 }, { depth: 500, val: 9.8 },
      { depth: 600, val: 8.5 }, { depth: 750, val: 7.4 }, { depth: 900, val: 6.8 },
      { depth: 995, val: 6.3 },
    ],
    tempModel: [
      { depth: 0, val: 28.4 }, { depth: 50, val: 27.8 }, { depth: 100, val: 25.9 },
      { depth: 150, val: 22.1 }, { depth: 200, val: 18.2 }, { depth: 250, val: 15.3 },
      { depth: 300, val: 13.0 }, { depth: 400, val: 10.6 }, { depth: 500, val: 9.1 },
      { depth: 600, val: 8.1 }, { depth: 750, val: 7.2 }, { depth: 900, val: 6.7 },
      { depth: 1000, val: 6.4 },
    ],
    tempCorr: [
      { depth: 0, val: 28.7 }, { depth: 50, val: 28.3 }, { depth: 100, val: 26.6 },
      { depth: 150, val: 23.0 }, { depth: 200, val: 19.1 }, { depth: 250, val: 16.2 },
      { depth: 300, val: 13.9 }, { depth: 400, val: 11.4 }, { depth: 500, val: 9.6 },
      { depth: 600, val: 8.4 }, { depth: 750, val: 7.3 }, { depth: 900, val: 6.7 },
      { depth: 1000, val: 6.3 },
    ],
    salObs: [
      { depth: 8, val: 34.85 }, { depth: 50, val: 35.15 }, { depth: 100, val: 35.65 },
      { depth: 130, val: 35.85 }, { depth: 180, val: 35.60 }, { depth: 250, val: 35.25 },
      { depth: 350, val: 34.95 }, { depth: 500, val: 34.82 }, { depth: 700, val: 34.78 },
      { depth: 995, val: 34.74 },
    ],
    salModel: [
      { depth: 0, val: 34.70 }, { depth: 50, val: 35.00 }, { depth: 100, val: 35.45 },
      { depth: 150, val: 35.75 }, { depth: 200, val: 35.50 }, { depth: 250, val: 35.15 },
      { depth: 350, val: 34.90 }, { depth: 500, val: 34.80 }, { depth: 700, val: 34.76 },
      { depth: 1000, val: 34.72 },
    ],
    salCorr: [
      { depth: 0, val: 34.80 }, { depth: 50, val: 35.10 }, { depth: 100, val: 35.60 },
      { depth: 130, val: 35.80 }, { depth: 180, val: 35.55 }, { depth: 250, val: 35.22 },
      { depth: 350, val: 34.93 }, { depth: 500, val: 34.81 }, { depth: 700, val: 34.77 },
      { depth: 1000, val: 34.73 },
    ],
  },
  {
    id: 'demo-argo-07',
    name: 'demo-argo-07',
    dateObs: '2023-11-02 13:40 UTC',
    dateModel: '2023-11-02 12:00 UTC',
    timeOffset: '1.7 hours',
    latObs: 4.8,
    lonObs: 78.5,
    latModel: 4.9,
    lonModel: 78.7,
    distanceKm: 284,
    status: 'Pass',
    depthRange: '5 – 1000 m',
    flaggedCount: 0,
    notes: 'No issues detected (in demo data)',
    obsFile: 'demo-argo-07.nc',
    modelFile: 'ocean_model_demo.nc',
    corrFile: 'ocean_model_demo_v2.nc',
    tempObs: [
      { depth: 5, val: 29.2 }, { depth: 50, val: 28.8 }, { depth: 100, val: 27.1 },
      { depth: 250, val: 17.2 }, { depth: 500, val: 10.1 }, { depth: 1000, val: 6.5 },
    ],
    tempModel: [
      { depth: 0, val: 28.8 }, { depth: 50, val: 28.1 }, { depth: 100, val: 26.3 },
      { depth: 250, val: 16.0 }, { depth: 500, val: 9.4 }, { depth: 1000, val: 6.4 },
    ],
    tempCorr: [
      { depth: 0, val: 29.1 }, { depth: 50, val: 28.7 }, { depth: 100, val: 27.0 },
      { depth: 250, val: 17.0 }, { depth: 500, val: 10.0 }, { depth: 1000, val: 6.5 },
    ],
    salObs: [
      { depth: 5, val: 35.1 }, { depth: 150, val: 35.8 }, { depth: 250, val: 35.3 },
      { depth: 500, val: 34.85 }, { depth: 1000, val: 34.75 },
    ],
    salModel: [
      { depth: 0, val: 34.9 }, { depth: 150, val: 35.6 }, { depth: 250, val: 35.2 },
      { depth: 500, val: 34.82 }, { depth: 1000, val: 34.73 },
    ],
    salCorr: [
      { depth: 0, val: 35.05 }, { depth: 150, val: 35.75 }, { depth: 250, val: 35.28 },
      { depth: 500, val: 34.84 }, { depth: 1000, val: 34.74 },
    ],
  },
  {
    id: 'demo-argo-12',
    name: 'demo-argo-12',
    dateObs: '2023-10-18 02:21 UTC',
    dateModel: '2023-10-18 00:00 UTC',
    timeOffset: '2.3 hours',
    latObs: 9.2,
    lonObs: 73.1,
    latModel: 9.1,
    lonModel: 73.0,
    distanceKm: 412,
    status: 'Pass',
    depthRange: '10 – 980 m',
    flaggedCount: 0,
    notes: 'No issues detected (in demo data)',
    obsFile: 'demo-argo-12.nc',
    modelFile: 'ocean_model_demo.nc',
    corrFile: 'ocean_model_demo_v2.nc',
    tempObs: [
      { depth: 10, val: 28.3 }, { depth: 100, val: 25.5 }, { depth: 250, val: 15.8 },
      { depth: 500, val: 9.2 }, { depth: 980, val: 6.1 },
    ],
    tempModel: [
      { depth: 0, val: 27.9 }, { depth: 100, val: 24.8 }, { depth: 250, val: 14.9 },
      { depth: 500, val: 8.8 }, { depth: 1000, val: 6.2 },
    ],
    tempCorr: [
      { depth: 0, val: 28.2 }, { depth: 100, val: 25.3 }, { depth: 250, val: 15.6 },
      { depth: 500, val: 9.1 }, { depth: 1000, val: 6.1 },
    ],
    salObs: [
      { depth: 10, val: 35.4 }, { depth: 120, val: 36.1 }, { depth: 250, val: 35.5 },
      { depth: 500, val: 34.9 }, { depth: 980, val: 34.78 },
    ],
    salModel: [
      { depth: 0, val: 35.2 }, { depth: 120, val: 35.9 }, { depth: 250, val: 35.3 },
      { depth: 500, val: 34.88 }, { depth: 1000, val: 34.76 },
    ],
    salCorr: [
      { depth: 0, val: 35.35 }, { depth: 120, val: 36.05 }, { depth: 250, val: 35.48 },
      { depth: 500, val: 34.89 }, { depth: 1000, val: 34.77 },
    ],
  },
  {
    id: 'demo-argo-28',
    name: 'demo-argo-28',
    dateObs: '2023-09-27 19:08 UTC',
    dateModel: '2023-09-27 18:00 UTC',
    timeOffset: '1.1 hours',
    latObs: -2.1,
    lonObs: 84.5,
    latModel: -2.0,
    lonModel: 84.6,
    distanceKm: 701,
    status: 'Pass',
    depthRange: '6 – 1000 m',
    flaggedCount: 0,
    notes: 'No issues detected (in demo data)',
    obsFile: 'demo-argo-28.nc',
    modelFile: 'ocean_model_demo.nc',
    corrFile: 'ocean_model_demo_v2.nc',
    tempObs: [
      { depth: 6, val: 29.5 }, { depth: 100, val: 27.8 }, { depth: 250, val: 18.2 },
      { depth: 500, val: 11.0 }, { depth: 1000, val: 6.8 },
    ],
    tempModel: [
      { depth: 0, val: 29.1 }, { depth: 100, val: 27.0 }, { depth: 250, val: 17.1 },
      { depth: 500, val: 10.2 }, { depth: 1000, val: 6.6 },
    ],
    tempCorr: [
      { depth: 0, val: 29.4 }, { depth: 100, val: 27.6 }, { depth: 250, val: 18.0 },
      { depth: 500, val: 10.8 }, { depth: 1000, val: 6.7 },
    ],
    salObs: [
      { depth: 6, val: 34.5 }, { depth: 150, val: 35.3 }, { depth: 250, val: 35.0 },
      { depth: 500, val: 34.75 }, { depth: 1000, val: 34.72 },
    ],
    salModel: [
      { depth: 0, val: 34.3 }, { depth: 150, val: 35.1 }, { depth: 250, val: 34.85 },
      { depth: 500, val: 34.72 }, { depth: 1000, val: 34.70 },
    ],
    salCorr: [
      { depth: 0, val: 34.45 }, { depth: 150, val: 35.25 }, { depth: 250, val: 34.95 },
      { depth: 500, val: 34.74 }, { depth: 1000, val: 34.71 },
    ],
  },
];

interface OceanCompareViewProps {
  activeMode: ActiveAppMode;
  onChangeMode: (mode: ActiveAppMode) => void;
  initialProfileId?: string | null;
}

export const OceanCompareView: React.FC<OceanCompareViewProps> = ({
  activeMode,
  onChangeMode,
  initialProfileId,
}) => {
  const [selectedProfileId, setSelectedProfileId] = useState<string>(
    initialProfileId || 'demo-argo-03'
  );

  const profile =
    PROFILES.find((p) => p.id === selectedProfileId) || PROFILES[0];

  // Helper coordinate mapper for Depth vs Variable plots
  // W = 360, H = 230
  // Depth 0..1000 => Y: 25..215
  const mapDepthToY = (depth: number) => 25 + (depth / 1000.0) * 190;

  // Potential Temp: 0..30 °C => X: 35..345
  const mapTempToX = (temp: number) => 35 + (temp / 30.0) * 310;

  // Salinity: 34.0..36.0 PSS-78 => X: 35..345
  const mapSalToX = (sal: number) => 35 + ((sal - 34.0) / 2.0) * 310;

  // Residual: -1.0..+1.0 °C => Y: 125..25 (0 at Y = 75), Depth: 0..1000 => X: 50..680
  const mapResidToY = (resid: number) => 75 - (resid / 1.0) * 50;
  const mapResidDepthToX = (depth: number) => 50 + (depth / 1000.0) * 630;

  // Convert points to SVG polyline path string
  const pointsToPath = (pts: { depth: number; val: number }[], mapX: (v: number) => number) => {
    return pts.map((p, i) => `${i === 0 ? 'M' : 'L'} ${mapX(p.val).toFixed(1)} ${mapDepthToY(p.depth).toFixed(1)}`).join(' ');
  };

  // Generate residual points: (Model - Obs)
  const residualModelPts = profile.tempModel.map((m) => {
    const matchingObs = profile.tempObs.find((o) => Math.abs(o.depth - m.depth) < 30) || profile.tempObs[0];
    return { depth: m.depth, val: m.val - matchingObs.val };
  });

  const residualCorrPts = profile.tempCorr.map((c) => {
    const matchingObs = profile.tempObs.find((o) => Math.abs(o.depth - c.depth) < 30) || profile.tempObs[0];
    return { depth: c.depth, val: c.val - matchingObs.val };
  });

  return (
    <div className="absolute inset-0 z-30 bg-[#07111c] text-white flex flex-col font-sans select-none overflow-hidden">
      {/* 1. TOP HEADER (Matching Image 1: media_1788721623704.png) */}
      <header className="h-14 bg-[#091523]/95 border-b border-white/10 px-6 flex items-center justify-between shrink-0">
        {/* Brand */}
        <div className="flex items-center gap-8">
          <div className="flex items-center gap-2.5 cursor-pointer" onClick={() => onChangeMode('explore')}>
            <div className="w-8 h-8 rounded-xl bg-cyan-500/20 border border-cyan-500/40 flex items-center justify-center text-cyan-400">
              <Waves className="w-4 h-4" />
            </div>
            <span className="text-lg font-bold tracking-tight text-white">OceanLens</span>
          </div>

          {/* Navigation Tabs */}
          <nav className="flex items-center gap-2">
            {(['explore', 'compare', 'simulate', 'model-lab', 'data'] as ActiveAppMode[]).map((tab) => {
              const isActive = tab === activeMode;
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
                  className={`px-4 py-3.5 text-xs font-semibold transition relative ${
                    isActive
                      ? 'text-cyan-300 after:absolute after:bottom-0 after:left-0 after:right-0 after:h-0.5 after:bg-cyan-400'
                      : 'text-white/60 hover:text-white'
                  }`}
                >
                  {labels[tab]}
                </button>
              );
            })}
          </nav>
        </div>

        {/* Right Tools & Badges */}
        <div className="flex items-center gap-3">
          <div className="px-2.5 py-1 rounded-md bg-amber-500/10 border border-amber-500/40 text-amber-300 font-mono text-[10px] font-bold tracking-wide">
            DEMO DATA
          </div>
          <button title="Help & Documentation" className="p-1.5 text-white/50 hover:text-white rounded-lg transition">
            <HelpCircle className="w-4 h-4" />
          </button>
          <button title="Settings" className="p-1.5 text-white/50 hover:text-white rounded-lg transition">
            <Settings className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* 2. SUBHEADER: Title & Export Button */}
      <div className="px-6 py-3 border-b border-white/5 flex items-center justify-between bg-[#08121f] shrink-0">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-white">
            Check the model against the ocean
          </h1>
          <p className="text-xs text-cyan-300/80 mt-0.5">
            Profile comparison / <span className="font-mono">{profile.id}</span>
          </p>
        </div>

        <button
          onClick={() => alert(`Exporting comparison data package for ${profile.id}...`)}
          className="px-4 py-2 rounded-xl bg-cyan-400 hover:bg-cyan-300 text-slate-950 font-bold text-xs flex items-center gap-2 shadow-lg shadow-cyan-500/20 transition cursor-pointer"
        >
          <Download className="w-3.5 h-3.5" />
          <span>Export comparison</span>
        </button>
      </div>

      {/* 3. MAIN WORKSPACE (Left Profiles + Center Charts + Right Details) */}
      <div className="flex-1 flex overflow-hidden p-6 gap-6">
        {/* LEFT COLUMN: Profiles & Regional Minimap */}
        <div className="w-64 flex flex-col gap-3 shrink-0">
          <div>
            <h2 className="text-sm font-bold text-white tracking-wide">Profiles</h2>
            <p className="text-[11px] text-white/50">Select a profile to compare</p>
          </div>

          {/* Stylized Vector Minimap (Matches Image 1) */}
          <div className="relative w-full h-44 rounded-xl bg-[#0b1b2d] border border-white/10 overflow-hidden shadow-inner">
            <svg viewBox="0 0 240 180" className="w-full h-full">
              {/* Ocean background */}
              <rect width="240" height="180" fill="#0b1b2d" />

              {/* Bathymetric shelf glow */}
              <path
                d="M 60 0 L 75 45 L 85 85 L 125 125 L 140 120 L 155 100 L 180 60 L 190 0 Z"
                fill="#0d253d"
                opacity="0.6"
              />

              {/* India Landmass polygon */}
              <path
                d="M 40 0 L 60 40 L 75 75 L 85 105 L 98 120 L 110 115 L 125 90 L 150 50 L 175 0 Z"
                fill="#16374f"
                stroke="#295575"
                strokeWidth="1.2"
              />

              {/* Sri Lanka Landmass */}
              <ellipse cx="126" cy="128" rx="8" ry="12" fill="#16374f" stroke="#295575" strokeWidth="1" />

              {/* Map Labels */}
              <text x="90" y="45" fill="#ffffff" opacity="0.4" fontSize="9" fontWeight="bold" fontFamily="sans-serif">
                INDIA
              </text>
              <text x="12" y="70" fill="#ffffff" opacity="0.3" fontSize="7" fontStyle="italic">
                Arabian
              </text>
              <text x="14" y="80" fill="#ffffff" opacity="0.3" fontSize="7" fontStyle="italic">
                Sea
              </text>
              <text x="175" y="45" fill="#ffffff" opacity="0.3" fontSize="7" fontStyle="italic">
                Bay of
              </text>
              <text x="175" y="55" fill="#ffffff" opacity="0.3" fontSize="7" fontStyle="italic">
                Bengal
              </text>
              <text x="126" y="146" fill="#ffffff" opacity="0.4" fontSize="7" fontWeight="bold">
                SRI LANKA
              </text>
              <text x="16" y="150" fill="#ffffff" opacity="0.25" fontSize="8" fontStyle="italic">
                Indian Ocean
              </text>

              {/* North Arrow */}
              <g transform="translate(222, 125)">
                <polygon points="0,-8 3,0 0,-2 -3,0" fill="#ffffff" opacity="0.7" />
                <text x="-2.5" y="8" fill="#ffffff" opacity="0.7" fontSize="7" fontWeight="bold">N</text>
              </g>

              {/* Scale Bar */}
              <g transform="translate(10, 168)">
                <line x1="0" y1="0" x2="60" y2="0" stroke="#ffffff" opacity="0.5" strokeWidth="1" />
                <line x1="0" y1="-2" x2="0" y2="2" stroke="#ffffff" opacity="0.5" strokeWidth="1" />
                <line x1="30" y1="-2" x2="30" y2="2" stroke="#ffffff" opacity="0.5" strokeWidth="1" />
                <line x1="60" y1="-2" x2="60" y2="2" stroke="#ffffff" opacity="0.5" strokeWidth="1" />
                <text x="0" y="-4" fill="#ffffff" opacity="0.5" fontSize="6">0</text>
                <text x="23" y="-4" fill="#ffffff" opacity="0.5" fontSize="6">250</text>
                <text x="50" y="-4" fill="#ffffff" opacity="0.5" fontSize="6">500 km</text>
              </g>

              {/* Float Points */}
              {PROFILES.map((p) => {
                const x = ((p.lonObs - 65.0) / 25.0) * 240;
                const y = 180 - ((p.latObs + 5.0) / 25.0) * 180;
                const isSel = p.id === selectedProfileId;

                return (
                  <g key={p.id} onClick={() => setSelectedProfileId(p.id)} className="cursor-pointer">
                    {isSel && (
                      <circle cx={x} cy={y} r="8" fill="none" stroke="#f59e0b" strokeWidth="1.5" opacity="0.85" className="animate-pulse" />
                    )}
                    <circle cx={x} cy={y} r="3.5" fill="#f59e0b" stroke="#000" strokeWidth="1" />
                  </g>
                );
              })}
            </svg>
          </div>

          {/* Profile Selector Cards */}
          <div className="flex-1 overflow-y-auto space-y-1.5 custom-scrollbar pr-0.5">
            {PROFILES.map((p) => {
              const isSelected = p.id === selectedProfileId;
              return (
                <div
                  key={p.id}
                  onClick={() => setSelectedProfileId(p.id)}
                  className={`p-2.5 rounded-xl border transition cursor-pointer flex items-center justify-between ${
                    isSelected
                      ? 'bg-cyan-950/40 border-cyan-500/60 shadow-md shadow-cyan-950/50'
                      : 'bg-white/5 border-white/5 hover:bg-white/10 hover:border-white/15'
                  }`}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="w-2 h-2 rounded-full bg-amber-400 shrink-0" />
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-white font-mono truncate">{p.name}</div>
                      <div className="text-[10px] text-white/50 font-mono">{p.dateObs.split(' ')[0]} {p.dateObs.split(' ')[1]}</div>
                    </div>
                  </div>

                  <div className="flex items-center gap-1 shrink-0 text-[11px] text-white/60 font-mono">
                    <span>{p.distanceKm} km</span>
                    <ChevronRight className={`w-3.5 h-3.5 ${isSelected ? 'text-cyan-400' : 'text-white/30'}`} />
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* CENTER MAIN CHARTS: Dual Profiles + Bottom Residual */}
        <div className="flex-1 flex flex-col gap-4 overflow-y-auto custom-scrollbar pr-1">
          {/* Top Two Vertical Depth Profiles */}
          <div className="grid grid-cols-2 gap-4">
            {/* Chart 1: Potential Temperature */}
            <div className="p-4 rounded-2xl bg-[#091523]/90 border border-white/10 flex flex-col shadow-xl">
              <h3 className="text-xs font-bold text-white tracking-wide mb-2 flex items-center justify-between">
                <span>Potential temperature · °C</span>
              </h3>

              <div className="w-full h-56 relative">
                <svg viewBox="0 0 360 230" className="w-full h-full">
                  {/* Grid Lines */}
                  {[0, 250, 500, 750, 1000].map((d) => (
                    <g key={d}>
                      <line x1="35" y1={mapDepthToY(d)} x2="345" y2={mapDepthToY(d)} stroke="#ffffff" strokeOpacity="0.08" strokeWidth="1" />
                      <text x="30" y={mapDepthToY(d) + 3} fill="#ffffff" fillOpacity="0.5" fontSize="8" textAnchor="end" fontFamily="monospace">
                        {d}
                      </text>
                    </g>
                  ))}

                  {[0, 5, 10, 15, 20, 25, 30].map((t) => (
                    <g key={t}>
                      <line x1={mapTempToX(t)} y1="25" x2={mapTempToX(t)} y2="215" stroke="#ffffff" strokeOpacity="0.08" strokeWidth="1" />
                      <text x={mapTempToX(t)} y={226} fill="#ffffff" fillOpacity="0.5" fontSize="8" textAnchor="middle" fontFamily="monospace">
                        {t}
                      </text>
                    </g>
                  ))}

                  {/* 250m Reference Horizon & Badge */}
                  <line x1="35" y1={mapDepthToY(250)} x2="345" y2={mapDepthToY(250)} stroke="#ffffff" strokeOpacity="0.35" strokeDasharray="4 3" strokeWidth="1.2" />
                  <rect x="36" y={mapDepthToY(250) - 7} width="34" height="14" rx="4" fill="#1e293b" stroke="#ffffff" strokeOpacity="0.3" />
                  <text x="53" y={mapDepthToY(250) + 3} fill="#ffffff" fontSize="8" fontWeight="bold" textAnchor="middle" fontFamily="monospace">
                    250 m
                  </text>

                  {/* Y-axis Label */}
                  <text x="-120" y="14" transform="rotate(-90)" fill="#ffffff" fillOpacity="0.4" fontSize="8" textAnchor="middle">
                    Depth · m
                  </text>

                  {/* Model Curve (Cyan Solid) */}
                  <path d={pointsToPath(profile.tempModel, mapTempToX)} fill="none" stroke="#00e5ff" strokeWidth="2.2" strokeLinecap="round" />

                  {/* Experimental Correction (Purple Dashed) */}
                  <path d={pointsToPath(profile.tempCorr, mapTempToX)} fill="none" stroke="#818cf8" strokeWidth="1.8" strokeDasharray="4 3" strokeLinecap="round" />

                  {/* Observation Points (Orange Dots) */}
                  {profile.tempObs.map((pt, i) => (
                    <circle key={i} cx={mapTempToX(pt.val)} cy={mapDepthToY(pt.depth)} r="3" fill="#f59e0b" stroke="#0f172a" strokeWidth="1" />
                  ))}
                </svg>
              </div>

              {/* Legend */}
              <div className="flex items-center justify-center gap-5 pt-2 border-t border-white/5 text-[10px] text-white/70">
                <div className="flex items-center gap-1.5">
                  <span className="w-3 h-0.5 bg-[#00e5ff]" />
                  <span>Original model</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-[#f59e0b]" />
                  <span>Observation</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="w-3 h-0.5 border-b border-dashed border-[#818cf8]" />
                  <span>Experimental correction</span>
                </div>
              </div>
            </div>

            {/* Chart 2: Practical Salinity */}
            <div className="p-4 rounded-2xl bg-[#091523]/90 border border-white/10 flex flex-col shadow-xl">
              <h3 className="text-xs font-bold text-white tracking-wide mb-2 flex items-center justify-between">
                <span>Practical salinity · PSS-78</span>
              </h3>

              <div className="w-full h-56 relative">
                <svg viewBox="0 0 360 230" className="w-full h-full">
                  {/* Grid Lines */}
                  {[0, 250, 500, 750, 1000].map((d) => (
                    <g key={d}>
                      <line x1="35" y1={mapDepthToY(d)} x2="345" y2={mapDepthToY(d)} stroke="#ffffff" strokeOpacity="0.08" strokeWidth="1" />
                      <text x="30" y={mapDepthToY(d) + 3} fill="#ffffff" fillOpacity="0.5" fontSize="8" textAnchor="end" fontFamily="monospace">
                        {d}
                      </text>
                    </g>
                  ))}

                  {[34.0, 34.5, 35.0, 35.5, 36.0].map((s) => (
                    <g key={s}>
                      <line x1={mapSalToX(s)} y1="25" x2={mapSalToX(s)} y2="215" stroke="#ffffff" strokeOpacity="0.08" strokeWidth="1" />
                      <text x={mapSalToX(s)} y={226} fill="#ffffff" fillOpacity="0.5" fontSize="8" textAnchor="middle" fontFamily="monospace">
                        {s.toFixed(1)}
                      </text>
                    </g>
                  ))}

                  {/* 250m Reference Horizon & Badge */}
                  <line x1="35" y1={mapDepthToY(250)} x2="345" y2={mapDepthToY(250)} stroke="#ffffff" strokeOpacity="0.35" strokeDasharray="4 3" strokeWidth="1.2" />
                  <rect x="36" y={mapDepthToY(250) - 7} width="34" height="14" rx="4" fill="#1e293b" stroke="#ffffff" strokeOpacity="0.3" />
                  <text x="53" y={mapDepthToY(250) + 3} fill="#ffffff" fontSize="8" fontWeight="bold" textAnchor="middle" fontFamily="monospace">
                    250 m
                  </text>

                  {/* Y-axis Label */}
                  <text x="-120" y="14" transform="rotate(-90)" fill="#ffffff" fillOpacity="0.4" fontSize="8" textAnchor="middle">
                    Depth · m
                  </text>

                  {/* Model Curve (Cyan Solid) */}
                  <path d={pointsToPath(profile.salModel, mapSalToX)} fill="none" stroke="#00e5ff" strokeWidth="2.2" strokeLinecap="round" />

                  {/* Experimental Correction (Purple Dashed) */}
                  <path d={pointsToPath(profile.salCorr, mapSalToX)} fill="none" stroke="#818cf8" strokeWidth="1.8" strokeDasharray="4 3" strokeLinecap="round" />

                  {/* Observation Points (Orange Dots) */}
                  {profile.salObs.map((pt, i) => (
                    <circle key={i} cx={mapSalToX(pt.val)} cy={mapDepthToY(pt.depth)} r="3" fill="#f59e0b" stroke="#0f172a" strokeWidth="1" />
                  ))}
                </svg>
              </div>

              {/* Legend */}
              <div className="flex items-center justify-center gap-5 pt-2 border-t border-white/5 text-[10px] text-white/70">
                <div className="flex items-center gap-1.5">
                  <span className="w-3 h-0.5 bg-[#00e5ff]" />
                  <span>Original model</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-[#f59e0b]" />
                  <span>Observation</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="w-3 h-0.5 border-b border-dashed border-[#818cf8]" />
                  <span>Experimental correction</span>
                </div>
              </div>
            </div>
          </div>

          {/* Bottom Chart: Residuals ("Where do they disagree?") */}
          <div className="p-4 rounded-2xl bg-[#091523]/90 border border-white/10 flex flex-col shadow-xl">
            <div>
              <h3 className="text-xs font-bold text-white tracking-wide">Where do they disagree?</h3>
              <p className="text-[10px] text-white/50">Model – Observation (Original model shown)</p>
            </div>

            <div className="w-full h-36 relative mt-2">
              <svg viewBox="0 0 720 150" className="w-full h-full">
                {/* Residual Zero Axis */}
                <line x1="50" y1={mapResidToY(0)} x2="680" y2={mapResidToY(0)} stroke="#ffffff" strokeOpacity="0.35" strokeDasharray="4 3" strokeWidth="1.2" />

                {/* Y-axis Ticks */}
                {[-1.0, -0.5, 0.0, 0.5, 1.0].map((v) => (
                  <g key={v}>
                    <line x1="50" y1={mapResidToY(v)} x2="680" y2={mapResidToY(v)} stroke="#ffffff" strokeOpacity="0.06" strokeWidth="1" />
                    <text x="44" y={mapResidToY(v) + 3} fill="#ffffff" fillOpacity="0.5" fontSize="8" textAnchor="end" fontFamily="monospace">
                      {v > 0 ? `+${v.toFixed(1)}` : v.toFixed(1)}
                    </text>
                  </g>
                ))}

                {/* X-axis Depth Ticks */}
                {[0, 250, 500, 750, 1000].map((d) => (
                  <g key={d}>
                    <line x1={mapResidDepthToX(d)} y1="20" x2={mapResidDepthToX(d)} y2="128" stroke="#ffffff" strokeOpacity="0.06" strokeWidth="1" />
                    <text x={mapResidDepthToX(d)} y="138" fill="#ffffff" fillOpacity="0.5" fontSize="8" textAnchor="middle" fontFamily="monospace">
                      {d}
                    </text>
                  </g>
                ))}

                {/* Axis Labels */}
                <text x="-75" y="14" transform="rotate(-90)" fill="#ffffff" fillOpacity="0.4" fontSize="8" textAnchor="middle">
                  Residual (model – obs) · °C
                </text>
                <text x="665" y="138" fill="#ffffff" fillOpacity="0.4" fontSize="8" textAnchor="end">
                  Depth · m
                </text>

                {/* Original Model Residual Curve (Cyan Solid) */}
                <path
                  d={residualModelPts.map((p, i) => `${i === 0 ? 'M' : 'L'} ${mapResidDepthToX(p.depth).toFixed(1)} ${mapResidToY(p.val).toFixed(1)}`).join(' ')}
                  fill="none"
                  stroke="#00e5ff"
                  strokeWidth="2"
                  strokeLinecap="round"
                />

                {/* Experimental Correction Residual Curve (Purple Dashed) */}
                <path
                  d={residualCorrPts.map((p, i) => `${i === 0 ? 'M' : 'L'} ${mapResidDepthToX(p.depth).toFixed(1)} ${mapResidToY(p.val).toFixed(1)}`).join(' ')}
                  fill="none"
                  stroke="#818cf8"
                  strokeWidth="1.8"
                  strokeDasharray="4 3"
                  strokeLinecap="round"
                />
              </svg>
            </div>

            {/* Bottom Right Legend for Residuals */}
            <div className="flex items-center justify-end gap-5 text-[10px] text-white/70 pt-1">
              <div className="flex items-center gap-1.5">
                <span className="w-3 h-0.5 bg-[#00e5ff]" />
                <span>Original model</span>
              </div>
              <div className="flex items-center gap-1.5">
                <span className="w-3 h-0.5 border-b border-dashed border-[#818cf8]" />
                <span>Experimental correction</span>
              </div>
            </div>
          </div>
        </div>

        {/* RIGHT COLUMN: Match details, Quality control, Source records */}
        <div className="w-72 flex flex-col gap-3.5 shrink-0 overflow-y-auto custom-scrollbar pr-0.5">
          {/* Match Details */}
          <div className="p-4 rounded-2xl bg-[#091523]/90 border border-white/10 space-y-3">
            <h3 className="text-xs font-bold text-white tracking-wide">Match details</h3>

            <div className="space-y-1.5 text-xs">
              <div className="flex justify-between py-0.5 border-b border-white/5">
                <span className="text-white/50">Profile ID</span>
                <span className="font-mono text-white/90">{profile.id}</span>
              </div>
              <div className="flex justify-between py-0.5 border-b border-white/5">
                <span className="text-white/50">Date (obs)</span>
                <span className="font-mono text-white/90">{profile.dateObs}</span>
              </div>
              <div className="flex justify-between py-0.5 border-b border-white/5">
                <span className="text-white/50">Date (model)</span>
                <span className="font-mono text-white/90">{profile.dateModel}</span>
              </div>
              <div className="flex justify-between py-0.5 border-b border-white/5">
                <span className="text-white/50">Time offset</span>
                <span className="font-mono text-white/90">{profile.timeOffset}</span>
              </div>
              <div className="flex justify-between py-0.5 border-b border-white/5">
                <span className="text-white/50">Location (obs)</span>
                <span className="font-mono text-white/90">{profile.latObs}° N, {profile.lonObs}° E</span>
              </div>
              <div className="flex justify-between py-0.5 border-b border-white/5">
                <span className="text-white/50">Location (model)</span>
                <span className="font-mono text-white/90">{profile.latModel}° N, {profile.lonModel}° E</span>
              </div>
              <div className="flex justify-between py-0.5">
                <span className="text-white/50">Distance</span>
                <span className="font-mono text-white/90">{profile.distanceKm} km</span>
              </div>
            </div>

            {/* Amber Alert Card (Matches Image 1) */}
            <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-200/90 text-[11px] leading-relaxed space-y-1">
              <div className="flex items-center gap-1.5 font-bold text-amber-400">
                <Info className="w-3.5 h-3.5 shrink-0" />
                <span>Agreement check · independence unverified</span>
              </div>
              <p className="text-[10px] text-amber-200/80 pl-5">
                This comparison uses illustrative data. Model and observation may not be independent.
              </p>
            </div>
          </div>

          {/* Quality Control */}
          <div className="p-4 rounded-2xl bg-[#091523]/90 border border-white/10 space-y-2 text-xs">
            <h3 className="text-xs font-bold text-white tracking-wide">Quality control</h3>

            <div className="space-y-1.5">
              <div className="flex justify-between py-0.5 border-b border-white/5">
                <span className="text-white/50">Status</span>
                <span className="font-semibold text-emerald-400 font-mono">{profile.status}</span>
              </div>
              <div className="flex justify-between py-0.5 border-b border-white/5">
                <span className="text-white/50">Available depth range</span>
                <span className="font-mono text-white/90">{profile.depthRange}</span>
              </div>
              <div className="flex justify-between py-0.5 border-b border-white/5">
                <span className="text-white/50">Flagged points</span>
                <span className="font-mono text-white/90">{profile.flaggedCount}</span>
              </div>
              <div className="py-0.5">
                <span className="text-white/50 block text-[10px]">Notes</span>
                <span className="text-[11px] text-white/80">{profile.notes}</span>
              </div>
            </div>
          </div>

          {/* Source Records */}
          <div className="p-4 rounded-2xl bg-[#091523]/90 border border-white/10 space-y-2 text-xs">
            <h3 className="text-xs font-bold text-white tracking-wide">Source records</h3>

            <div className="space-y-2 text-[11px]">
              <div>
                <span className="text-white/50 block text-[10px]">Observation (Argo-like)</span>
                <span className="font-mono text-cyan-300 truncate block">{profile.obsFile}</span>
              </div>
              <div>
                <span className="text-white/50 block text-[10px]">Model (global reanalysis)</span>
                <span className="font-mono text-cyan-300 truncate block">{profile.modelFile}</span>
              </div>
              <div>
                <span className="text-white/50 block text-[10px]">Experimental correction</span>
                <span className="font-mono text-purple-300 truncate block">{profile.corrFile}</span>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* 4. FOOTER (Matching Image 1) */}
      <footer className="h-7 bg-[#050d17] border-t border-white/5 px-6 flex items-center justify-between text-[10px] text-white/40 shrink-0">
        <div>Illustrative profiles · Metrics are not measured results.</div>
        <div>OceanLens | Ocean insight for a changing planet (Demo data)</div>
      </footer>
    </div>
  );
};
