import React, { useState } from 'react';
import { X, Compass, ChevronRight, MapPin, Sparkles } from 'lucide-react';
import { VOYAGER_TOURS } from '../services/voyagerTours';
import { VoyagerTour } from '../types';

interface VoyagerDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  onFlyTo: (lat: number, lon: number, height?: number, heading?: number, pitch?: number) => void;
}

export const VoyagerDrawer: React.FC<VoyagerDrawerProps> = ({
  isOpen,
  onClose,
  onFlyTo,
}) => {
  const [selectedTour, setSelectedTour] = useState<VoyagerTour | null>(null);

  if (!isOpen) return null;

  const handleStartTour = (tour: VoyagerTour) => {
    setSelectedTour(tour);
    onFlyTo(
      tour.camera.latitude,
      tour.camera.longitude,
      tour.camera.height,
      tour.camera.heading,
      tour.camera.pitch
    );
  };

  return (
    <div className="absolute top-16 left-16 z-30 w-84 sm:w-96 max-h-[85vh] bg-slate-900/95 backdrop-blur-xl rounded-2xl border border-white/10 shadow-2xl flex flex-col overflow-hidden animate-in fade-in slide-in-from-left duration-200">
      {/* Header */}
      <div className="flex items-center justify-between px-5 py-4 border-b border-white/10">
        <div className="flex items-center gap-2">
          <Compass className="w-5 h-5 text-blue-400" />
          <div>
            <h2 className="text-base font-semibold text-white tracking-wide">Voyager &amp; Guided Tours</h2>
            <p className="text-[10px] text-white/50">Scientific Expeditions &amp; Ocean Journeys</p>
          </div>
        </div>
        <button
          onClick={onClose}
          className="p-1 rounded-full text-white/50 hover:text-white hover:bg-white/10 transition"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4 custom-scrollbar">
        {selectedTour ? (
          /* Active Tour Detail Card */
          <div className="space-y-4 animate-in fade-in duration-200">
            <button
              onClick={() => setSelectedTour(null)}
              className="text-xs text-blue-400 hover:text-blue-300 flex items-center gap-1 font-medium transition"
            >
              ← Back to all tours
            </button>

            <div className="relative rounded-xl overflow-hidden border border-white/10 aspect-video shadow-lg">
              <img
                src={selectedTour.thumbnail}
                alt={selectedTour.title}
                className="w-full h-full object-cover"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-slate-950 via-slate-950/40 to-transparent" />
              <div className="absolute bottom-3 left-3 right-3">
                <span className="text-[10px] uppercase tracking-wider font-semibold text-blue-400 bg-blue-950/80 px-2 py-0.5 rounded">
                  {selectedTour.category}
                </span>
                <h3 className="text-base font-bold text-white mt-1 leading-tight">
                  {selectedTour.title}
                </h3>
              </div>
            </div>

            <p className="text-xs text-white/70 leading-relaxed">
              {selectedTour.description}
            </p>

            {/* Key Facts */}
            <div className="p-3.5 bg-white/5 rounded-xl border border-white/5 space-y-2">
              <div className="text-[11px] font-semibold text-white/50 uppercase tracking-wider">
                Expedition Metrics
              </div>
              <div className="space-y-1.5">
                {selectedTour.keyFacts.map((fact) => (
                  <div
                    key={fact.label}
                    className="flex items-center justify-between text-xs py-1 border-b border-white/5 last:border-0"
                  >
                    <span className="text-white/60">{fact.label}</span>
                    <span className="font-semibold text-white font-mono text-[11px] text-right ml-2">
                      {fact.value}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            <button
              onClick={() => handleStartTour(selectedTour)}
              className="w-full py-2.5 bg-blue-600 hover:bg-blue-500 text-white font-semibold text-xs rounded-xl shadow-lg shadow-blue-600/30 flex items-center justify-center gap-2 transition"
            >
              <Sparkles className="w-4 h-4" /> Re-Fly Cinematic Camera
            </button>
          </div>
        ) : (
          /* Tour Listing */
          <div className="space-y-3">
            {VOYAGER_TOURS.map((tour) => (
              <button
                key={tour.id}
                onClick={() => handleStartTour(tour)}
                className="w-full p-3 bg-white/5 hover:bg-white/10 rounded-xl border border-white/5 hover:border-blue-500/40 text-left transition-all group flex gap-3.5"
              >
                <img
                  src={tour.thumbnail}
                  alt={tour.title}
                  className="w-20 h-20 rounded-lg object-cover border border-white/10 flex-shrink-0 group-hover:scale-105 transition-transform"
                />
                <div className="flex-1 min-w-0">
                  <span className="text-[9px] uppercase tracking-wider font-semibold text-blue-400">
                    {tour.category}
                  </span>
                  <h3 className="text-xs font-bold text-white truncate mt-0.5 group-hover:text-blue-300 transition-colors">
                    {tour.title}
                  </h3>
                  <p className="text-[10px] text-white/50 line-clamp-2 mt-1 leading-snug">
                    {tour.description}
                  </p>
                  <div className="flex items-center gap-1 text-[10px] text-blue-400 font-medium mt-1.5">
                    <span>Fly to tour</span>
                    <ChevronRight className="w-3 h-3 group-hover:translate-x-1 transition-transform" />
                  </div>
                </div>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
