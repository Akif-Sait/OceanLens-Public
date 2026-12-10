import React from 'react';
import * as Cesium from 'cesium';
import { Ruler, X, Trash2 } from 'lucide-react';

interface MeasureToolProps {
  isOpen: boolean;
  onClose: () => void;
  measureMode: 'none' | 'distance' | 'area';
  onChangeMode: (mode: 'none' | 'distance' | 'area') => void;
  measurePoints: Cesium.Cartesian3[];
  onClearPoints: () => void;
}

export const MeasureTool: React.FC<MeasureToolProps> = ({
  isOpen,
  onClose,
  measureMode,
  onChangeMode,
  measurePoints,
  onClearPoints,
}) => {
  if (!isOpen) return null;

  // Calculate geodesic distance along points
  let totalDistanceMeters = 0;
  if (measurePoints.length >= 2) {
    const ellipsoid = Cesium.Ellipsoid.WGS84;
    for (let i = 0; i < measurePoints.length - 1; i++) {
      const c1 = ellipsoid.cartesianToCartographic(measurePoints[i]);
      const c2 = ellipsoid.cartesianToCartographic(measurePoints[i + 1]);
      if (c1 && c2) {
        const geodesic = new Cesium.EllipsoidGeodesic(c1, c2, ellipsoid);
        totalDistanceMeters += geodesic.surfaceDistance;
      }
    }
  }

  // Calculate polygon area (approximation using spherical coordinates)
  let totalAreaSqMeters = 0;
  if (measureMode === 'area' && measurePoints.length >= 3) {
    const ellipsoid = Cesium.Ellipsoid.WGS84;
    const cartographics = measurePoints
      .map((p) => ellipsoid.cartesianToCartographic(p))
      .filter((c): c is Cesium.Cartographic => c !== undefined);

    if (cartographics.length >= 3) {
      // Spherical polygon area approximation
      let area = 0;
      const R = 6371008.8; // Mean Earth radius in meters
      for (let i = 0; i < cartographics.length; i++) {
        const p1 = cartographics[i];
        const p2 = cartographics[(i + 1) % cartographics.length];
        area += (p2.longitude - p1.longitude) * (2 + Math.sin(p1.latitude) + Math.sin(p2.latitude));
      }
      totalAreaSqMeters = Math.abs((area * R * R) / 2);
    }
  }

  const distKm = (totalDistanceMeters / 1000).toFixed(2);
  const distNmi = (totalDistanceMeters / 1852).toFixed(2);
  const areaSqKm = (totalAreaSqMeters / 1000000).toFixed(2);

  return (
    <div className="absolute top-16 left-16 z-30 w-80 sm:w-88 bg-slate-900/95 backdrop-blur-xl rounded-2xl border border-white/10 shadow-2xl p-4 space-y-4 animate-in fade-in slide-in-from-left duration-200">
      {/* Header */}
      <div className="flex items-center justify-between border-b border-white/10 pb-3">
        <div className="flex items-center gap-2">
          <Ruler className="w-5 h-5 text-yellow-400" />
          <h2 className="text-sm font-semibold text-white">Measure Tool</h2>
        </div>
        <button
          onClick={onClose}
          className="p-1 rounded-full text-white/50 hover:text-white hover:bg-white/10 transition"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Mode Switcher */}
      <div className="grid grid-cols-2 gap-2 bg-white/5 p-1 rounded-xl">
        <button
          onClick={() => onChangeMode('distance')}
          className={`py-1.5 text-xs font-semibold rounded-lg transition ${
            measureMode === 'distance'
              ? 'bg-yellow-400 text-slate-950 shadow-md'
              : 'text-white/60 hover:text-white'
          }`}
        >
          Line Distance
        </button>
        <button
          onClick={() => onChangeMode('area')}
          className={`py-1.5 text-xs font-semibold rounded-lg transition ${
            measureMode === 'area'
              ? 'bg-yellow-400 text-slate-950 shadow-md'
              : 'text-white/60 hover:text-white'
          }`}
        >
          Surface Area
        </button>
      </div>

      {/* Real-time Calculation Display */}
      <div className="p-3.5 bg-slate-950/80 rounded-xl border border-white/5 space-y-2">
        <div className="text-[10px] uppercase font-semibold tracking-wider text-white/40">
          Measurement HUD
        </div>

        {measureMode === 'distance' ? (
          <div className="space-y-1">
            <div className="text-2xl font-bold font-mono text-yellow-400">
              {distKm} <span className="text-sm font-normal text-white/60">km</span>
            </div>
            <div className="text-xs font-mono text-white/60">
              {distNmi} <span className="text-[10px]">nautical miles (NM)</span>
            </div>
          </div>
        ) : (
          <div className="space-y-1">
            <div className="text-2xl font-bold font-mono text-yellow-400">
              {areaSqKm} <span className="text-sm font-normal text-white/60">km²</span>
            </div>
            <div className="text-xs font-mono text-white/60">
              {(parseFloat(areaSqKm) * 100).toFixed(1)}{' '}
              <span className="text-[10px]">hectares</span>
            </div>
          </div>
        )}

        <div className="text-[11px] text-white/50 pt-1 border-t border-white/5 flex items-center justify-between">
          <span>Points Placed:</span>
          <span className="font-mono text-yellow-300 font-semibold">
            {measurePoints.length}
          </span>
        </div>
      </div>

      {/* Guide text */}
      <p className="text-[11px] text-white/50 italic leading-snug">
        Click on any points on the 3D globe to measure geodesic distance or closed polygon area.
      </p>

      {/* Action Buttons */}
      <div className="flex items-center gap-2">
        <button
          onClick={onClearPoints}
          disabled={measurePoints.length === 0}
          className="flex-1 py-2 bg-white/5 hover:bg-white/10 disabled:opacity-30 disabled:pointer-events-none rounded-xl text-xs font-medium text-white flex items-center justify-center gap-1.5 transition border border-white/5"
        >
          <Trash2 className="w-3.5 h-3.5 text-rose-400" /> Clear Points
        </button>
      </div>
    </div>
  );
};
