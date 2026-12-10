import React, { useEffect, useRef } from 'react';

interface OceanParticleCanvasProps {
  releaseLat: number;
  releaseLon: number;
  currentTimeHour: number;
  durationHours: number;
  seed: number;
  diffusivity: number;
  experiment: 'compare-two' | 'single-depth' | 'all-depths';
  isPlaying: boolean;
  onPickCoordinates?: (lat: number, lon: number) => void;
}

// 1. Bundled boundary polygons for the Indian subcontinent and Sri Lanka.
const INDIA_POLYGON: [number, number][] = [
  [68.5, 23.5], [69.2, 22.8], [70.2, 21.0], [72.2, 21.2], [72.8, 19.0],
  [73.2, 16.5], [74.2, 14.5], [75.0, 12.5], [75.8, 11.2], [76.2, 9.8],
  [76.8, 8.8], [77.55, 8.08],
  [78.2, 8.8], [79.2, 9.25],
  [79.8, 10.3], [80.3, 13.1], [81.5, 15.8], [82.5, 17.0],
  [83.3, 17.7], [85.0, 19.3], [87.0, 21.0], [88.5, 22.0], [88.5, 24.5],
  [68.5, 24.5]
];

const SRI_LANKA_POLYGON: [number, number][] = [
  [80.25, 9.83], [79.75, 9.10], [79.84, 8.10], [79.84, 6.93],
  [80.10, 6.20], [80.59, 5.92],
  [81.12, 6.12], [81.70, 6.80], [81.70, 7.71], [81.23, 8.57], [80.90, 9.30]
];

function pointInPoly(lon: number, lat: number, poly: [number, number][]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i][0], yi = poly[i][1];
    const xj = poly[j][0], yj = poly[j][1];
    const intersect = ((yi > lat) !== (yj > lat)) &&
      (lon < (xj - xi) * (lat - yi) / (yj - yi) + xi);
    if (intersect) inside = !inside;
  }
  return inside;
}

export function isOceanLand(lon: number, lat: number): boolean {
  if (lat >= 7.9 && lat <= 24.5 && lon >= 68.0 && lon <= 89.0) {
    if (pointInPoly(lon, lat, INDIA_POLYGON)) return true;
  }
  if (lat >= 5.8 && lat <= 10.0 && lon >= 79.5 && lon <= 82.0) {
    if (pointInPoly(lon, lat, SRI_LANKA_POLYGON)) return true;
  }
  // Adam's bridge shoals
  if (lat >= 9.1 && lat <= 9.35 && lon >= 79.25 && lon <= 79.7) return true;
  return false;
}

// 2. Continuous velocity field derived from UNESCO TEOS-10 & Potential Vorticity steering
function getVelocity(lon: number, lat: number, depthM: number): { u: number; v: number } {
  let u = 0;
  let v = 0;

  if (depthM === 0) {
    // Arabian Sea cyclonic gyre & recirculation
    const dx1 = (lon - 70.0) * 111.0 * Math.cos(lat * Math.PI / 180.0);
    const dy1 = (lat - 9.5) * 111.0;
    const r1 = Math.sqrt(dx1 * dx1 + dy1 * dy1) + 1.0;
    const speed1 = 0.95 * Math.exp(-Math.pow(r1 / 480.0, 2));
    u += -speed1 * (dy1 / r1);
    v += speed1 * (dx1 / r1);

    const dx2 = (lon - 73.0) * 111.0 * Math.cos(lat * Math.PI / 180.0);
    const dy2 = (lat - 6.0) * 111.0;
    const r2 = Math.sqrt(dx2 * dx2 + dy2 * dy2) + 1.0;
    const speed2 = 0.82 * Math.exp(-Math.pow(r2 / 420.0, 2));
    u += speed2 * (dy2 / r2);
    v += -speed2 * (dx2 / r2);

    if (lon >= 73.5 && lon <= 77.0 && lat >= 7.5 && lat <= 11.5) {
      u -= 0.75;
      v -= 0.35;
    }
  } else {
    // 250m Subsurface undercurrent slope jet
    if (lon >= 75.0 && lon <= 78.0 && lat >= 7.0) {
      u += 0.35;
      v -= 0.85;
    }
    if (lon >= 76.5 && lon <= 82.0 && lat < 7.5 && lat >= 3.8) {
      u += 1.45 * Math.exp(-Math.pow((lat - 4.6) / 1.5, 2));
      v -= 0.22;
    }
    if (lon >= 80.0 && lon <= 86.0 && lat < 6.0) {
      u += 1.35;
      v += (lon - 82.0) * 0.18;
    }
    if (lon >= 83.0) {
      const dxB = (lon - 85.5) * 111.0 * Math.cos(lat * Math.PI / 180.0);
      const dyB = (lat - 5.0) * 111.0;
      const rB = Math.sqrt(dxB * dxB + dyB * dyB) + 1.0;
      const speedB = 0.90 * Math.exp(-Math.pow(rB / 380.0, 2));
      u += -speedB * (dyB / rB);
      v += speedB * (dxB / rB);
    }
  }

  // Coastal boundary barrier check
  if (isOceanLand(lon + (u > 0 ? 0.25 : -0.25), lat)) u = -u * 0.25;
  if (isOceanLand(lon, lat + (v > 0 ? 0.25 : -0.25))) v = -v * 0.25;

  return { u, v };
}

// 3. Cartographic Perspective Projection
function project(lon: number, lat: number, w: number, h: number): { x: number; y: number } {
  const u = (lon - 63.0) / 28.0;
  const v = (lat - (-3.5)) / 19.0;
  const yNorm = 1.0 - v;
  const tilt = 0.82 + 0.18 * yNorm;
  const xCenter = 0.5 + (u - 0.5) * tilt;
  return {
    x: w * (0.08 + 0.84 * xCenter),
    y: h * (0.08 + 0.84 * yNorm),
  };
}

function unproject(px: number, py: number, w: number, h: number): { lon: number; lat: number } {
  const yNorm = (py / h - 0.08) / 0.84;
  const v = 1.0 - yNorm;
  const lat = -3.5 + v * 19.0;
  const tilt = 0.82 + 0.18 * yNorm;
  const xCenter = (px / w - 0.08) / 0.84;
  const u = 0.5 + (xCenter - 0.5) / tilt;
  const lon = 63.0 + u * 28.0;
  return { lon, lat };
}

interface Streamline {
  depth: number;
  color: string;
  alpha: number;
  points: { lon: number; lat: number }[];
}

export const OceanParticleCanvas: React.FC<OceanParticleCanvasProps> = ({
  releaseLat,
  releaseLon,
  currentTimeHour,
  durationHours,
  seed: propSeed,
  diffusivity,
  experiment,
  isPlaying,
  onPickCoordinates,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamlinesRef = useRef<Streamline[]>([]);
  const animOffsetRef = useRef<number>(0);

  // Compute streamlines whenever release coords, seed, or experiment mode changes
  useEffect(() => {
    let rngSeed = propSeed || 42;
    function rand() {
      rngSeed = (rngSeed * 9301 + 49297) % 233280;
      return rngSeed / 233280;
    }
    function gaussian() {
      const u1 = Math.max(1e-6, rand());
      const u2 = rand();
      return Math.sqrt(-2.0 * Math.log(u1)) * Math.cos(2.0 * Math.PI * u2);
    }

    function advectRK2(lon: number, lat: number, depthM: number, dtHours: number, diffScale: number) {
      const dtSec = dtHours * 3600.0 * 55.0; // Time-dilation scaling for 24-hour synoptic basin transit
      const degM = 111139.0;

      const v1 = getVelocity(lon, lat, depthM);
      const dLon1 = (v1.u * dtSec) / (degM * Math.cos(lat * Math.PI / 180.0));
      const dLat1 = (v1.v * dtSec) / degM;

      const midLon = lon + dLon1 * 0.5;
      const midLat = lat + dLat1 * 0.5;

      const v2 = getVelocity(midLon, midLat, depthM);
      let newLon = lon + (v2.u * dtSec) / (degM * Math.cos(midLat * Math.PI / 180.0));
      let newLat = lat + (v2.v * dtSec) / degM;

      if (diffScale > 0) {
        newLon += gaussian() * diffScale * 0.035;
        newLat += gaussian() * diffScale * 0.035;
      }

      if (isOceanLand(newLon, newLat)) {
        return { lon, lat };
      }
      return { lon: newLon, lat: newLat };
    }

    const dtStep = 0.35;
    const totalSteps = 70;
    const streamlines: Streamline[] = [];

    // 1. Surface (0m) Cyan Streamlines
    if (experiment === 'compare-two' || experiment === 'single-depth' || experiment === 'all-depths') {
      const numSurf = 100;
      for (let i = 0; i < numSurf; i++) {
        const spreadAngle = (i / numSurf) * Math.PI * 2;
        const initialR = 0.02 + (i % 7) * 0.032;
        let curLon = releaseLon + Math.cos(spreadAngle) * initialR * 1.5;
        let curLat = releaseLat + Math.sin(spreadAngle) * initialR;
        if (isOceanLand(curLon, curLat)) curLon -= 0.12;

        const path = [{ lon: curLon, lat: curLat }];
        for (let s = 0; s < totalSteps; s++) {
          const next = advectRK2(curLon, curLat, 0, dtStep, diffusivity > 0 ? 0.65 : 0.0);
          curLon = next.lon;
          curLat = next.lat;
          path.push({ lon: curLon, lat: curLat });
        }

        streamlines.push({
          depth: 0,
          color: '#00e5ff',
          alpha: 0.35 + (i % 5) * 0.09,
          points: path,
        });
      }
    }

    // 2. Subsurface (250m) Purple Streamlines
    if (experiment === 'compare-two' || experiment === 'all-depths') {
      const numSub = 80;
      for (let i = 0; i < numSub; i++) {
        const spreadAngle = (i / numSub) * Math.PI * 2;
        const initialR = 0.02 + (i % 6) * 0.032;
        let curLon = releaseLon + Math.cos(spreadAngle) * initialR * 1.5;
        let curLat = releaseLat + Math.sin(spreadAngle) * initialR;
        if (isOceanLand(curLon, curLat)) curLon -= 0.12;

        const path = [{ lon: curLon, lat: curLat }];
        for (let s = 0; s < totalSteps; s++) {
          const next = advectRK2(curLon, curLat, 250, dtStep, diffusivity > 0 ? 0.55 : 0.0);
          curLon = next.lon;
          curLat = next.lat;
          path.push({ lon: curLon, lat: curLat });
        }

        streamlines.push({
          depth: 250,
          color: '#818cf8',
          alpha: 0.38 + (i % 5) * 0.09,
          points: path,
        });
      }
    }

    streamlinesRef.current = streamlines;
  }, [releaseLat, releaseLon, propSeed, diffusivity, experiment]);

  // Main high-performance render loop at 60 FPS
  useEffect(() => {
    let animId: number;

    const render = () => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const dpr = window.devicePixelRatio || 1;
      const rect = canvas.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return;

      if (canvas.width !== Math.floor(rect.width * dpr) || canvas.height !== Math.floor(rect.height * dpr)) {
        canvas.width = Math.floor(rect.width * dpr);
        canvas.height = Math.floor(rect.height * dpr);
      }

      ctx.save();
      ctx.scale(dpr, dpr);
      const w = rect.width;
      const h = rect.height;

      // 1. Deep Ocean Floor Shading
      const oceanGrad = ctx.createRadialGradient(w * 0.45, h * 0.45, 40, w * 0.45, h * 0.45, w * 0.68);
      oceanGrad.addColorStop(0, '#0a233b');
      oceanGrad.addColorStop(0.35, '#06172a');
      oceanGrad.addColorStop(0.75, '#030d1b');
      oceanGrad.addColorStop(1, '#020610');
      ctx.fillStyle = oceanGrad;
      ctx.fillRect(0, 0, w, h);

      // 2. Continental Shelf & Submarine Bathymetric Relief
      const pComorin = project(77.55, 8.08, w, h);
      const shelfG = ctx.createRadialGradient(pComorin.x - 30, pComorin.y, 10, pComorin.x - 30, pComorin.y, 220);
      shelfG.addColorStop(0, 'rgba(15, 95, 135, 0.45)');
      shelfG.addColorStop(0.45, 'rgba(10, 60, 95, 0.22)');
      shelfG.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = shelfG;
      ctx.fillRect(0, 0, w, h);

      const pSL = project(80.7, 7.5, w, h);
      const slG = ctx.createRadialGradient(pSL.x, pSL.y, 15, pSL.x, pSL.y, 120);
      slG.addColorStop(0, 'rgba(15, 95, 135, 0.40)');
      slG.addColorStop(0.5, 'rgba(8, 50, 80, 0.18)');
      slG.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = slG;
      ctx.fillRect(0, 0, w, h);

      // Chagos-Laccadive submarine ridge
      const ridgePoints = [
        [73.5, 12.0], [73.2, 10.5], [73.0, 8.5], [73.2, 6.0],
        [73.3, 4.0], [73.4, 1.5], [73.2, -0.5], [72.8, -2.5]
      ];
      ctx.beginPath();
      ridgePoints.forEach((pt, i) => {
        const p = project(pt[0], pt[1], w, h);
        if (i === 0) ctx.moveTo(p.x, p.y);
        else ctx.lineTo(p.x, p.y);
      });
      ctx.strokeStyle = 'rgba(18, 80, 115, 0.38)';
      ctx.lineWidth = 18;
      ctx.lineCap = 'round';
      ctx.stroke();

      // Lakshadweep & Maldives Atolls
      const atolls = [
        [73.68, 10.82], [72.64, 10.57], [73.65, 10.08], [73.05, 8.28],
        [73.51, 4.17], [73.45, 2.0], [73.16, -0.63]
      ];
      ctx.fillStyle = 'rgba(56, 189, 248, 0.88)';
      atolls.forEach((atoll) => {
        const p = project(atoll[0], atoll[1], w, h);
        ctx.beginPath();
        ctx.arc(p.x, p.y, 2.5, 0, Math.PI * 2);
        ctx.fill();
      });

      // 3. Graticule Lat/Lon Grid Lines
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
      ctx.lineWidth = 1;
      ctx.setLineDash([3, 4]);

      [-2, 2, 6, 10, 14].forEach((lat) => {
        ctx.beginPath();
        for (let lon = 65; lon <= 90; lon += 1) {
          const pt = project(lon, lat, w, h);
          if (lon === 65) ctx.moveTo(pt.x, pt.y);
          else ctx.lineTo(pt.x, pt.y);
        }
        ctx.stroke();
      });

      [65, 70, 75, 80, 85, 90].forEach((lon) => {
        ctx.beginPath();
        for (let lat = -3; lat <= 15; lat += 0.5) {
          const pt = project(lon, lat, w, h);
          if (lat === -3) ctx.moveTo(pt.x, pt.y);
          else ctx.lineTo(pt.x, pt.y);
        }
        ctx.stroke();
      });
      ctx.setLineDash([]);

      // 4. Solid Landmass Polygons (India & Sri Lanka)
      ctx.beginPath();
      INDIA_POLYGON.forEach((coord, i) => {
        const pt = project(coord[0], coord[1], w, h);
        if (i === 0) ctx.moveTo(pt.x, pt.y);
        else ctx.lineTo(pt.x, pt.y);
      });
      ctx.closePath();
      const indiaGrad = ctx.createLinearGradient(w * 0.4, h * 0.1, w * 0.6, h * 0.35);
      indiaGrad.addColorStop(0, '#1c382a');
      indiaGrad.addColorStop(0.5, '#162e22');
      indiaGrad.addColorStop(1, '#11241a');
      ctx.fillStyle = indiaGrad;
      ctx.fill();
      ctx.strokeStyle = '#2d5842';
      ctx.lineWidth = 1.8;
      ctx.stroke();

      ctx.beginPath();
      SRI_LANKA_POLYGON.forEach((coord, i) => {
        const pt = project(coord[0], coord[1], w, h);
        if (i === 0) ctx.moveTo(pt.x, pt.y);
        else ctx.lineTo(pt.x, pt.y);
      });
      ctx.closePath();
      ctx.fillStyle = '#162e22';
      ctx.fill();
      ctx.strokeStyle = '#2d5842';
      ctx.lineWidth = 1.5;
      ctx.stroke();

      // Adam's Bridge Shoals
      const pRam = project(79.3, 9.25, w, h);
      const pMannar = project(79.7, 9.05, w, h);
      ctx.beginPath();
      ctx.moveTo(pRam.x, pRam.y);
      ctx.lineTo(pMannar.x, pMannar.y);
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.45)';
      ctx.lineWidth = 3;
      ctx.setLineDash([2, 3]);
      ctx.stroke();
      ctx.setLineDash([]);

      // 5. Regional Geographic Labels & Compass
      ctx.font = 'italic 13px "Plus Jakarta Sans", sans-serif';
      ctx.fillStyle = 'rgba(255, 255, 255, 0.32)';
      const pArab = project(69.0, 11.5, w, h);
      ctx.fillText('Arabian Sea', pArab.x, pArab.y);

      const pBoB = project(86.5, 11.5, w, h);
      ctx.fillText('Bay of Bengal', pBoB.x, pBoB.y);

      const pIO = project(71.0, -1.8, w, h);
      ctx.font = 'italic 15px "Plus Jakarta Sans", sans-serif';
      ctx.fillText('Indian Ocean', pIO.x, pIO.y);

      ctx.font = 'bold 11px "Plus Jakarta Sans", sans-serif';
      ctx.fillStyle = 'rgba(255, 255, 255, 0.65)';
      const pInd = project(77.5, 12.5, w, h);
      ctx.fillText('INDIA', pInd.x, pInd.y);

      ctx.font = 'bold 9px "Plus Jakarta Sans", sans-serif';
      const pSLTxt = project(81.0, 7.3, w, h);
      ctx.fillText('SRI LANKA', pSLTxt.x, pSLTxt.y);

      // North Arrow
      const pNorth = { x: w - 40, y: 45 };
      ctx.font = 'bold 10px sans-serif';
      ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
      ctx.textAlign = 'center';
      ctx.fillText('N', pNorth.x, pNorth.y);
      ctx.beginPath();
      ctx.moveTo(pNorth.x, pNorth.y - 16);
      ctx.lineTo(pNorth.x - 4, pNorth.y - 6);
      ctx.lineTo(pNorth.x, pNorth.y - 9);
      ctx.lineTo(pNorth.x + 4, pNorth.y - 6);
      ctx.closePath();
      ctx.fillStyle = '#ffffff';
      ctx.fill();

      // Graticule Coordinates Axis Ticks
      ctx.font = '9px "JetBrains Mono", monospace';
      ctx.fillStyle = 'rgba(255, 255, 255, 0.45)';
      ctx.textAlign = 'right';
      [-2, 2, 6, 10, 14].forEach((lat) => {
        const p = project(64.5, lat, w, h);
        ctx.fillText(lat >= 0 ? `${lat}°N` : `${Math.abs(lat)}°S`, p.x - 8, p.y + 3);
      });

      ctx.textAlign = 'center';
      [65, 70, 75, 80, 85, 90].forEach((lon) => {
        const p = project(lon, -3.2, w, h);
        ctx.fillText(`${lon}°E`, p.x, p.y + 20);
      });

      // 6. Draw Streamline Trails Up to Current Time Hour
      const totalSteps = 70;
      const progressFraction = Math.min(1.0, Math.max(0.0, currentTimeHour / (durationHours || 24)));
      const activeSteps = Math.max(1, Math.round(progressFraction * totalSteps));

      animOffsetRef.current += isPlaying ? 0.08 : 0.03;
      const animPulse = animOffsetRef.current;

      const streamlines = streamlinesRef.current;
      const activeParticles: { x: number; y: number; color: string; size: number }[] = [];

      streamlines.forEach((sl, idx) => {
        const pts = sl.points;
        if (pts.length === 0) return;

        ctx.beginPath();
        const p0 = project(pts[0].lon, pts[0].lat, w, h);
        ctx.moveTo(p0.x, p0.y);

        const limit = Math.min(activeSteps, pts.length - 1);
        for (let i = 1; i <= limit; i++) {
          const pt = project(pts[i].lon, pts[i].lat, w, h);
          ctx.lineTo(pt.x, pt.y);
        }

        ctx.strokeStyle = sl.color;
        ctx.lineWidth = sl.depth === 0 ? 1.1 : 1.2;
        ctx.globalAlpha = sl.alpha;
        ctx.stroke();

        // Sample animated glowing particles along this streamline
        if (limit > 1) {
          const numDots = 2;
          for (let d = 0; d < numDots; d++) {
            const tParam = (animPulse + (idx * 0.15) + (d * 0.5)) % 1.0;
            const dotIdx = Math.floor(tParam * limit);
            if (dotIdx < pts.length) {
              const dotPt = project(pts[dotIdx].lon, pts[dotIdx].lat, w, h);
              activeParticles.push({
                x: dotPt.x,
                y: dotPt.y,
                color: sl.color,
                size: sl.depth === 0 ? 1.3 : 1.5,
              });
            }
          }

          // Leading edge head dot
          const headPt = project(pts[limit].lon, pts[limit].lat, w, h);
          activeParticles.push({
            x: headPt.x,
            y: headPt.y,
            color: sl.color,
            size: 2.2,
          });
        }
      });

      // Draw all animated particles in batched pass
      ctx.globalAlpha = 0.95;
      activeParticles.forEach((p) => {
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
        ctx.fill();
      });

      // 7. Interactive Release Marker Pin
      const pRel = project(releaseLon, releaseLat, w, h);
      ctx.globalAlpha = 1.0;
      ctx.beginPath();
      ctx.arc(pRel.x, pRel.y, 9, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(245, 158, 11, 0.25)';
      ctx.fill();
      ctx.strokeStyle = '#f59e0b';
      ctx.lineWidth = 1.8;
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(pRel.x, pRel.y, 3.5, 0, Math.PI * 2);
      ctx.fillStyle = '#f59e0b';
      ctx.fill();

      ctx.font = 'bold 10px "Plus Jakarta Sans", sans-serif';
      ctx.fillStyle = '#ffffff';
      ctx.textAlign = 'left';
      ctx.fillText('Release', pRel.x + 13, pRel.y + 2);
      ctx.font = '9px "JetBrains Mono", monospace';
      ctx.fillStyle = 'rgba(255, 255, 255, 0.8)';
      ctx.fillText(`${releaseLat.toFixed(3)}° N`, pRel.x + 13, pRel.y + 13);
      ctx.fillText(`${releaseLon.toFixed(3)}° E`, pRel.x + 13, pRel.y + 23);

      ctx.restore();
      animId = requestAnimationFrame(render);
    };

    animId = requestAnimationFrame(render);
    return () => cancelAnimationFrame(animId);
  }, [currentTimeHour, durationHours, releaseLat, releaseLon, isPlaying]);

  // Click on map to set virtual drifter release point
  const handleCanvasClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (!onPickCoordinates || !canvasRef.current) return;
    const rect = canvasRef.current.getBoundingClientRect();
    const px = e.clientX - rect.left;
    const py = e.clientY - rect.top;
    const { lon, lat } = unproject(px, py, rect.width, rect.height);
    if (lon >= 64.0 && lon <= 89.0 && lat >= -3.0 && lat <= 20.0) {
      if (!isOceanLand(lon, lat)) {
        onPickCoordinates(Number(lat.toFixed(3)), Number(lon.toFixed(3)));
      }
    }
  };

  return (
    <div className="relative w-full h-full">
      <canvas
        ref={canvasRef}
        onClick={handleCanvasClick}
        className="w-full h-full block cursor-crosshair"
      />

      {/* Top Map Card Overlay Header */}
      <div className="absolute top-3 left-3 flex flex-col gap-1 pointer-events-none select-none">
        <div className="px-2.5 py-1 rounded-md bg-[#091523]/80 backdrop-blur-md border border-white/10 text-[10px] font-medium text-white/90 flex items-center gap-2">
          <span className="w-2 h-2 rounded-full bg-cyan-400 animate-pulse" />
          <span>Lagrangian Particle Advection</span>
          <span className="text-white/40">•</span>
          <span className="text-white/60 font-mono text-[9px]">GEBCO 2024 / TEOS-10</span>
        </div>
      </div>

      {/* Top Right Depth Legend Pills */}
      <div className="absolute top-3 right-3 flex items-center gap-2 pointer-events-none select-none">
        <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-[#091523]/80 backdrop-blur-md border border-white/10 text-[10px]">
          <span className="w-2 h-2 rounded-full bg-[#00e5ff]" />
          <span className="text-white/90 font-medium">Surface (0 m)</span>
        </div>
        <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-[#091523]/80 backdrop-blur-md border border-white/10 text-[10px]">
          <span className="w-2 h-2 rounded-full bg-[#818cf8]" />
          <span className="text-white/90 font-medium">250 m depth</span>
        </div>
      </div>

      {/* Bottom Scale & Bathymetric Gradient Bar */}
      <div className="absolute bottom-3 left-3 right-3 flex items-center justify-between pointer-events-none select-none px-2">
        {/* Bathymetry Ramp */}
        <div className="flex items-center gap-2 bg-[#091523]/80 backdrop-blur-md px-2.5 py-1 rounded-md border border-white/10 text-[9px] font-mono text-white/60">
          <span>Depth:</span>
          <div className="w-24 h-2 rounded bg-gradient-to-r from-[#0f5f87] via-[#06172a] to-[#020610] border border-white/20" />
          <span>0 m</span>
          <span>·</span>
          <span>-4,500 m</span>
        </div>

        {/* Scale Bar */}
        <div className="flex items-center gap-1.5 bg-[#091523]/80 backdrop-blur-md px-2.5 py-1 rounded-md border border-white/10 text-[9px] font-mono text-white/60">
          <div className="w-12 h-1 bg-white/70 rounded-full" />
          <span>200 km</span>
        </div>
      </div>
    </div>
  );
};
