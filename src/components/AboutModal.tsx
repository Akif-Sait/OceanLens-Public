import React from 'react';
import { X, Globe2, ShieldCheck, Database, Layers, CheckCircle2 } from 'lucide-react';

interface AboutModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const AboutModal: React.FC<AboutModalProps> = ({ isOpen, onClose }) => {
  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-md animate-in fade-in duration-200">
      <div className="relative w-full max-w-xl bg-slate-900/95 border border-white/15 rounded-3xl shadow-2xl overflow-hidden p-6 sm:p-7 space-y-5 max-h-[90vh] overflow-y-auto custom-scrollbar">
        {/* Close Button */}
        <button
          onClick={onClose}
          className="absolute top-5 right-5 p-1.5 rounded-full text-white/50 hover:text-white hover:bg-white/10 transition"
        >
          <X className="w-5 h-5" />
        </button>

        {/* Header */}
        <div className="flex items-center gap-3.5">
          <div className="w-12 h-12 rounded-2xl bg-blue-600/20 border border-blue-500/40 flex items-center justify-center text-blue-400">
            <Globe2 className="w-6 h-6" />
          </div>
          <div>
            <h2 className="text-lg font-bold text-white tracking-wide">
              TerraNova 3D Virtual Globe
            </h2>
            <p className="text-xs text-blue-400 font-mono">
              Open Earth &amp; Ocean Observation Digital Twin
            </p>
          </div>
        </div>

        {/* Advisory Notice Banner */}
        <div className="p-3.5 bg-emerald-950/40 border border-emerald-500/40 rounded-2xl flex items-start gap-3">
          <ShieldCheck className="w-5 h-5 text-emerald-400 flex-shrink-0 mt-0.5" />
          <div className="text-xs leading-relaxed text-emerald-200/90">
            <strong className="font-semibold text-emerald-300">Source-attributed integrations:</strong> OceanLens uses published data services and displays their provenance. Provider licences and terms still apply; no certification or legal guarantee is implied.
          </div>
        </div>

        {/* Certified Data Sources Grid */}
        <div className="space-y-3">
          <div className="text-xs font-semibold uppercase tracking-wider text-white/50 flex items-center gap-2">
            <Database className="w-4 h-4 text-blue-400" /> Integrated Data Providers
          </div>

          <div className="space-y-2 text-xs">
            <div className="p-3 bg-white/5 border border-white/5 rounded-xl space-y-1">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-white">EOX Sentinel-2 Cloudless (10m)</span>
                <span className="text-[10px] bg-blue-500/20 text-blue-300 px-2 py-0.5 rounded font-mono">CC BY 4.0</span>
              </div>
              <p className="text-white/60 text-[11px] leading-relaxed">
                Cloudless optical multispectral mosaic from the European Space Agency (ESA) Copernicus Sentinel-2 constellation.
              </p>
            </div>

            <div className="p-3 bg-white/5 border border-white/5 rounded-xl space-y-1">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-white">NASA EOSDIS GIBS (Global Imagery Browse)</span>
                <span className="text-[10px] bg-blue-500/20 text-blue-300 px-2 py-0.5 rounded font-mono">Public Domain</span>
              </div>
              <p className="text-white/60 text-[11px] leading-relaxed">
                MODIS Terra and VIIRS daily true-color satellite passes with date scrubbing and NASA Black Marble night lights.
              </p>
            </div>

            <div className="p-3 bg-white/5 border border-white/5 rounded-xl space-y-1">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-white">GEBCO 2024 Global Bathymetric Grid</span>
                <span className="text-[10px] bg-blue-500/20 text-blue-300 px-2 py-0.5 rounded font-mono">IHO-IOC Accredited</span>
              </div>
              <p className="text-white/60 text-[11px] leading-relaxed">
                Real seafloor depth modeling and continental shelf contouring for scientific water column slices and sounding.
              </p>
            </div>

            <div className="p-3 bg-white/5 border border-white/5 rounded-xl space-y-1">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-white">ArcGIS 3D Global Elevation &amp; Esri World Imagery</span>
                <span className="text-[10px] bg-blue-500/20 text-blue-300 px-2 py-0.5 rounded font-mono">Open Dev API</span>
              </div>
              <p className="text-white/60 text-[11px] leading-relaxed">
                Real heightmaps for 3D mountain peaks (Himalayas, Alps, Andes) and sub-meter optical satellite clarity.
              </p>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="pt-3 border-t border-white/10 flex items-center justify-between text-[11px] text-white/50">
          <span>Engine: CesiumJS 3D WGS84 + React 19 + Vite</span>
          <button
            onClick={onClose}
            className="px-4 py-1.5 bg-blue-600 hover:bg-blue-500 text-white rounded-xl font-medium transition"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};
