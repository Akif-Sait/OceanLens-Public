import React, { useState } from 'react';
import { X, Bookmark, MapPin, Trash2, Plus, ArrowRight } from 'lucide-react';
import { Coordinates, Placemark } from '../types';

interface PlacemarksDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  currentCoords: Coordinates | null;
  cameraHeight: number;
  placemarks: Placemark[];
  onAddPlacemark: (placemark: Placemark) => void;
  onDeletePlacemark: (id: string) => void;
  onFlyTo: (lat: number, lon: number, height?: number) => void;
}

export const PlacemarksDrawer: React.FC<PlacemarksDrawerProps> = ({
  isOpen,
  onClose,
  currentCoords,
  cameraHeight,
  placemarks,
  onAddPlacemark,
  onDeletePlacemark,
  onFlyTo,
}) => {
  const [name, setName] = useState('');
  const [desc, setDesc] = useState('');

  if (!isOpen) return null;

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !currentCoords) return;

    const newMark: Placemark = {
      id: `mark-${Date.now()}`,
      name: name.trim(),
      description: desc.trim() || 'Custom saved viewpoint',
      latitude: currentCoords.latitude,
      longitude: currentCoords.longitude,
      createdAt: Date.now(),
      category: 'custom',
    };

    onAddPlacemark(newMark);
    setName('');
    setDesc('');
  };

  return (
    <div className="absolute top-16 left-16 z-30 w-80 sm:w-96 max-h-[85vh] bg-slate-900/95 backdrop-blur-xl rounded-2xl border border-white/10 shadow-2xl flex flex-col overflow-hidden animate-in fade-in slide-in-from-left duration-200">
      {/* Header */}
      <div className="flex items-center justify-between px-5 py-4 border-b border-white/10">
        <div className="flex items-center gap-2">
          <Bookmark className="w-5 h-5 text-blue-400" />
          <h2 className="text-base font-semibold text-white tracking-wide">Saved Placemarks</h2>
        </div>
        <button
          onClick={onClose}
          className="p-1 rounded-full text-white/50 hover:text-white hover:bg-white/10 transition"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto px-5 py-4 space-y-5 custom-scrollbar">
        {/* Form to drop placemark at cursor position */}
        <form onSubmit={handleSave} className="p-3.5 bg-white/5 border border-white/10 rounded-xl space-y-3">
          <div className="text-xs font-semibold text-white/70 flex items-center justify-between">
            <span>Bookmark Current View</span>
            {currentCoords && (
              <span className="text-[10px] text-blue-400 font-mono">
                {currentCoords.latitude.toFixed(2)}°, {currentCoords.longitude.toFixed(2)}°
              </span>
            )}
          </div>

          <input
            type="text"
            placeholder="Placemark name (e.g. Nicobar Basin)"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="w-full bg-slate-950 border border-white/20 rounded-lg px-3 py-1.5 text-xs text-white outline-none focus:border-blue-500"
          />

          <input
            type="text"
            placeholder="Description or scientific note (optional)"
            value={desc}
            onChange={(e) => setDesc(e.target.value)}
            className="w-full bg-slate-950 border border-white/20 rounded-lg px-3 py-1.5 text-xs text-white outline-none focus:border-blue-500"
          />

          <button
            type="submit"
            disabled={!name.trim() || !currentCoords}
            className="w-full py-2 bg-blue-600 hover:bg-blue-500 disabled:opacity-40 disabled:pointer-events-none text-white rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition"
          >
            <Plus className="w-3.5 h-3.5" /> Save Placemark
          </button>
        </form>

        {/* Placemarks List */}
        <div className="space-y-2">
          <div className="text-xs font-semibold uppercase tracking-wider text-white/40">
            Your Bookmarks ({placemarks.length})
          </div>

          {placemarks.length === 0 ? (
            <div className="text-xs text-white/40 italic text-center py-4">
              No placemarks saved yet. Move the globe and save your favourite spots.
            </div>
          ) : (
            placemarks.map((p) => (
              <div
                key={p.id}
                className="p-3 bg-white/5 hover:bg-white/10 border border-white/5 rounded-xl flex items-center justify-between transition group"
              >
                <div
                  onClick={() => onFlyTo(p.latitude, p.longitude, 250000)}
                  className="flex items-start gap-2.5 flex-1 min-w-0 cursor-pointer"
                >
                  <MapPin className="w-4 h-4 text-blue-400 mt-0.5 flex-shrink-0 group-hover:scale-110 transition" />
                  <div className="truncate">
                    <div className="text-xs font-semibold text-white group-hover:text-blue-300 transition truncate">
                      {p.name}
                    </div>
                    <div className="text-[10px] text-white/50 truncate">{p.description}</div>
                    <div className="text-[9px] text-white/40 font-mono mt-0.5">
                      {p.latitude.toFixed(3)}°, {p.longitude.toFixed(3)}°
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-1 ml-2">
                  <button
                    onClick={() => onFlyTo(p.latitude, p.longitude, 250000)}
                    title="Fly to location"
                    className="p-1.5 text-white/50 hover:text-white rounded-lg hover:bg-white/10 transition"
                  >
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                  <button
                    onClick={() => onDeletePlacemark(p.id)}
                    title="Delete placemark"
                    className="p-1.5 text-rose-400/60 hover:text-rose-400 rounded-lg hover:bg-rose-500/10 transition"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
