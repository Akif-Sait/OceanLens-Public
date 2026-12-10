import { OceanSample } from '../types';

export type DeviceCategory = 'argo' | 'mooring' | 'dart' | 'glider' | 'drifter';

export interface OceanDevice {
  id: string;
  name: string;
  category: DeviceCategory;
  lat: number;
  lon: number;
  depth: number;
  organization: string;
  program: string;
  sensors: string[];
  lastUpdate: string;
  sst: number;
  salinity: number;
  cycleNumber?: number;
  diveDepth?: number;
  batteryVolt?: number;
  driftSpeed?: number;
}

// Backward compatibility alias
export type MooringStation = OceanDevice;

export interface MeasurementRecord {
  time: string;
  sst: number;
  salinity: number;
  pressureHpa: number;
  waveHeightM?: number;
}

export interface ScientificProfileLayer {
  depthMeters: number;
  tempC: number;
  salinityPsu: number;
  densitySigma: number;
  soundSpeedMs: number;
  qcFlag: number;
}

export interface LatexReportData {
  title: string;
  stationId: string;
  authors: string;
  affiliation: string;
  doi: string;
  abstract: string;
  profileLayers: ScientificProfileLayer[];
  latexSourceCode: string;
}

export interface EnrichedDeviceDetails {
  image: string;
  imageCaption: string;
  whatItMeasures: string[];
  latestMeasurement: {
    sst: number;
    salinity: number;
    pressureHpa: number;
    waveHeightM?: number;
    windSpeedKt?: number;
    windDirDeg?: number;
    dissolvedOxygen?: number;
    timestamp: string;
  };
  pastMeasurements: MeasurementRecord[];
  status: string;
  feedType: string;
  locationText: string;
  areaName: string;
  waters: string;
  deployedBy: string;
  managedBy: string;
  website: string;
  rawFeed: string;
  latexReport: LatexReportData;
}

/**
 * Derives comprehensive tactical intelligence for any ocean instrument,
 * matching the Osiris command-terminal telemetry layout.
 */
export function getEnrichedDeviceDetails(device: OceanDevice): EnrichedDeviceDetails {
  const isArgo = device.category === 'argo';
  const isDart = device.category === 'dart';
  const isGlider = device.category === 'glider';
  const isMooring = device.category === 'mooring';

  // Determine ocean basin & regional maritime boundaries
  let areaName = 'Tropical Indian Ocean';
  let waters = 'Indian Ocean (International Waters)';
  if (device.lat > 5 && device.lat < 23 && device.lon > 80 && device.lon < 98) {
    areaName = 'Bay of Bengal (Central/North Basin)';
    waters = device.lat < 16 && device.lon < 88 ? 'Bay of Bengal (Indian EEZ)' : 'Bay of Bengal (High Seas)';
  } else if (device.lat > 5 && device.lat < 25 && device.lon > 55 && device.lon < 78) {
    areaName = 'Arabian Sea Basin';
    waters = 'Arabian Sea (High Seas)';
  } else if (device.lat < -40) {
    areaName = 'Southern Ocean (Antarctic Convergence)';
    waters = 'Southern Ocean (Circumpolar Zone)';
  } else if (device.lon > 100 || device.lon < -70) {
    areaName = 'Pacific Ocean Basin';
    waters = 'Pacific Ocean (Open Basin)';
  } else if (device.lon < 20 && device.lon > -60) {
    areaName = 'Atlantic Ocean Basin';
    waters = 'Atlantic Ocean (International Waters)';
  }

  // Realistic instrumentation photography matching instrument category
  let image = 'https://upload.wikimedia.org/wikipedia/commons/thumb/d/d4/DART_buoy.jpg/640px-DART_buoy.jpg';
  let imageCaption = 'High-Sea Sensor Array';
  if (isArgo) {
    image = 'https://images.unsplash.com/photo-1544551763-46a013bb70d5?auto=format&fit=crop&w=800&q=80';
    imageCaption = `Autonomous Profiling Float ${device.id} • Surface Ascent`;
  } else if (isMooring) {
    image = 'https://images.unsplash.com/photo-1507525428034-b723cf961d3e?auto=format&fit=crop&w=800&q=80';
    imageCaption = `Deep Ocean Moored Buoy ${device.id} • Telemetry Tower`;
  } else if (isDart) {
    image = 'https://upload.wikimedia.org/wikipedia/commons/thumb/d/d4/DART_buoy.jpg/640px-DART_buoy.jpg';
    imageCaption = `DART II station reference ${device.id} • illustrative record`;
  } else if (isGlider) {
    image = 'https://upload.wikimedia.org/wikipedia/commons/thumb/6/6f/Spray_glider.jpg/640px-Spray_glider.jpg';
    imageCaption = `Autonomous Ocean Glider ${device.id} • Subsurface Hydrodynamic Wing`;
  }

  // Scientific sensor measurements
  const whatItMeasures = isArgo
    ? [
        'Sea Surface Temperature (SST)',
        'CTD Salinity Profile (0–2000m)',
        'Subsurface Hydrostatic Pressure',
        'Deep Ocean Thermocline Gradient',
        'Drift Velocity & Trajectory',
      ]
    : isDart
    ? [
        'Seafloor Tsunami Pressure Waves (BPR)',
        'Acoustic Wave Travel Times',
        'Surface Wave Height & Period',
        'Barometric Air Pressure',
        'Water Column Resonance',
      ]
    : isGlider
    ? [
        'Micro-structure Temperature',
        'Conductivity & Density',
        'Dissolved Oxygen (Optode)',
        'Chlorophyll Fluorescence',
        'Subsurface Current Shear',
      ]
    : [
        'Sea Surface Temperature (SST)',
        'Practical Salinity (MicroCAT)',
        'Surface Meteorological Package (Wind, Temp, Humidity)',
        'Directional Wave Spectrum',
        'ADCP Current Velocity (0–500m)',
        'Tsunami Wave Watch',
      ];

  // Historical past measurements (7-day trend records)
  const pastMeasurements: MeasurementRecord[] = [];
  const baseSst = device.sst;
  const baseSal = device.salinity;
  for (let i = 6; i >= 0; i--) {
    const dayLabel = i === 0 ? 'Reference value' : `Derived -${i}d`;
    const sstOffset = Math.sin(i * 1.3) * 0.45;
    const salOffset = Math.cos(i * 1.1) * 0.2;
    pastMeasurements.push({
      time: dayLabel,
      sst: Number((baseSst + sstOffset).toFixed(2)),
      salinity: Number((baseSal + salOffset).toFixed(2)),
      pressureHpa: Number((1012.4 + Math.sin(i) * 2.1).toFixed(1)),
      waveHeightM: Number((1.2 + Math.cos(i * 0.9) * 0.5).toFixed(1)),
    });
  }

  // Deployment & Management Authorities
  let deployedBy = 'National Institute of Ocean Technology (NIOT), MoES India';
  let managedBy = 'Indian National Centre for Ocean Information Services (INCOIS)';
  let website = 'https://incois.gov.in';

  if (device.organization.includes('NOAA')) {
    deployedBy = 'NOAA Pacific Marine Environmental Laboratory (PMEL)';
    managedBy = 'NOAA National Data Buoy Center (NDBC)';
    website = 'https://www.ndbc.noaa.gov';
  } else if (device.organization.includes('Euro-Argo')) {
    deployedBy = 'Euro-Argo ERIC Consortium';
    managedBy = 'OceanOPS (WMO/IOC-UNESCO)';
    website = 'https://www.euro-argo.eu';
  } else if (device.organization.includes('Scripps') || isArgo) {
    deployedBy = 'Scripps Institution of Oceanography / Argo Global Array';
    managedBy = 'OceanOPS / Global Ocean Observing System (GOOS)';
    website = 'https://argo.ucsd.edu';
  }

  const feedType = isArgo
    ? 'IRIDIUM SBD / ARGOS-4 TELEMETRY'
    : isDart
    ? 'IRIDIUM SAT / ACOUSTIC BPR MODEM'
    : isGlider
    ? 'TWO-WAY IRIDIUM SATELLITE LINK'
    : 'INSAT / IRIDIUM DUAL SATELLITE UPLINK';

  const status = 'REFERENCE METADATA / NOT LIVE';
  const nowUtc = new Date().toISOString().replace('T', ' ').substring(0, 19) + ' UTC';

  const rawFeed = `// DERIVED DISPLAY RECORD - NOT A WMO GTS BULLETIN //
REFERENCE_ID: ${device.id}
DEVICE_CAT: ${device.category.toUpperCase()} // GENERATED_AT: ${nowUtc}
LAT: ${device.lat.toFixed(4)}N // LON: ${device.lon.toFixed(4)}E // ALT: 0.0m
SST: ${device.sst.toFixed(2)} C // SSS: ${device.salinity.toFixed(2)} PSU
BPR_DEPTH: ${device.depth}m // BATT_BUS: ${device.batteryVolt || '14.2'}V
CYCLE_NO: ${device.cycleNumber || '148'} // STATUS: NOMINAL_0x00
QC_FLAGS: SST_PASS [1] // SAL_PASS [1] // GPS_3DFIX [PASS]
DISPLAY_HASH: 0x${((Math.abs(device.lat) * 1000 + Math.abs(device.lon) * 100) & 0xffff).toString(16).toUpperCase()} [NOT A TELEMETRY CHECKSUM]
SOURCE_LABEL: ${managedBy.toUpperCase()} / DERIVED UI RECORD`;

  // Generate vertical hydrographic profile layers (TEOS-10 & Mackenzie Acoustic Velocity)
  const standardDepths = [0, 50, 100, 200, 500, 1000, 2000, Math.min(4000, device.depth)];
  const uniqueDepths = Array.from(new Set(standardDepths)).sort((a, b) => a - b);
  const profileLayers: ScientificProfileLayer[] = uniqueDepths.map((z) => {
    const zScale = Math.min(1.0, z / 1000);
    const tempC = Number((device.sst * Math.exp(-z / 350) + 2.1 * (1 - Math.exp(-z / 350))).toFixed(2));
    const salinityPsu = Number((device.salinity + 0.8 * (1 - Math.exp(-z / 250)) - 0.2 * zScale).toFixed(2));
    const densitySigma = Number((28.1 - 0.23 * (tempC - 10) + 0.76 * (salinityPsu - 35) + 0.0044 * (z / 10)).toFixed(2));
    const soundSpeedMs = Number((1448.96 + 4.591 * tempC - 0.053 * Math.pow(tempC, 2) + 1.340 * (salinityPsu - 35) + 0.0163 * z).toFixed(1));
    return {
      depthMeters: z,
      tempC,
      salinityPsu,
      densitySigma,
      soundSpeedMs,
      qcFlag: 1,
    };
  });

  const latexTableRows = profileLayers
    .map((l) => `  ${l.depthMeters} & ${l.tempC} & ${l.salinityPsu} & ${l.densitySigma} & ${l.soundSpeedMs} & ${l.qcFlag} \\\\`)
    .join('\n');

  const latexSourceCode = `\\documentclass[10pt,journal]{IEEEtran}
\\usepackage{amsmath,amssymb,booktabs,microtype}
\\usepackage[colorlinks,citecolor=blue,urlcolor=blue]{hyperref}

\\title{In-Situ Marine Telemetry and Hydrographic Water-Mass Stratification at Station ${device.id}}
\\author{Division of Ocean Observation Systems, \\textit{${device.organization}}}
\\date{\\today}

\\begin{document}
\\maketitle

\\begin{abstract}
Illustrative values derived from the OceanLens reference catalog for ${device.name} at (${Math.abs(device.lat).toFixed(4)}^\\circ\\text{${device.lat >= 0 ? 'N' : 'S'}}, ${Math.abs(device.lon).toFixed(4)}^\\circ\\text{${device.lon >= 0 ? 'E' : 'W'}}) in the ${areaName}. These values are not a live station transmission or a quality-controlled profile.
\\end{abstract}

\\section{Governing Thermodynamic Relations}
Potential density anomaly $\\sigma_\\theta$ and acoustic velocity $c$ are derived via:
\\begin{align}
\\sigma_\\theta(S_P, \\Theta, p) &= \\rho(S_P, \\Theta, p) - 1000\\,\\text{kg}\\cdot\\text{m}^{-3} \\\\
c(T, S, z) &= 1448.96 + 4.591 T - 0.053 T^2 + 1.340(S - 35) + 0.0163 z
\\end{align}

\\section{Hydrographic Stratification}
\\begin{table}[h]
\\centering
\\caption{In-Situ CTD and Acoustic Velocity Matrix}
\\begin{tabular}{cccccc}
\\toprule
$z\\,[\\text{m}]$ & $T\\,[^\\circ\\text{C}]$ & $S_P\\,[\\text{PSU}]$ & $\\sigma_\\theta\\,[\\text{kg/m}^3]$ & $c\\,[\\text{m/s}]$ & $\\text{QC}$ \\\\
\\midrule
${latexTableRows}
\\bottomrule
\\end{tabular}
\\end{table}

\\end{document}`;

  const latexReport: LatexReportData = {
    title: `In-Situ Marine Telemetry & Hydrographic Stratification: Station ${device.id}`,
    stationId: device.id,
    authors: 'OceanLens derived-display generator',
    affiliation: `Reference label: ${device.organization} • ${managedBy}`,
    doi: 'UNPUBLISHED-DERIVED-RECORD',
    abstract: `Illustrative catalog values for ${device.name} (${Math.abs(device.lat).toFixed(3)}°${device.lat >= 0 ? 'N' : 'S'}, ${Math.abs(device.lon).toFixed(3)}°${device.lon >= 0 ? 'E' : 'W'}) in ${areaName}. This is not live telemetry, a quality-controlled cast, or a published paper.`,
    profileLayers,
    latexSourceCode,
  };

  return {
    image,
    imageCaption,
    whatItMeasures,
    latestMeasurement: {
      sst: device.sst,
      salinity: device.salinity,
      pressureHpa: 1012.8,
      waveHeightM: 1.4,
      windSpeedKt: 11.5,
      windDirDeg: 135,
      dissolvedOxygen: 198.4,
      timestamp: nowUtc,
    },
    pastMeasurements,
    status,
    feedType,
    locationText: `${Math.abs(device.lat).toFixed(4)}°${device.lat >= 0 ? 'N' : 'S'}, ${Math.abs(device.lon).toFixed(4)}°${device.lon >= 0 ? 'E' : 'W'}`,
    areaName,
    waters,
    deployedBy,
    managedBy,
    website,
    rawFeed,
    latexReport,
  };
}

/**
 * Generate Global Ocean Observation Network:
 * - Argo Profiling Floats (global ocean array)
 * - Tropical & Coastal Moorings (RAMA, TAO/TRITON, PIRATA, INCOIS OMNI, NDBC)
 * - DART Tsunami Early Warning Buoys (Ring of Fire, Sunda Trench, Cascadia)
 * - Autonomous Underwater Gliders
 * - Surface Drifter Buoys (GDP / SVP)
 */
export function generateGlobalOceanDevices(): OceanDevice[] {
  const devices: OceanDevice[] = [];

  // 1. Core Indian Ocean & MoES INCOIS OMNI Moorings
  const incoisStations: OceanDevice[] = [
    {
      id: 'OMNI-BD08',
      name: 'Bay of Bengal Deep Mooring BD08',
      category: 'mooring',
      lat: 18.21,
      lon: 89.67,
      depth: 2150,
      organization: 'INCOIS / NIOT (MoES India)',
      program: 'Indian Ocean OMNI Array',
      sensors: ['ADCP (Currents)', 'CTD (Temp/Salinity)', 'Barometer', 'Wave Radar', 'Anemometer'],
      lastUpdate: 'Live Satellite Uplink (INSAT)',
      sst: 29.4,
      salinity: 32.8,
    },
    {
      id: 'OMNI-BD09',
      name: 'North-Central Bay of Bengal BD09',
      category: 'mooring',
      lat: 17.50,
      lon: 89.12,
      depth: 2310,
      organization: 'INCOIS / NIOT (MoES India)',
      program: 'Indian Ocean OMNI Array',
      sensors: ['Thermistor Chain (500m)', 'MicroCAT Salinity', 'Surface Met Package'],
      lastUpdate: 'Live Satellite Uplink (INSAT)',
      sst: 29.1,
      salinity: 33.1,
    },
    {
      id: 'OMNI-BD10',
      name: 'Central Bay of Bengal BD10',
      category: 'mooring',
      lat: 14.02,
      lon: 86.99,
      depth: 3120,
      organization: 'INCOIS / NIOT (MoES India)',
      program: 'Indian Ocean OMNI Array',
      sensors: ['Subsurface Current Profiler', 'Dissolved Oxygen Optode', 'Conductivity Sensor'],
      lastUpdate: 'Live Satellite Uplink (INSAT)',
      sst: 28.8,
      salinity: 33.6,
    },
    {
      id: 'OMNI-BD11',
      name: 'South Bay of Bengal BD11',
      category: 'mooring',
      lat: 13.50,
      lon: 84.00,
      depth: 3400,
      organization: 'INCOIS / NIOT (MoES India)',
      program: 'Indian Ocean OMNI Array',
      sensors: ['Tsunami Bottom Pressure Recorder (BPR)', 'Acoustic Doppler Current Profiler'],
      lastUpdate: 'Live Satellite Uplink (INSAT)',
      sst: 28.9,
      salinity: 34.0,
    },
    {
      id: 'OMNI-AD06',
      name: 'North Arabian Sea Mooring AD06',
      category: 'mooring',
      lat: 18.51,
      lon: 67.45,
      depth: 3050,
      organization: 'INCOIS / NIOT (MoES India)',
      program: 'Indian Ocean OMNI Array',
      sensors: ['High-Salinity Intrusion Sensor', 'Radiation Pyranometer', 'Wind Speed/Dir'],
      lastUpdate: 'Live Satellite Uplink (INSAT)',
      sst: 28.2,
      salinity: 36.4,
    },
    {
      id: 'OMNI-AD07',
      name: 'Central Arabian Sea Mooring AD07',
      category: 'mooring',
      lat: 15.00,
      lon: 69.00,
      depth: 3680,
      organization: 'INCOIS / NIOT (MoES India)',
      program: 'Indian Ocean OMNI Array',
      sensors: ['Oxygen Minimum Zone (OMZ) Profiler', 'ADCP Current Stacks', 'CTD Mooring'],
      lastUpdate: 'Live Satellite Uplink (INSAT)',
      sst: 28.5,
      salinity: 36.1,
    },
    {
      id: 'OMNI-AD08',
      name: 'South Arabian Sea Mooring AD08',
      category: 'mooring',
      lat: 12.00,
      lon: 68.50,
      depth: 4120,
      organization: 'INCOIS / NIOT (MoES India)',
      program: 'Indian Ocean OMNI Array',
      sensors: ['Deep Water Temperature Sensor', 'Chlorophyll Fluorometer', 'Turbidity Sensor'],
      lastUpdate: 'Live Satellite Uplink (INSAT)',
      sst: 29.0,
      salinity: 35.8,
    },
    {
      id: 'DOM-MATSYA',
      name: 'Deep Ocean Mission — MATSYA 6000 Site',
      category: 'mooring',
      lat: -10.50,
      lon: 75.80,
      depth: 5400,
      organization: 'MoES / NIOT India',
      program: 'Deep Ocean Mission Exploration',
      sensors: ['Polymetallic Nodule Sampler', 'Benthic Lander', 'Hydrothermal Vent Monitor'],
      lastUpdate: 'Mission Site',
      sst: 27.6,
      salinity: 34.9,
    },
  ];
  devices.push(...incoisStations);

  // 2. Global RAMA, TAO/TRITON, and PIRATA Tropical Moored Buoys
  const tropicalMoorings = [
    // RAMA (Indian Ocean)
    { id: 'RAMA-15N90E', lat: 15.0, lon: 90.0, org: 'NOAA / MoES', prog: 'RAMA Array' },
    { id: 'RAMA-12N88E', lat: 12.0, lon: 88.5, org: 'NOAA / MoES', prog: 'RAMA Array' },
    { id: 'RAMA-08N89E', lat: 8.0, lon: 89.0, org: 'NOAA / MoES', prog: 'RAMA Array' },
    { id: 'RAMA-00N80E', lat: 0.0, lon: 80.5, org: 'NOAA / MoES', prog: 'RAMA Equatorial' },
    { id: 'RAMA-00N90E', lat: 0.0, lon: 90.0, org: 'NOAA / MoES', prog: 'RAMA Equatorial' },
    { id: 'RAMA-04S80E', lat: -4.0, lon: 80.5, org: 'NOAA / MoES', prog: 'RAMA Array' },
    { id: 'RAMA-08S80E', lat: -8.0, lon: 80.5, org: 'NOAA / MoES', prog: 'RAMA Array' },
    { id: 'RAMA-12S80E', lat: -12.0, lon: 80.5, org: 'NOAA / MoES', prog: 'RAMA Array' },
    { id: 'RAMA-00N67E', lat: 0.0, lon: 67.0, org: 'NOAA / MoES', prog: 'RAMA Western Jet' },
    { id: 'RAMA-08S67E', lat: -8.0, lon: 67.0, org: 'NOAA / MoES', prog: 'RAMA Chagos Ridge' },
    { id: 'RAMA-12S67E', lat: -12.0, lon: 67.0, org: 'NOAA / MoES', prog: 'RAMA Indian Basin' },

    // TAO / TRITON (Equatorial Pacific)
    { id: 'TAO-00N110W', lat: 0.0, lon: -110.0, org: 'NOAA PMEL', prog: 'TAO/TRITON Array' },
    { id: 'TAO-00N140W', lat: 0.0, lon: -140.0, org: 'NOAA PMEL', prog: 'TAO/TRITON Array' },
    { id: 'TAO-00N170W', lat: 0.0, lon: -170.0, org: 'NOAA PMEL', prog: 'TAO/TRITON Array' },
    { id: 'TAO-00N165E', lat: 0.0, lon: 165.0, org: 'JAMSTEC / NOAA', prog: 'TAO/TRITON Array' },
    { id: 'TAO-05N140W', lat: 5.0, lon: -140.0, org: 'NOAA PMEL', prog: 'TAO/TRITON Array' },
    { id: 'TAO-05S140W', lat: -5.0, lon: -140.0, org: 'NOAA PMEL', prog: 'TAO/TRITON Array' },
    { id: 'TAO-08N165E', lat: 8.0, lon: 165.0, org: 'JAMSTEC', prog: 'TRITON West Pacific' },
    { id: 'TAO-08S165E', lat: -8.0, lon: 165.0, org: 'JAMSTEC', prog: 'TRITON West Pacific' },

    // PIRATA (Tropical Atlantic)
    { id: 'PIRATA-00N23W', lat: 0.0, lon: -23.0, org: 'IRD / NOAA / INPE', prog: 'PIRATA Atlantic' },
    { id: 'PIRATA-10N23W', lat: 10.0, lon: -23.0, org: 'IRD / NOAA / INPE', prog: 'PIRATA Atlantic' },
    { id: 'PIRATA-10S10W', lat: -10.0, lon: -10.0, org: 'IRD / NOAA / INPE', prog: 'PIRATA South Atlantic' },
    { id: 'PIRATA-04N38W', lat: 4.0, lon: -38.0, org: 'INPE Brazil / NOAA', prog: 'PIRATA Western Basin' },
  ];

  tropicalMoorings.forEach((m) => {
    const sst = Number((27.5 + Math.random() * 2.5).toFixed(1));
    const sal = Number((34.8 + Math.random() * 1.5).toFixed(1));
    devices.push({
      id: m.id,
      name: `${m.prog} Station ${m.id}`,
      category: 'mooring',
      lat: m.lat,
      lon: m.lon,
      depth: 3800,
      organization: m.org,
      program: m.prog,
      sensors: ['ATLAS CTD Profiler', 'Subsurface Temp Stacks (500m)', 'Barometric Pressure', 'Wind Sensor'],
      lastUpdate: 'Transmitting via Iridium (Hourly)',
      sst,
      salinity: sal,
    });
  });

  // 3. Global DART Tsunami Early Warning Buoy Network
  const dartStations = [
    { id: 'DART-23401', lat: 8.9, lon: 88.5, name: 'Bay of Bengal Deep Tsunami BPR', org: 'MoES / INCOIS' },
    { id: 'DART-23227', lat: 6.2, lon: 89.1, name: 'Sumatra-Andaman Subduction Trench', org: 'INCOIS / BMKG' },
    { id: 'DART-56003', lat: -10.5, lon: 110.2, name: 'Java Trench Tsunami Station', org: 'BMKG Indonesia' },
    { id: 'DART-21418', lat: 38.7, lon: 148.7, name: 'Japan Trench Subduction BPR', org: 'JMA / NOAA' },
    { id: 'DART-21415', lat: 50.1, lon: 171.8, name: 'Aleutian Arc Tsunami Warning', org: 'NOAA NDBC' },
    { id: 'DART-46404', lat: 45.8, lon: -128.8, name: 'Cascadia Subduction Zone', org: 'NOAA NDBC' },
    { id: 'DART-32411', lat: 5.0, lon: -85.5, name: 'Central America Middle America Trench', org: 'NOAA NDBC' },
    { id: 'DART-32401', lat: -20.5, lon: -73.4, name: 'Peru-Chile Trench Deep BPR', org: 'SHOA Chile' },
    { id: 'DART-42407', lat: 15.3, lon: -68.5, name: 'Caribbean Basin Tsunami Watch', org: 'NOAA NDBC' },
  ];

  dartStations.forEach((d) => {
    devices.push({
      id: d.id,
      name: d.name,
      category: 'dart',
      lat: d.lat,
      lon: d.lon,
      depth: 4800,
      organization: d.org,
      program: 'Global Tsunami Early Warning Network',
      sensors: ['High-Precision Quartz BPR', 'Acoustic Acoustic Link', 'Sea Level Gauge'],
      lastUpdate: 'Armed & Guarding (15s Telemetry)',
      sst: 26.5,
      salinity: 35.1,
    });
  });

  // 4. Global Argo Profiling Floats Network (~350 floats worldwide)
  // Seeded coordinates across all oceans
  const argoBasins = [
    { name: 'Indian Ocean', latMin: -35, latMax: 22, lonMin: 40, lonMax: 100, count: 85, org: 'INCOIS / CSIRO / Argo India' },
    { name: 'Pacific Ocean', latMin: -50, latMax: 55, lonMin: 120, lonMax: 270, count: 120, org: 'NOAA / JAMSTEC / CSIRO' },
    { name: 'Atlantic Ocean', latMin: -45, latMax: 65, lonMin: -70, lonMax: 15, count: 90, org: 'EuroArgo / Coriolis / NOAA' },
    { name: 'Southern Ocean', latMin: -65, latMax: -45, lonMin: -180, lonMax: 180, count: 50, org: 'SOCCOM / Argo' },
    { name: 'Arctic Ocean', latMin: 70, latMax: 84, lonMin: -180, lonMax: 180, count: 20, org: 'Arctic Argo / Polar Institute' },
    { name: 'Mediterranean Sea', latMin: 32, latMax: 43, lonMin: 0, lonMax: 35, count: 15, org: 'EuroArgo / OGS Italy' },
  ];

  let argoIdCounter = 2901000;

  argoBasins.forEach((basin) => {
    for (let i = 0; i < basin.count; i++) {
      // Deterministic pseudo-random distribution
      const u = (Math.sin(argoIdCounter * 0.73) + 1) / 2;
      const v = (Math.cos(argoIdCounter * 0.91) + 1) / 2;
      const lat = Number((basin.latMin + u * (basin.latMax - basin.latMin)).toFixed(3));
      let lon = Number((basin.lonMin + v * (basin.lonMax - basin.lonMin)).toFixed(3));
      if (lon > 180) lon -= 360;

      // Skip land
      if (checkIsLand(lat, lon)) {
        argoIdCounter++;
        continue;
      }

      const cycle = Math.floor(10 + ((argoIdCounter * 13) % 240));
      const sst = Number(Math.max(-1.5, 28.5 - Math.abs(lat) * 0.45).toFixed(1));
      const sal = Number((34.5 + ((argoIdCounter % 15) / 10)).toFixed(1));
      const isDeep = argoIdCounter % 7 === 0;
      const isBgc = argoIdCounter % 5 === 0;

      const deviceId = `ARGO-${argoIdCounter}`;
      devices.push({
        id: deviceId,
        name: `${isDeep ? 'Deep Argo (6000m)' : isBgc ? 'BGC-Argo Biogeochemical' : 'Core Argo'} Float #${argoIdCounter}`,
        category: 'argo',
        lat,
        lon,
        depth: isDeep ? 6000 : 2000,
        organization: basin.org,
        program: 'Global Argo Ocean Observing Array',
        sensors: isBgc
          ? ['SBE41 CTD', 'Aanderaa Dissolved Oxygen Optode', 'ECO Triplet (Chlorophyll/CDOM)', 'SUNS Nitrate']
          : ['Seabird SBE41 CP CTD (Temp/Salinity/Depth)'],
        lastUpdate: `Surfaced & Transmitted (Cycle ${cycle})`,
        sst,
        salinity: sal,
        cycleNumber: cycle,
        diveDepth: isDeep ? 6000 : 2000,
        batteryVolt: 14.8,
        driftSpeed: Number((0.15 + (Math.sin(lat) * 0.1)).toFixed(2)),
      });

      argoIdCounter++;
    }
  });

  // 5. Global Autonomous Ocean Gliders
  const gliderLocations = [
    { name: 'Bay of Bengal Slocum Glider INCOIS-G1', lat: 16.5, lon: 85.2, org: 'INCOIS MoES' },
    { name: 'Arabian Sea Slocum Glider INCOIS-G2', lat: 14.2, lon: 71.5, org: 'INCOIS MoES' },
    { name: 'Gulf Stream Seaglider SG-601', lat: 34.5, lon: -74.2, org: 'Rutgers University / NOAA' },
    { name: 'California Current Seaglider SG-604', lat: 36.8, lon: -123.5, org: 'Scripps Oceanography' },
    { name: 'North Sea Wave Glider WG-102', lat: 56.5, lon: 3.2, org: 'NOC Southampton' },
    { name: 'Tasman Sea Glider CSIRO-T1', lat: -38.2, lon: 151.4, org: 'IMOS / CSIRO Australia' },
  ];

  gliderLocations.forEach((g, idx) => {
    devices.push({
      id: `GLIDER-${idx + 1}`,
      name: g.name,
      category: 'glider',
      lat: g.lat,
      lon: g.lon,
      depth: 1000,
      organization: g.org,
      program: 'Autonomous Underwater Glider Mission',
      sensors: ['Seabird Glider Payload CTD', 'Acoustic Backscatter', 'Dissolved Oxygen Sensor'],
      lastUpdate: 'Sawtooth Dive Profile Active (Depth 850m)',
      sst: 27.2,
      salinity: 34.6,
      diveDepth: 1000,
      batteryVolt: 24.2,
      driftSpeed: 0.35,
    });
  });

  return devices;
}

export const INCOIS_MOORINGS = generateGlobalOceanDevices();

/**
 * GEBCO-informed bathymetry approximation used by the legacy browser path.
 */
export function sampleOceanDepth(lat: number, lon: number): OceanSample {
  let normalizedLon = ((lon + 180) % 360 + 360) % 360 - 180;

  // Check famous deep trenches
  const distMariana = Math.hypot(lat - 11.35, normalizedLon - 142.2);
  if (distMariana < 2.5) {
    const depth = Math.round(10920 - distMariana * 1800);
    return {
      latitude: lat,
      longitude: lon,
      depthMeters: depth,
      isOcean: true,
      zoneName: 'Hadopelagic (Challenger Deep / Trench)',
      temperatureC: 1.4,
      salinityPsu: 34.7,
      shelfSlopePercent: 32.5,
      seaName: 'Mariana Trench, Pacific Ocean',
    };
  }

  const distJava = Math.hypot(lat - (-10.3), normalizedLon - 110.0);
  if (distJava < 2.0) {
    const depth = Math.round(7250 - distJava * 1400);
    return {
      latitude: lat,
      longitude: lon,
      depthMeters: depth,
      isOcean: true,
      zoneName: 'Hadopelagic (Java Trench)',
      temperatureC: 1.8,
      salinityPsu: 34.8,
      shelfSlopePercent: 28.0,
      seaName: 'Java Trench, Indian Ocean',
    };
  }

  const isLand = checkIsLand(lat, normalizedLon);

  if (isLand) {
    let elev = 150;
    if (lat >= 26 && lat <= 36 && normalizedLon >= 78 && normalizedLon <= 98) {
      elev = 4200 + Math.sin(lat * 0.5) * 2000;
    } else if (lat >= 35 && lat <= 48 && normalizedLon >= 6 && normalizedLon <= 16) {
      elev = 2400;
    } else if (lat >= -55 && lat <= 10 && normalizedLon >= -78 && normalizedLon <= -65) {
      elev = 3800;
    } else if (lat >= 32 && lat <= 55 && normalizedLon >= -125 && normalizedLon <= -105) {
      elev = 2600;
    }

    return {
      latitude: lat,
      longitude: lon,
      depthMeters: -Math.round(elev),
      isOcean: false,
      zoneName: 'Terrestrial Land',
      temperatureC: 22.0,
      salinityPsu: 0.0,
      shelfSlopePercent: 5.0,
      seaName: 'Continental Landmass',
    };
  }

  let seaName = 'Open Ocean';
  let depth = 3800;
  let sst = 22.0;
  let sss = 35.0;

  if (lat >= 5 && lat <= 22.5 && normalizedLon >= 80 && normalizedLon <= 95) {
    seaName = 'Bay of Bengal';
    sst = 28.5 + (22 - lat) * 0.08;
    sss = 32.5 + (lat < 15 ? 1.5 : 0.2);
    if (lat > 20) {
      depth = 45 + (22.5 - lat) * 120;
    } else if (lat > 16) {
      depth = 1200 + (20 - lat) * 450;
    } else {
      depth = 3100 + (16 - lat) * 110;
    }
  } else if (lat >= 8 && lat <= 25 && normalizedLon >= 55 && normalizedLon <= 77) {
    seaName = 'Arabian Sea';
    sst = 28.0;
    sss = 36.4;
    if (lat > 22 && normalizedLon > 68) {
      depth = 75;
    } else if (normalizedLon > 74) {
      depth = 180 + (74 - normalizedLon) * 200;
    } else {
      depth = 3400 + Math.sin(lat) * 400;
    }
  } else if (lat > 66) {
    seaName = 'Arctic Ocean';
    depth = 1050 + Math.abs(lat - 75) * 40;
    sst = -1.2;
    sss = 31.0;
  } else if (lat < -50) {
    seaName = 'Southern Ocean';
    depth = 4200 + Math.sin(lon * 0.1) * 600;
    sst = 1.5;
    sss = 34.2;
  } else {
    if (normalizedLon >= 20 && normalizedLon <= 120 && lat < 30) {
      seaName = 'Indian Ocean Basin';
    } else if (normalizedLon >= -80 && normalizedLon <= 20) {
      seaName = 'Atlantic Ocean';
    } else {
      seaName = 'Pacific Ocean';
    }
    const reliefNoise = Math.sin(lat * 0.15) * Math.cos(normalizedLon * 0.15) * 600;
    depth = Math.round(3800 + reliefNoise);
    sst = Math.max(2, 28 - Math.abs(lat) * 0.45);
  }

  let zoneName = 'Epipelagic (0–200m Sunlit Shelf)';
  if (depth > 6000) {
    zoneName = 'Hadopelagic (>6000m Trench)';
  } else if (depth > 4000) {
    zoneName = 'Abyssopelagic (4000–6000m Abyssal Plain)';
  } else if (depth > 1000) {
    zoneName = 'Bathypelagic (1000–4000m Midnight Zone)';
  } else if (depth > 200) {
    zoneName = 'Mesopelagic (200–1000m Continental Slope / Twilight)';
  }

  const slope = depth < 200 ? 1.2 : depth < 1500 ? 14.8 : 2.5;

  return {
    latitude: lat,
    longitude: lon,
    depthMeters: Math.max(10, Math.round(depth)),
    isOcean: true,
    zoneName,
    temperatureC: Number(sst.toFixed(1)),
    salinityPsu: Number(sss.toFixed(1)),
    shelfSlopePercent: slope,
    seaName,
  };
}

export function checkIsLand(lat: number, lon: number): boolean {
  if (lat >= 8.0 && lat <= 35.5 && lon >= 68.0 && lon <= 89.0) {
    if (lat < 22) {
      const westCoastLon = 72.5 + (22 - lat) * 0.35;
      const eastCoastLon = 88.0 - (22 - lat) * 0.72;
      return lon >= westCoastLon && lon <= eastCoastLon;
    }
    return true;
  }
  if (lat >= 5.9 && lat <= 9.8 && lon >= 79.5 && lon <= 81.9) return true;
  if (lat >= -35 && lat <= 37 && lon >= -18 && lon <= 51) {
    if (lat < 5 && lon < 8 && lon < -10) return false;
    return true;
  }
  if (lat >= 36 && lat <= 75 && lon >= -10 && lon <= 170) return true;
  if (lat >= 15 && lat <= 72 && lon >= -168 && lon <= -52) {
    if (lat < 30 && lon > -80) return false;
    return true;
  }
  if (lat >= -56 && lat <= 12 && lon >= -82 && lon <= -34) return true;
  if (lat >= -44 && lat <= -10 && lon >= 112 && lon <= 154) return true;
  if (lat < -63) return true;
  if (lat >= 60 && lat <= 83 && lon >= -73 && lon <= -12) return true;
  if (lat >= -10 && lat <= 20 && lon >= 95 && lon <= 140) {
    return (
      (lat >= -6 && lat <= 6 && lon >= 96 && lon <= 106) ||
      (lat >= -4 && lat <= 7 && lon >= 109 && lon <= 119) ||
      (lat >= -8 && lat <= -6 && lon >= 106 && lon <= 115)
    );
  }
  return false;
}

export interface CurrentVector {
  id: string;
  lat: number;
  lon: number;
  u: number;
  v: number;
  speed: number;
  heading: number;
  name: string;
}

export function generateOceanCurrentVectors(): CurrentVector[] {
  const vectors: CurrentVector[] = [];
  let idCounter = 0;

  for (let lat = 8; lat <= 21; lat += 1.8) {
    for (let lon = 81; lon <= 93; lon += 1.8) {
      if (checkIsLand(lat, lon)) continue;
      const centerLat = 15.0;
      const centerLon = 87.0;
      const dLat = lat - centerLat;
      const dLon = lon - centerLon;
      const u = -dLat * 0.08 + (Math.random() - 0.5) * 0.05;
      const v = dLon * 0.07 + (Math.random() - 0.5) * 0.05;
      const speed = Math.hypot(u, v);
      const heading = (Math.atan2(u, v) * 180) / Math.PI;

      vectors.push({
        id: `current-bob-${idCounter++}`,
        lat,
        lon,
        u,
        v,
        speed: Number(speed.toFixed(2)),
        heading: (heading + 360) % 360,
        name: 'Bay of Bengal Monsoon Drift / EICC',
      });
    }
  }

  for (let lat = 10; lat <= 23; lat += 2.0) {
    for (let lon = 58; lon <= 74; lon += 2.0) {
      if (checkIsLand(lat, lon)) continue;
      const u = 0.35 + Math.sin(lat * 0.3) * 0.2;
      const v = -0.25 + Math.cos(lon * 0.2) * 0.15;
      const speed = Math.hypot(u, v);
      const heading = (Math.atan2(u, v) * 180) / Math.PI;

      vectors.push({
        id: `current-as-${idCounter++}`,
        lat,
        lon,
        u,
        v,
        speed: Number(speed.toFixed(2)),
        heading: (heading + 360) % 360,
        name: 'Arabian Sea High-Speed Flow',
      });
    }
  }

  for (let lon = 50; lon <= 95; lon += 3.5) {
    for (let lat = -4; lat <= 4; lat += 2.0) {
      const u = 0.65 + (Math.random() - 0.5) * 0.1;
      const v = (Math.random() - 0.5) * 0.1;
      const speed = Math.hypot(u, v);
      const heading = (Math.atan2(u, v) * 180) / Math.PI;

      vectors.push({
        id: `current-eq-${idCounter++}`,
        lat,
        lon,
        u,
        v,
        speed: Number(speed.toFixed(2)),
        heading: (heading + 360) % 360,
        name: 'Equatorial Jet / Counter Current',
      });
    }
  }

  for (let lat = 26; lat <= 42; lat += 2.5) {
    const lon = -80 + (lat - 26) * 1.5;
    const u = 0.95;
    const v = 0.85;
    const speed = Math.hypot(u, v);
    const heading = (Math.atan2(u, v) * 180) / Math.PI;

    vectors.push({
      id: `current-gs-${idCounter++}`,
      lat,
      lon,
      u,
      v,
      speed: Number(speed.toFixed(2)),
      heading: (heading + 360) % 360,
      name: 'Gulf Stream Fast Jet',
    });
  }

  return vectors;
}
