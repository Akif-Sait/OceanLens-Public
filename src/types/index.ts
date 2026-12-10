export type BasemapId =
  | 'esri-satellite'
  | 'eox-sentinel2'
  | 'nasa-gibs-truecolor'
  | 'nasa-blue-marble'
  | 'nasa-black-marble'
  | 'gebco-bathymetry'
  | 'carto-voyager'
  | 'carto-dark';

export interface BasemapOption {
  id: BasemapId;
  name: string;
  category: 'Satellite' | 'Scientific' | 'Cartographic';
  description: string;
  attribution: string;
  thumbnail: string;
  hasTimeSlider?: boolean;
}

export interface OverlayOptions {
  labels: boolean;
  borders: boolean;
  terrain3D: boolean;
  nightLights: boolean;
  atmosphere: boolean;
  sunLighting: boolean;
  graticule: boolean;
}

export interface Coordinates {
  latitude: number;
  longitude: number;
  altitude?: number;
}

export interface OceanSample {
  latitude: number;
  longitude: number;
  depthMeters: number;
  isOcean: boolean;
  zoneName: string;
  temperatureC: number;
  salinityPsu: number;
  shelfSlopePercent: number;
  seaName: string;
}

export interface VoyagerTour {
  id: string;
  title: string;
  subtitle: string;
  description: string;
  category: string;
  thumbnail: string;
  camera: {
    longitude: number;
    latitude: number;
    height: number;
    heading: number; // degrees
    pitch: number;   // degrees
    roll?: number;
  };
  keyFacts: { label: string; value: string }[];
}

export interface Placemark {
  id: string;
  name: string;
  description: string;
  latitude: number;
  longitude: number;
  createdAt: number;
  category: 'mooring' | 'buoy' | 'trench' | 'reef' | 'custom';
}

export type ActiveDrawer = 'none' | 'search' | 'voyager' | 'layers' | 'ocean' | 'measure' | 'placemarks';

export type OceanCutawayRegion =
  | 'indian-ocean'
  | 'bay-of-bengal'
  | 'arabian-sea'
  | 'mariana'
  | 'sunda'
  | 'atlantic';

export interface OceanCutawayConfig {
  enabled: boolean;
  region: OceanCutawayRegion;
  variable: 'temperature' | 'salinity';
  displayMode: 'volume' | 'slice' | 'isosurface';
  depthSliceM: number;
  volumeOpacity: number; // 0.0 to 1.0
  verticalExaggeration: number; // e.g. 50
  showCurrents: boolean;
  showArgo: boolean;
  showBathymetry: boolean;
  activeArgoFloatId?: string | null;
  timelineDate: string;
  isPlaying: boolean;
}

export interface GlobalOceanConfig {
  waterTranslucency: number; // 0.0 (fully drained, reveals seafloor bedrock) to 1.0 (opaque)
  enableBathymetryRelief: boolean;
}

export type ActiveAppMode = 'explore' | 'compare' | 'simulate' | 'disaster' | 'model-lab' | 'data';

export type HardwareProfile = 'eco' | 'balanced' | 'ultra';

export type DepthLevel = 0 | 250 | 500 | 1000 | 2000;

export type SimulationExperimentMode = 'compare-two' | 'single-depth' | 'all-depths';

export type SimulationSolver = 'RK2' | 'RK4';

export type SimulationDevice = 'gpu' | 'cpu' | 'worker';

export interface SimulationConfig {
  enabled: boolean;
  releaseLat: number;
  releaseLon: number;
  releaseRadiusKm: number;
  experiment: SimulationExperimentMode;
  particles: number; // e.g. 1000 to 10000
  particleSize: number; // rendered pixel radius
  durationHours: number; // e.g. 24, 48, 168
  diffusivity: number; // m^2/s
  seed: number;
  solver: SimulationSolver;
  computeDevice: SimulationDevice;
  selectedDepths: DepthLevel[];
  searchRadiusKm: number; // e.g. 5000 to 5500 km
  isPlaying: boolean;
  currentTimeHour: number; // 0 to durationHours
  playbackSpeed: number; // 1x, 2x, 5x
}

export interface InSituStationEvidence {
  id: string;
  name: string;
  category: 'argo' | 'mooring' | 'dart' | 'glider';
  lat: number;
  lon: number;
  distanceKm: number;
  temperatureC: number;
  salinityPsu: number;
  densityKgM3: number;
  coriolisF: number;
  geostrophicCurrentU: number; // m/s eastward
  geostrophicCurrentV: number; // m/s northward
  recordedAt: string;
}

export interface InSituEvidenceSummary {
  centerLat: number;
  centerLon: number;
  radiusKm: number;
  totalStations: number;
  argoCount: number;
  mooringCount: number;
  gliderCount: number;
  stations: InSituStationEvidence[];
  meanSurfaceTempC: number;
  meanSalinityPsu: number;
  meanDensityKgM3: number;
  dominantGeostrophicHeadingDeg: number;
  dominantGeostrophicSpeedMs: number;
}

export interface ParticleTrajectoryPoint {
  lat: number;
  lon: number;
  depthM: DepthLevel;
  timeHour: number;
  speedMs: number;
}

export interface ParticleTrajectory {
  id: number;
  depthM: DepthLevel;
  points: ParticleTrajectoryPoint[];
  status: 'active' | 'beached' | 'exited' | 'invalid';
}

export interface VectorArrow {
  lat: number;
  lon: number;
  depthM: DepthLevel;
  u: number;
  v: number;
  headingDeg: number;
  speedMs: number;
}

export interface SimulationResult {
  runId: string;
  executedAt: string;
  measuredRuntimeMs: number;
  activeCount: number;
  beachedCount: number;
  exitedCount: number;
  invalidCount: number;
  totalParticles: number;
  trajectories: ParticleTrajectory[];
  vectorArrows: VectorArrow[];
  evidence: InSituEvidenceSummary;
}
