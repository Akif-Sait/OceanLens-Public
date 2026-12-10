import React from 'react';
import {
  Compass,
  Plus,
  Minus,
  LocateFixed,
  Home,
  RotateCw,
  Box,
} from 'lucide-react';

interface ControlsOverlayProps {
  heading: number; // degrees
  pitch: number;   // degrees
  onResetNorth: () => void;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onTiltToggle: () => void;
  onHome: () => void;
  onLocateUser: () => void;
  is3D: boolean;
  onToggle2D3D: () => void;
}

export const ControlsOverlay: React.FC<ControlsOverlayProps> = ({
  heading,
  pitch,
  onResetNorth,
  onZoomIn,
  onZoomOut,
  onTiltToggle,
  onHome,
  onLocateUser,
  is3D,
  onToggle2D3D,
}) => {
  return (
    <aside aria-label="Globe Navigation Controls" className="absolute bottom-10 right-4 z-30 flex flex-col items-center gap-3 select-none">
      {/* 1. Google Earth 3D Compass Rose */}
      <div className="relative group">
        <button
          onClick={onResetNorth}
          title="Click to Reset North (N)"
          className="relative w-12 h-12 rounded-full bg-slate-900/90 backdrop-blur-md border border-white/15 shadow-2xl flex items-center justify-center hover:border-blue-500/50 transition-all hover:scale-105 active:scale-95"
        >
          {/* Compass Outer Tick Marks */}
          <div
            className="w-9 h-9 rounded-full flex items-center justify-center transition-transform duration-100 ease-out"
            style={{ transform: `rotate(${-heading}deg)` }}
          >
            {/* North Arrow Pointer (Red) */}
            <div className="absolute top-0 flex flex-col items-center">
              <span className="text-[9px] font-black text-rose-500 font-mono leading-none select-none">
                N
              </span>
              <div className="w-0 h-0 border-l-[3.5px] border-l-transparent border-r-[3.5px] border-r-transparent border-b-[6px] border-b-rose-500 mt-0.5" />
            </div>

            {/* South Arrow Pointer (White/Grey) */}
            <div className="absolute bottom-0 flex flex-col items-center">
              <div className="w-0 h-0 border-l-[3px] border-l-transparent border-r-[3px] border-r-transparent border-t-[5px] border-t-white/40 mb-0.5" />
            </div>

            {/* East & West Dots */}
            <div className="absolute right-0 w-1 h-1 rounded-full bg-white/40" />
            <div className="absolute left-0 w-1 h-1 rounded-full bg-white/40" />

            {/* Center Pivot */}
            <div className="w-2 h-2 rounded-full bg-white shadow-sm" />
          </div>
        </button>

        {/* Hover Tooltip */}
        <span className="absolute right-14 top-1/2 -translate-y-1/2 px-2 py-1 bg-slate-900/95 text-white text-[11px] font-medium rounded-md shadow-xl border border-white/10 opacity-0 pointer-events-none group-hover:opacity-100 transition whitespace-nowrap">
          Reset North ({Math.round((heading + 360) % 360)}°)
        </span>
      </div>

      {/* 2. Primary Navigation Controls Stack */}
      <div className="flex flex-col items-center p-1 bg-slate-900/90 backdrop-blur-md rounded-2xl border border-white/15 shadow-2xl divide-y divide-white/10">
        {/* Zoom In */}
        <button
          onClick={onZoomIn}
          title="Zoom In (+)"
          className="p-2.5 text-white/70 hover:text-white hover:bg-white/10 rounded-xl transition"
        >
          <Plus className="w-4 h-4" />
        </button>

        {/* Zoom Out */}
        <button
          onClick={onZoomOut}
          title="Zoom Out (-)"
          className="p-2.5 text-white/70 hover:text-white hover:bg-white/10 rounded-xl transition"
        >
          <Minus className="w-4 h-4" />
        </button>

        {/* 3D / 2D Toggle */}
        <button
          onClick={onToggle2D3D}
          title={is3D ? 'Switch to 2D Top-Down View' : 'Switch to 3D Orbit View'}
          className="p-2.5 text-white/70 hover:text-cyan-400 hover:bg-white/10 rounded-xl transition text-[11px] font-bold font-mono"
        >
          {is3D ? '3D' : '2D'}
        </button>

        {/* Tilt Horizon Toggle */}
        <button
          onClick={onTiltToggle}
          title="Tilt Camera Horizon"
          className="p-2.5 text-white/70 hover:text-white hover:bg-white/10 rounded-xl transition"
        >
          <RotateCw className="w-4 h-4" />
        </button>

        {/* Home / Global Reset */}
        <button
          onClick={onHome}
          title="Reset to Indian Ocean Overview"
          className="p-2.5 text-white/70 hover:text-white hover:bg-white/10 rounded-xl transition"
        >
          <Home className="w-4 h-4" />
        </button>

        {/* My Location (Geolocation) */}
        <button
          onClick={onLocateUser}
          title="Fly to My Current Location (GPS)"
          className="p-2.5 text-white/70 hover:text-blue-400 hover:bg-white/10 rounded-xl transition"
        >
          <LocateFixed className="w-4 h-4" />
        </button>
      </div>
    </aside>
  );
};
