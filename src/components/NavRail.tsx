import React from 'react';
import {
  Compass,
  Layers,
  Waves,
  Ruler,
  Globe2,
  Bookmark,
  Info,
} from 'lucide-react';
import { ActiveDrawer } from '../types';

interface NavRailProps {
  activeDrawer: ActiveDrawer;
  onToggleDrawer: (drawer: ActiveDrawer) => void;
  onOpenAbout: () => void;
}

export const NavRail: React.FC<NavRailProps> = ({
  activeDrawer,
  onToggleDrawer,
  onOpenAbout,
}) => {
  const navItems = [
    {
      id: 'voyager' as ActiveDrawer,
      icon: Compass,
      label: 'Voyager & Tours',
      badge: 'Tours',
    },
    {
      id: 'layers' as ActiveDrawer,
      icon: Layers,
      label: 'Layers & Imagery',
      badge: 'Basemap',
    },
    {
      id: 'ocean' as ActiveDrawer,
      icon: Waves,
      label: 'Ocean & Bathymetry (MoES / INCOIS)',
      badge: 'Science',
      highlight: true,
    },
    {
      id: 'measure' as ActiveDrawer,
      icon: Ruler,
      label: 'Measure Distance & Area',
      badge: 'Ruler',
    },
    {
      id: 'placemarks' as ActiveDrawer,
      icon: Bookmark,
      label: 'Projects & Placemarks',
    },
  ];

  return (
    <nav aria-label="Main Navigation" className="absolute top-18 left-3 z-30 flex flex-col items-center gap-3">
      {/* Brand Icon / Home Globe */}
      <div
        className="w-10 h-10 rounded-full bg-blue-600/90 hover:bg-blue-500 shadow-lg shadow-blue-500/30 flex items-center justify-center cursor-pointer transition-transform hover:scale-105"
        title="TerraNova 3D Earth & Ocean"
      >
        <Globe2 className="w-5 h-5 text-white" />
      </div>

      {/* Navigation Buttons Stack */}
      <div className="flex flex-col items-center gap-1.5 p-1.5 bg-slate-900/90 backdrop-blur-md rounded-2xl border border-white/10 shadow-2xl">
        {navItems.map((item) => {
          const Icon = item.icon;
          const isActive = activeDrawer === item.id;
          return (
            <button
              key={item.id}
              onClick={() => onToggleDrawer(isActive ? 'none' : item.id)}
              title={item.label}
              className={`relative p-2.5 rounded-xl transition-all group ${
                isActive
                  ? 'bg-blue-600 text-white shadow-md shadow-blue-600/40'
                  : item.highlight
                  ? 'text-cyan-400 hover:bg-cyan-500/10 hover:text-cyan-300'
                  : 'text-white/70 hover:bg-white/10 hover:text-white'
              }`}
            >
              <Icon className="w-5 h-5 transition-transform group-hover:scale-110" />

              {/* Tooltip */}
              <span className="absolute left-14 top-1/2 -translate-y-1/2 px-2.5 py-1 bg-slate-900/95 text-white text-xs font-medium rounded-md shadow-xl border border-white/10 opacity-0 pointer-events-none group-hover:opacity-100 transition whitespace-nowrap z-50">
                {item.label}
              </span>

              {/* Dot indicator for Ocean Science */}
              {item.highlight && !isActive && (
                <span className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-cyan-400 animate-pulse" />
              )}
            </button>
          );
        })}
      </div>

      {/* About & Info Button */}
      <div className="p-1.5 bg-slate-900/90 backdrop-blur-md rounded-xl border border-white/10 shadow-2xl">
        <button
          onClick={onOpenAbout}
          title="Data Sources & Legal Attributions"
          className="p-2 text-white/60 hover:text-white hover:bg-white/10 rounded-lg transition"
        >
          <Info className="w-4 h-4" />
        </button>
      </div>
    </nav>
  );
};
