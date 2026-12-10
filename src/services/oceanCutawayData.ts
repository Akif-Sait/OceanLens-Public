import { OceanCutawayRegion } from '../types';

export interface CutawayFloat {
  id: string;
  name: string;
  wmoId: number;
  lat: number;
  lon: number;
  cycle: number;
  maxDepthM: number;
  batteryV: number;
  lastTransmission: string;
  status: 'active' | 'drifting' | 'ascending' | 'parked';
  ctdProfile: {
    depth: number;
    temp: number; // °C
    sal: number;  // PSU
    density: number; // kg/m^3
    dissolvedO2: number; // µmol/kg
  }[];
}

export interface CutawayRegionData {
  id: OceanCutawayRegion;
  title: string;
  subtitle: string;
  coordinatesLabel: string;
  bounds: [number, number, number, number]; // [west, south, east, north] in degrees
  maxDepthM: number;
  camera: {
    lat: number;
    lon: number;
    height: number;
    pitch: number;
    heading: number;
  };
  tempRange: [number, number]; // [min, max] °C
  salRange: [number, number];  // [min, max] PSU
  depthLevels: number[];       // e.g. [0, 250, 500, 1000, 2500, 4000]
  floats: CutawayFloat[];
}

export const CUTAWAY_REGIONS: Record<OceanCutawayRegion, CutawayRegionData> = {
  'indian-ocean': {
    id: 'indian-ocean',
    title: 'Indian Ocean Basin',
    subtitle: 'Equatorial & Subtropical Stratification',
    coordinatesLabel: '5°S – 20°N, 40°E – 100°E',
    bounds: [40.0, -5.0, 100.0, 20.0],
    maxDepthM: 4500,
    camera: {
      lat: -10.0,
      lon: 72.0,
      height: 4200000,
      pitch: -58,
      heading: 355,
    },
    tempRange: [10, 31],
    salRange: [33.5, 36.5],
    depthLevels: [0, 250, 500, 1000, 2500, 4500],
    floats: [
      {
        id: 'argo-demo-03',
        name: 'ARGO • Demo 03 (Apex 682)',
        wmoId: 2902784,
        lat: 8.45,
        lon: 68.3,
        cycle: 142,
        maxDepthM: 2000,
        batteryV: 14.8,
        lastTransmission: '2024-03-15 08:34 UTC',
        status: 'active',
        ctdProfile: [
          { depth: 0, temp: 29.4, sal: 35.8, density: 1022.4, dissolvedO2: 205 },
          { depth: 50, temp: 29.1, sal: 35.9, density: 1022.6, dissolvedO2: 202 },
          { depth: 100, temp: 26.5, sal: 36.2, density: 1023.6, dissolvedO2: 178 },
          { depth: 250, temp: 18.2, sal: 35.4, density: 1026.0, dissolvedO2: 115 },
          { depth: 500, temp: 11.4, sal: 35.1, density: 1027.2, dissolvedO2: 68 },
          { depth: 750, temp: 8.1, sal: 34.9, density: 1027.6, dissolvedO2: 52 },
          { depth: 1000, temp: 6.3, sal: 34.8, density: 1027.8, dissolvedO2: 74 },
          { depth: 1500, temp: 4.1, sal: 34.75, density: 1028.1, dissolvedO2: 120 },
          { depth: 2000, temp: 2.8, sal: 34.72, density: 1028.3, dissolvedO2: 155 },
        ],
      },
      {
        id: 'argo-demo-01',
        name: 'ARGO • Deep Apex 01',
        wmoId: 2903112,
        lat: 14.2,
        lon: 82.5,
        cycle: 98,
        maxDepthM: 4000,
        batteryV: 15.1,
        lastTransmission: '2024-03-15 11:20 UTC',
        status: 'active',
        ctdProfile: [
          { depth: 0, temp: 28.8, sal: 33.4, density: 1021.2, dissolvedO2: 212 },
          { depth: 100, temp: 25.2, sal: 34.5, density: 1022.8, dissolvedO2: 185 },
          { depth: 250, temp: 16.5, sal: 35.0, density: 1026.3, dissolvedO2: 95 },
          { depth: 500, temp: 10.8, sal: 35.0, density: 1027.3, dissolvedO2: 45 },
          { depth: 1000, temp: 5.9, sal: 34.85, density: 1027.85, dissolvedO2: 80 },
          { depth: 2000, temp: 2.6, sal: 34.74, density: 1028.35, dissolvedO2: 160 },
          { depth: 4000, temp: 1.4, sal: 34.71, density: 1028.5, dissolvedO2: 185 },
        ],
      },
      {
        id: 'argo-demo-02',
        name: 'ARGO • BGC Provor 02',
        wmoId: 2902991,
        lat: 2.0,
        lon: 78.0,
        cycle: 215,
        maxDepthM: 2000,
        batteryV: 14.6,
        lastTransmission: '2024-03-15 06:12 UTC',
        status: 'active',
        ctdProfile: [
          { depth: 0, temp: 30.1, sal: 35.2, density: 1021.8, dissolvedO2: 210 },
          { depth: 100, temp: 27.8, sal: 35.5, density: 1022.7, dissolvedO2: 190 },
          { depth: 250, temp: 19.4, sal: 35.3, density: 1025.7, dissolvedO2: 130 },
          { depth: 500, temp: 12.1, sal: 35.0, density: 1027.1, dissolvedO2: 85 },
          { depth: 1000, temp: 6.8, sal: 34.82, density: 1027.75, dissolvedO2: 88 },
          { depth: 2000, temp: 3.1, sal: 34.73, density: 1028.25, dissolvedO2: 148 },
        ],
      },
    ],
  },
  'bay-of-bengal': {
    id: 'bay-of-bengal',
    title: 'Bay of Bengal & Andaman Basin',
    subtitle: 'Massive River Discharge & Barrier Layer',
    coordinatesLabel: '5°N – 22°N, 80°E – 98°E',
    bounds: [80.0, 5.0, 98.0, 22.0],
    maxDepthM: 3950,
    camera: {
      lat: 13.0,
      lon: 89.0,
      height: 2100000,
      pitch: -55,
      heading: 8,
    },
    tempRange: [12, 31.5],
    salRange: [29.0, 35.0],
    depthLevels: [0, 200, 500, 1000, 2500, 3950],
    floats: [
      {
        id: 'argo-bob-01',
        name: 'ARGO • BoB Apex (INCOIS 18)',
        wmoId: 2903420,
        lat: 15.8,
        lon: 88.4,
        cycle: 76,
        maxDepthM: 2000,
        batteryV: 15.0,
        lastTransmission: '2024-03-15 09:45 UTC',
        status: 'active',
        ctdProfile: [
          { depth: 0, temp: 29.8, sal: 31.2, density: 1019.5, dissolvedO2: 218 },
          { depth: 50, temp: 29.5, sal: 33.1, density: 1021.1, dissolvedO2: 204 },
          { depth: 100, temp: 25.8, sal: 34.8, density: 1023.2, dissolvedO2: 165 },
          { depth: 250, temp: 16.2, sal: 35.0, density: 1026.4, dissolvedO2: 70 },
          { depth: 500, temp: 10.5, sal: 35.0, density: 1027.3, dissolvedO2: 35 },
          { depth: 1000, temp: 6.1, sal: 34.86, density: 1027.84, dissolvedO2: 78 },
          { depth: 2000, temp: 2.7, sal: 34.74, density: 1028.32, dissolvedO2: 158 },
        ],
      },
      {
        id: 'argo-bob-02',
        name: 'ARGO • Andaman Sentry',
        wmoId: 2903551,
        lat: 11.2,
        lon: 92.8,
        cycle: 112,
        maxDepthM: 2000,
        batteryV: 14.7,
        lastTransmission: '2024-03-15 07:15 UTC',
        status: 'active',
        ctdProfile: [
          { depth: 0, temp: 30.2, sal: 32.5, density: 1020.3, dissolvedO2: 215 },
          { depth: 100, temp: 27.1, sal: 34.9, density: 1023.0, dissolvedO2: 180 },
          { depth: 250, temp: 17.8, sal: 35.1, density: 1026.1, dissolvedO2: 85 },
          { depth: 500, temp: 11.2, sal: 35.0, density: 1027.2, dissolvedO2: 48 },
          { depth: 1000, temp: 6.5, sal: 34.85, density: 1027.8, dissolvedO2: 82 },
          { depth: 2000, temp: 2.9, sal: 34.73, density: 1028.3, dissolvedO2: 152 },
        ],
      },
    ],
  },
  'arabian-sea': {
    id: 'arabian-sea',
    title: 'Arabian Sea & Carlsberg Ridge',
    subtitle: 'High Evaporation & Oxygen Minimum Zone (OMZ)',
    coordinatesLabel: '10°N – 25°N, 55°E – 75°E',
    bounds: [55.0, 10.0, 75.0, 25.0],
    maxDepthM: 4400,
    camera: {
      lat: 16.5,
      lon: 65.0,
      height: 2000000,
      pitch: -52,
      heading: 12,
    },
    tempRange: [14, 30.5],
    salRange: [35.5, 37.2],
    depthLevels: [0, 200, 500, 1000, 2500, 4400],
    floats: [
      {
        id: 'argo-as-01',
        name: 'ARGO • Arabian High-Salinity',
        wmoId: 2902641,
        lat: 18.5,
        lon: 64.2,
        cycle: 164,
        maxDepthM: 2000,
        batteryV: 14.5,
        lastTransmission: '2024-03-15 10:02 UTC',
        status: 'active',
        ctdProfile: [
          { depth: 0, temp: 28.5, sal: 36.8, density: 1023.6, dissolvedO2: 198 },
          { depth: 100, temp: 26.0, sal: 36.9, density: 1024.4, dissolvedO2: 140 },
          { depth: 250, temp: 17.5, sal: 35.8, density: 1026.5, dissolvedO2: 25 },
          { depth: 500, temp: 11.8, sal: 35.4, density: 1027.3, dissolvedO2: 12 },
          { depth: 1000, temp: 7.2, sal: 35.05, density: 1027.8, dissolvedO2: 38 },
          { depth: 2000, temp: 3.2, sal: 34.78, density: 1028.3, dissolvedO2: 110 },
        ],
      },
    ],
  },
  'mariana': {
    id: 'mariana',
    title: 'Mariana Trench & Challenger Deep',
    subtitle: 'Deepest Abyssal & Hadalpelagic Chasm on Earth',
    coordinatesLabel: '10°N – 16°N, 140°E – 146°E',
    bounds: [140.0, 10.0, 146.0, 16.0],
    maxDepthM: 10994,
    camera: {
      lat: 12.8,
      lon: 143.2,
      height: 950000,
      pitch: -58,
      heading: 0,
    },
    tempRange: [1.8, 29.5],
    salRange: [34.2, 35.2],
    depthLevels: [0, 200, 1000, 4000, 6000, 10994],
    floats: [
      {
        id: 'argo-mariana-01',
        name: 'DEEP ARGO • Challenger Profiler',
        wmoId: 5906321,
        lat: 11.35,
        lon: 142.2,
        cycle: 48,
        maxDepthM: 6000,
        batteryV: 15.2,
        lastTransmission: '2024-03-15 04:22 UTC',
        status: 'active',
        ctdProfile: [
          { depth: 0, temp: 29.2, sal: 34.5, density: 1021.8, dissolvedO2: 208 },
          { depth: 200, temp: 19.5, sal: 34.9, density: 1025.4, dissolvedO2: 160 },
          { depth: 1000, temp: 4.8, sal: 34.55, density: 1027.6, dissolvedO2: 95 },
          { depth: 2000, temp: 2.1, sal: 34.65, density: 1028.1, dissolvedO2: 145 },
          { depth: 4000, temp: 1.5, sal: 34.69, density: 1028.3, dissolvedO2: 175 },
          { depth: 6000, temp: 1.6, sal: 34.71, density: 1028.4, dissolvedO2: 182 },
        ],
      },
    ],
  },
  'sunda': {
    id: 'sunda',
    title: 'Sunda (Java) Trench',
    subtitle: 'Indian Ocean Subduction Zone',
    coordinatesLabel: '5°S – 12°S, 100°E – 115°E',
    bounds: [100.0, -12.0, 115.0, -4.0],
    maxDepthM: 7450,
    camera: {
      lat: -8.5,
      lon: 107.5,
      height: 1500000,
      pitch: -54,
      heading: 15,
    },
    tempRange: [2.5, 30.0],
    salRange: [33.8, 35.4],
    depthLevels: [0, 250, 1000, 3000, 5000, 7450],
    floats: [
      {
        id: 'argo-sunda-01',
        name: 'ARGO • Sunda Tsunami Buoy Pair',
        wmoId: 2903889,
        lat: -9.1,
        lon: 108.5,
        cycle: 89,
        maxDepthM: 2000,
        batteryV: 14.8,
        lastTransmission: '2024-03-15 05:50 UTC',
        status: 'active',
        ctdProfile: [
          { depth: 0, temp: 29.5, sal: 34.2, density: 1021.9, dissolvedO2: 210 },
          { depth: 250, temp: 17.2, sal: 34.9, density: 1026.0, dissolvedO2: 110 },
          { depth: 1000, temp: 5.4, sal: 34.65, density: 1027.7, dissolvedO2: 90 },
          { depth: 2000, temp: 2.5, sal: 34.72, density: 1028.2, dissolvedO2: 155 },
        ],
      },
    ],
  },
  'atlantic': {
    id: 'atlantic',
    title: 'Mid-Atlantic Ridge & Abyss',
    subtitle: 'Seafloor Spreading & Hydrothermal Systems',
    coordinatesLabel: '10°N – 35°N, 45°W – 30°W',
    bounds: [-45.0, 10.0, -30.0, 35.0],
    maxDepthM: 5600,
    camera: {
      lat: 22.0,
      lon: -37.5,
      height: 2600000,
      pitch: -52,
      heading: 20,
    },
    tempRange: [2.2, 27.5],
    salRange: [34.8, 37.0],
    depthLevels: [0, 200, 1000, 2500, 4000, 5600],
    floats: [
      {
        id: 'argo-atl-01',
        name: 'ARGO • Atlantic Ridge Sentinel',
        wmoId: 4902341,
        lat: 24.2,
        lon: -36.8,
        cycle: 130,
        maxDepthM: 2000,
        batteryV: 14.9,
        lastTransmission: '2024-03-15 12:10 UTC',
        status: 'active',
        ctdProfile: [
          { depth: 0, temp: 26.5, sal: 36.6, density: 1024.1, dissolvedO2: 205 },
          { depth: 200, temp: 18.5, sal: 36.4, density: 1026.2, dissolvedO2: 195 },
          { depth: 1000, temp: 7.5, sal: 35.1, density: 1027.7, dissolvedO2: 170 },
          { depth: 2000, temp: 3.5, sal: 34.9, density: 1028.2, dissolvedO2: 240 },
        ],
      },
    ],
  },
};

/**
 * Procedural Dynamic Heatmap Texture Generator
 * Creates an ultra-realistic ocean surface heat/salinity distribution canvas
 * with eddy curls, current streaks, and scientific colormap.
 */
export function generateOceanHeatmapTexture(
  variable: 'temperature' | 'salinity',
  regionId: OceanCutawayRegion,
  width: number = 512,
  height: number = 512
): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  const imgData = ctx.createImageData(width, height);
  const data = imgData.data;

  const region = CUTAWAY_REGIONS[regionId] || CUTAWAY_REGIONS['indian-ocean'];
  const isTemp = variable === 'temperature';

  for (let y = 0; y < height; y++) {
    const v = 1.0 - y / height;
    for (let x = 0; x < width; x++) {
      const u = x / width;

      const swirl1 = Math.sin(u * 8.0 + v * 5.0) * 0.12;
      const swirl2 = Math.cos(u * 14.0 - v * 8.0) * 0.08;
      const curl = Math.sin((u + swirl1) * 6.28) * Math.cos((v + swirl2) * 6.28) * 0.15;

      let norm = 0.5 + (1.0 - v) * 0.35 + swirl1 + curl;
      if (isTemp) {
        norm = Math.min(1.0, Math.max(0.0, norm));
      } else {
        norm = 0.4 + (1.0 - u) * 0.4 + swirl2 + curl;
        norm = Math.min(1.0, Math.max(0.0, norm));
      }

      let r = 0, g = 0, b = 0;
      if (isTemp) {
        if (norm < 0.2) {
          const t = norm / 0.2;
          r = Math.round(30 + t * 20);
          g = Math.round(20 + t * 60);
          b = Math.round(120 + t * 135);
        } else if (norm < 0.45) {
          const t = (norm - 0.2) / 0.25;
          r = Math.round(50 - t * 40);
          g = Math.round(80 + t * 130);
          b = Math.round(255 - t * 30);
        } else if (norm < 0.7) {
          const t = (norm - 0.45) / 0.25;
          r = Math.round(10 + t * 240);
          g = Math.round(210 + t * 35);
          b = Math.round(225 - t * 200);
        } else if (norm < 0.88) {
          const t = (norm - 0.7) / 0.18;
          r = Math.round(250 + t * 5);
          g = Math.round(245 - t * 120);
          b = Math.round(25 - t * 15);
        } else {
          const t = (norm - 0.88) / 0.12;
          r = Math.round(255 - t * 40);
          g = Math.round(125 - t * 90);
          b = Math.round(10 + t * 20);
        }
      } else {
        if (norm < 0.25) {
          const t = norm / 0.25;
          r = Math.round(40 + t * 20);
          g = Math.round(200 - t * 40);
          b = Math.round(220 + t * 35);
        } else if (norm < 0.5) {
          const t = (norm - 0.25) / 0.25;
          r = Math.round(60 - t * 40);
          g = Math.round(160 - t * 60);
          b = Math.round(255);
        } else if (norm < 0.75) {
          const t = (norm - 0.5) / 0.25;
          r = Math.round(20 + t * 110);
          g = Math.round(100 - t * 60);
          b = Math.round(255 - t * 25);
        } else {
          const t = (norm - 0.75) / 0.25;
          r = Math.round(130 + t * 65);
          g = Math.round(40 - t * 20);
          b = Math.round(230 - t * 60);
        }
      }

      const idx = (y * width + x) * 4;
      data[idx] = r;
      data[idx + 1] = g;
      data[idx + 2] = b;
      data[idx + 3] = 230;
    }
  }

  ctx.putImageData(imgData, 0, 0);

  // Overlay delicate scientific contour isolines
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.25)';
  ctx.lineWidth = 1;
  for (let i = 1; i <= 6; i++) {
    ctx.beginPath();
    const yLine = (height / 7) * i;
    ctx.moveTo(0, yLine);
    for (let x = 0; x <= width; x += 16) {
      const offset = Math.sin(x * 0.03 + i) * 14;
      ctx.lineTo(x, yLine + offset);
    }
    ctx.stroke();
  }

  return canvas;
}
