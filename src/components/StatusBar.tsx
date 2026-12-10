import React from 'react';
import { Coordinates, OceanSample } from '../types';

interface StatusBarProps {
  coordinates: Coordinates | null;
  oceanSample: OceanSample | null;
  cameraHeight: number;
}

// Helper to format decimal degrees to Degrees Minutes Seconds
function toDMS(degrees: number, isLat: boolean): string {
  const absolute = Math.abs(degrees);
  const d = Math.floor(absolute);
  const mMinutes = (absolute - d) * 60;
  const m = Math.floor(mMinutes);
  const s = Math.round((mMinutes - m) * 60);
  const dir = isLat ? (degrees >= 0 ? 'N' : 'S') : degrees >= 0 ? 'E' : 'W';
  return `${d}° ${m}' ${s}" ${dir}`;
}

export const StatusBar: React.FC<StatusBarProps> = ({
  coordinates,
  oceanSample,
  cameraHeight,
}) => {
  // Format camera height in metric (km or m)
  const eyeAltFormatted =
    cameraHeight >= 1000
      ? `${Math.round(cameraHeight / 1000).toLocaleString()} km`
      : `${Math.round(cameraHeight)} m`;

  // Calculate Coriolis frequency f = 2 * Omega * sin(lat)
  const coriolisF = coordinates
    ? (2 * 7.2921e-5 * Math.sin((coordinates.latitude * Math.PI) / 180)).toExponential(2)
    : null;

  // Calculate Local Solar Time (LST = UTC + lon/15 hrs)
  const now = new Date();
  const utcHours = now.getUTCHours() + now.getUTCMinutes() / 60;
  const lstHours = coordinates ? ((utcHours + coordinates.longitude / 15) % 24 + 24) % 24 : null;
  const lstFormatted =
    lstHours !== null
      ? `${String(Math.floor(lstHours)).padStart(2, '0')}:${String(
          Math.floor((lstHours % 1) * 60)
        ).padStart(2, '0')} LST`
      : null;

  return (
    <footer aria-label="Globe Coordinates & Status" className="absolute bottom-0 left-0 right-0 z-20 h-7 bg-[#050811]/92 backdrop-blur-md border-t border-white/10 px-4 flex items-center justify-between text-[11px] text-white/70 font-mono select-none">
      {/* Left: Dynamic Coordinates & Cursor Depth/Elevation */}
      <div className="flex items-center gap-4 truncate">
        {coordinates ? (
          <>
            <div className="flex items-center gap-1.5 text-white/90">
              <span className="text-white/40">Cursor:</span>
              <span className="font-semibold text-cyan-300">
                {toDMS(coordinates.latitude, true)}, {toDMS(coordinates.longitude, false)}
              </span>
              <span className="text-[10px] text-white/40 hidden md:inline">
                ({coordinates.latitude.toFixed(4)}°, {coordinates.longitude.toFixed(4)}°)
              </span>
            </div>

            {oceanSample && (
              <div className="flex items-center gap-1.5">
                <span className="text-white/40">Bathymetry / Elev:</span>
                <span
                  className={`font-semibold ${
                    oceanSample.isOcean ? 'text-cyan-400' : 'text-emerald-400'
                  }`}
                >
                  {oceanSample.isOcean
                    ? `-${oceanSample.depthMeters.toLocaleString()} m (GEBCO)`
                    : `+${Math.abs(oceanSample.depthMeters).toLocaleString()} m (Topography)`}
                </span>
              </div>
            )}

            {coriolisF && (
              <div className="hidden xl:flex items-center gap-1.5 text-white/70">
                <span className="text-white/40">Coriolis (f):</span>
                <span className="text-amber-300 font-mono">{coriolisF} s⁻¹</span>
              </div>
            )}

            {lstFormatted && (
              <div className="hidden 2xl:flex items-center gap-1.5 text-white/70">
                <span className="text-white/40">Solar:</span>
                <span className="text-white font-mono">{lstFormatted}</span>
              </div>
            )}
          </>
        ) : (
          <span className="text-white/40 italic">Move cursor across globe to read coordinates</span>
        )}
      </div>

      {/* Right: Camera Eye Altitude & Open GIS Attributions */}
      <div className="flex items-center gap-4 flex-shrink-0">
        <div className="flex items-center gap-1.5 text-white/80">
          <span className="text-white/40">Camera Alt:</span>
          <span className="text-white font-semibold">{eyeAltFormatted}</span>
        </div>

        <div className="hidden lg:flex items-center gap-2 text-[10px] text-white/40 border-l border-white/10 pl-3">
          <span>Imagery: NASA GIBS • EOX Sentinel-2 • GEBCO 2024 • Esri</span>
        </div>
      </div>
    </footer>
  );
};
