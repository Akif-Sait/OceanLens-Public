import { VoyagerTour } from '../types';

export const VOYAGER_TOURS: VoyagerTour[] = [
  {
    id: 'incois-bay-of-bengal',
    title: 'Bay of Bengal Mooring Network',
    subtitle: 'MoES / INCOIS Ocean Observation Systems',
    description:
      'Explore the deep-ocean moored buoy network deployed by INCOIS and NIOT. These buoys measure subsurface temperature, salinity, upper-ocean currents, and barometric pressure to forecast monsoons and track cyclones.',
    category: 'Ocean Science & MoES',
    thumbnail: 'https://services.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/6/30/48',
    camera: {
      longitude: 87.5,
      latitude: 16.5,
      height: 950000,
      heading: 10,
      pitch: -55,
    },
    keyFacts: [
      { label: 'Network Operator', value: 'INCOIS / NIOT (MoES, India)' },
      { label: 'Max Depth Sampled', value: '3,400 meters' },
      { label: 'Primary Phenomenon', value: 'Ganges Freshwater Cap & Cyclogenesis' },
      { label: 'Telemetry', value: 'INSAT / Iridium Satellite Uplink' },
    ],
  },
  {
    id: 'mariana-trench-challenger-deep',
    title: 'Challenger Deep — Mariana Trench',
    subtitle: 'The Deepest Chasm on Planet Earth',
    description:
      'Plunge into the deepest point of the World Ocean at 10,994 meters below sea level. Located along the Pacific-Philippine tectonic subduction zone, where crushing hydrostatic pressure exceeds 1,000 atmospheres.',
    category: 'Bathymetry & Geology',
    thumbnail: 'https://services.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/6/28/57',
    camera: {
      longitude: 142.2,
      latitude: 11.35,
      height: 380000,
      heading: 330,
      pitch: -48,
    },
    keyFacts: [
      { label: 'Max Recorded Depth', value: '10,994 m ± 40 m' },
      { label: 'Hydrostatic Pressure', value: '1,086 bar (15,750 psi)' },
      { label: 'Water Zone', value: 'Hadopelagic (Hadal Zone)' },
      { label: 'First Manned Descent', value: 'Trieste (Piccard & Walsh, 1960)' },
    ],
  },
  {
    id: 'arabian-sea-omz',
    title: 'Arabian Sea Oxygen Minimum Zone',
    subtitle: 'Monsoon Upwelling & Hypoxia Dynamics',
    description:
      'The Arabian Sea harbors one of the worlds most acute and thickest Oxygen Minimum Zones (OMZ) between 200m and 1,000m depths, triggered by intense monsoon-driven coastal upwelling and organic matter decay.',
    category: 'Ocean Science & MoES',
    thumbnail: 'https://services.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/6/30/42',
    camera: {
      longitude: 67.0,
      latitude: 17.5,
      height: 850000,
      heading: 350,
      pitch: -52,
    },
    keyFacts: [
      { label: 'Core Depth', value: '200 m – 1,000 m' },
      { label: 'Dissolved O₂ Concentration', value: '< 5 µmol/kg (Suboxic)' },
      { label: 'Driving Engine', value: 'Findlater Jet & Somali Upwelling' },
      { label: 'Biogeochemical Impact', value: 'Intense Marine Denitrification' },
    ],
  },
  {
    id: 'lakshadweep-atolls',
    title: 'Lakshadweep Coral Archipelago',
    subtitle: 'Chagos-Laccadive Ridge Underwater Towers',
    description:
      'Marvel at the submerged volcanic mountain chain crowned by pristine coral atolls and turquoise lagoons, rising from the 2,500m abyssal seabed off the southwestern coast of India.',
    category: 'Marine Ecosystems',
    thumbnail: 'https://services.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/7/62/89',
    camera: {
      longitude: 72.8,
      latitude: 10.5,
      height: 120000,
      heading: 25,
      pitch: -45,
    },
    keyFacts: [
      { label: 'Geological Origin', value: 'Reunion Hotspot Volcanic Track' },
      { label: 'Atoll Elevation', value: '0.5 – 2.0 m above sea level' },
      { label: 'Seafloor Drop-off', value: 'Steep shelf descent to 2,200m' },
      { label: 'Habitat', value: 'Acropora & Porites Coral Reefs' },
    ],
  },
  {
    id: 'himalayas-third-pole',
    title: 'Himalayan Cryosphere & Third Pole',
    subtitle: 'Glacial Headwaters of South Asian Seas',
    description:
      'The majestic Himalayan mountain belt and Tibetan Plateau store the largest volume of ice outside the polar caps, nourishing major river networks that dictate the salinity and nutrient fluxes of the Indian Ocean.',
    category: 'Cryosphere & Relief',
    thumbnail: 'https://services.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/6/26/46',
    camera: {
      longitude: 86.92,
      latitude: 28.0,
      height: 55000,
      heading: 195,
      pitch: -30,
    },
    keyFacts: [
      { label: 'Peak Elevation', value: '8,848.86 m (Everest / Sagarmatha)' },
      { label: 'Tectonic Origin', value: 'Indian Plate colliding with Eurasia' },
      { label: 'Drainage Basins', value: 'Ganges, Indus, Brahmaputra' },
      { label: 'Annual Runoff', value: '> 1,200 km³ fresh water to oceans' },
    ],
  },
];
