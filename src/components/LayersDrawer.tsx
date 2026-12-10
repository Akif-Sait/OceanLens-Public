import React from 'react';
import { X, Calendar, Layers, Eye, Sun, Sparkles, Check } from 'lucide-react';
import { BasemapId, OverlayOptions } from '../types';
import { BASEMAP_OPTIONS } from '../services/imageryProviders';

interface LayersDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  selectedBasemap: BasemapId;
  onSelectBasemap: (id: BasemapId) => void;
  gibsDate: string;
  onDateChange: (date: string) => void;
  overlays: OverlayOptions;
  onToggleOverlay: (key: keyof OverlayOptions) => void;
}

export const LayersDrawer: React.FC<LayersDrawerProps> = ({
  isOpen,
  onClose,
  selectedBasemap,
  onSelectBasemap,
  gibsDate,
  onDateChange,
  overlays,
  onToggleOverlay,
}) => {
  if (!isOpen) return null;

  return (
    <div className="absolute top-16 left-16 z-30 w-80 sm:w-96 max-h-[85vh] bg-slate-900/95 backdrop-blur-xl rounded-2xl border border-white/10 shadow-2xl flex flex-col overflow-hidden animate-in fade-in slide-in-from-left duration-200">
      {/* Header */}
      <div className="flex items-center justify-between px-5 py-4 border-b border-white/10">
        <div className="flex items-center gap-2">
          <Layers className="w-5 h-5 text-blue-400" />
          <h2 className="text-base font-semibold text-white tracking-wide">Map Style & Layers</h2>
        </div>
        <button
          onClick={onClose}
          className="p-1 rounded-full text-white/50 hover:text-white hover:bg-white/10 transition"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto px-5 py-4 space-y-6 custom-scrollbar">
        {/* Basemap Selection */}
        <div>
          <div className="text-xs font-semibold uppercase tracking-wider text-white/40 mb-3">
            Satellite & Ocean Basemaps
          </div>
          <div className="grid grid-cols-1 gap-2.5">
            {BASEMAP_OPTIONS.map((opt) => {
              const isSelected = selectedBasemap === opt.id;
              return (
                <button
                  key={opt.id}
                  onClick={() => onSelectBasemap(opt.id)}
                  className={`flex items-center gap-3 p-2.5 rounded-xl border text-left transition-all ${
                    isSelected
                      ? 'bg-blue-600/20 border-blue-500 shadow-md shadow-blue-500/10'
                      : 'bg-white/5 border-white/5 hover:border-white/20 hover:bg-white/10'
                  }`}
                >
                  <img
                    src={opt.thumbnail}
                    alt={opt.name}
                    className="w-14 h-14 rounded-lg object-cover border border-white/10 flex-shrink-0"
                    onError={(e) => {
                      (e.target as HTMLImageElement).src =
                        'https://services.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/4/5/11';
                    }}
                  />
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between">
                      <span className="text-sm font-semibold text-white truncate">{opt.name}</span>
                      {isSelected && <Check className="w-4 h-4 text-blue-400 flex-shrink-0" />}
                    </div>
                    <p className="text-[11px] text-white/60 line-clamp-2 mt-0.5 leading-snug">
                      {opt.description}
                    </p>
                    <span className="inline-block mt-1 text-[9px] text-white/40 font-mono uppercase bg-black/30 px-1.5 py-0.5 rounded">
                      {opt.category}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* NASA GIBS Date Selector (when GIBS layer or time-dependent is selected) */}
        <div className="p-3.5 bg-blue-950/40 border border-blue-500/30 rounded-xl space-y-2">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Calendar className="w-4 h-4 text-blue-400" />
              <span className="text-xs font-semibold text-white">NASA GIBS Observation Date</span>
            </div>
            {selectedBasemap === 'nasa-gibs-truecolor' && (
              <span className="text-[10px] bg-blue-500/30 text-blue-300 font-semibold px-2 py-0.5 rounded-full">
                Active
              </span>
            )}
          </div>
          <p className="text-[11px] text-white/60 leading-relaxed">
            Select satellite pass date to inspect cloud patterns, cyclones, and seasonal ocean color changes.
          </p>
          <input
            type="date"
            value={gibsDate}
            min="2012-05-01"
            max="2024-05-01"
            onChange={(e) => onDateChange(e.target.value)}
            className="w-full bg-slate-900 border border-white/20 rounded-lg px-3 py-1.5 text-xs text-white outline-none focus:border-blue-500 font-mono"
          />
        </div>

        {/* Vector Overlays & Atmosphere Controls */}
        <div>
          <div className="text-xs font-semibold uppercase tracking-wider text-white/40 mb-3">
            Overlays & Visual Dynamics
          </div>
          <div className="space-y-2">
            {[
              {
                key: 'labels' as keyof OverlayOptions,
                label: 'Place Names & Ocean Labels',
                desc: 'Cities, major marine basins, trenches, and landmarks',
                icon: Eye,
              },
              {
                key: 'borders' as keyof OverlayOptions,
                label: 'Country Borders & Coastlines',
                desc: 'High-precision national and territorial boundary vectors',
                icon: Layers,
              },
              {
                key: 'atmosphere' as keyof OverlayOptions,
                label: 'Atmospheric Rayleigh Scattering',
                desc: 'Realistic planetary horizon glow and blue haze',
                icon: Sparkles,
              },
              {
                key: 'sunLighting' as keyof OverlayOptions,
                label: 'Sun Position & Shadow Dynamics',
                desc: 'Day/night terminator based on solar ephemeris',
                icon: Sun,
              },
            ].map((item) => {
              const active = overlays[item.key];
              const Icon = item.icon;
              return (
                <button
                  key={item.key}
                  onClick={() => onToggleOverlay(item.key)}
                  className="w-full flex items-center justify-between p-3 bg-white/5 hover:bg-white/10 rounded-xl border border-white/5 transition group"
                >
                  <div className="flex items-center gap-3">
                    <Icon
                      className={`w-4 h-4 transition ${
                        active ? 'text-blue-400' : 'text-white/40'
                      }`}
                    />
                    <div className="text-left">
                      <div className="text-xs font-medium text-white">{item.label}</div>
                      <div className="text-[10px] text-white/50">{item.desc}</div>
                    </div>
                  </div>
                  <div
                    className={`w-10 h-5 rounded-full transition-colors flex items-center px-0.5 ${
                      active ? 'bg-blue-600 justify-end' : 'bg-white/20 justify-start'
                    }`}
                  >
                    <div className="w-4 h-4 rounded-full bg-white shadow" />
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Attribution Footnote */}
        <div className="pt-2 border-t border-white/10 text-[10px] text-white/40 leading-relaxed">
          Map sources: NASA EOSDIS GIBS • EOX Sentinel-2 • GEBCO 2024 • Esri World Imagery • Natural Earth. Individual provider terms apply.
        </div>
      </div>
    </div>
  );
};
