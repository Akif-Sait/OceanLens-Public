export interface GeocodeResult {
  placeId: string;
  name: string;
  displayName: string;
  lat: number;
  lon: number;
  type: string;
  category?: string;
  boundingbox?: [string, string, string, string];
}

export const LUCKY_DESTINATIONS = [
  {
    name: 'Mariana Trench (Challenger Deep)',
    lat: 11.3733,
    lon: 142.5917,
    height: 120000,
    heading: 0,
    pitch: -45,
    tag: 'Deepest Point on Earth (-10,994m)',
  },
  {
    name: 'Bay of Bengal Deep Ocean Mooring BD08',
    lat: 18.21,
    lon: 89.67,
    height: 350000,
    heading: 25,
    pitch: -55,
    tag: 'MoES / INCOIS Ocean Observation Buoy',
  },
  {
    name: 'Lakshadweep Coral Atolls',
    lat: 10.56,
    lon: 72.64,
    height: 80000,
    heading: 320,
    pitch: -50,
    tag: 'Pristine Indian Ocean Atolls & Reefs',
  },
  {
    name: 'Arabian Sea Upwelling Zone',
    lat: 15.00,
    lon: 68.00,
    height: 600000,
    heading: 0,
    pitch: -60,
    tag: 'Monsoon Upwelling & High Productivity',
  },
  {
    name: 'Mount Everest & Himalayas',
    lat: 27.9881,
    lon: 86.9250,
    height: 35000,
    heading: 180,
    pitch: -35,
    tag: 'Highest Terrestrial Elevation (8,848m)',
  },
  {
    name: 'Great Barrier Reef, Coral Sea',
    lat: -18.2871,
    lon: 147.6992,
    height: 250000,
    heading: 140,
    pitch: -50,
    tag: 'World Largest Living Coral Reef System',
  },
  {
    name: 'Mid-Atlantic Ocean Ridge',
    lat: 23.3,
    lon: -45.0,
    height: 1500000,
    heading: 0,
    pitch: -65,
    tag: 'Divergent Tectonic Seafloor Spreading',
  },
  {
    name: 'Suez Canal & Red Sea Gateway',
    lat: 29.97,
    lon: 32.55,
    height: 120000,
    heading: 340,
    pitch: -45,
    tag: 'Key Maritime Chokepoint & Saline Basin',
  },
];

/**
 * Searches locations using OpenStreetMap Nominatim API with fallback coordinate parser
 */
export async function searchLocations(query: string): Promise<GeocodeResult[]> {
  const trimmed = query.trim();
  if (!trimmed) return [];

  // Check if user entered direct lat/lon coordinate numbers (e.g., "18.21, 89.67" or "18.21 89.67")
  const coordMatch = trimmed.match(/^([-+]?\d{1,2}(?:\.\d+)?)[,\s]+([-+]?\d{1,3}(?:\.\d+)?)$/);
  if (coordMatch) {
    const lat = parseFloat(coordMatch[1]);
    const lon = parseFloat(coordMatch[2]);
    if (lat >= -90 && lat <= 90 && lon >= -180 && lon <= 180) {
      return [
        {
          placeId: `coord-${lat}-${lon}`,
          name: `Coordinates: ${lat.toFixed(4)}°, ${lon.toFixed(4)}°`,
          displayName: `Custom Geographic Point [Lat: ${lat.toFixed(4)}, Lon: ${lon.toFixed(4)}]`,
          lat,
          lon,
          type: 'coordinate',
        },
      ];
    }
  }

  try {
    const url = `https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(
      trimmed
    )}&limit=6&addressdetails=1`;
    const res = await fetch(url, {
      headers: {
        'Accept-Language': 'en',
      },
    });

    if (!res.ok) throw new Error(`Search error ${res.status}`);
    const data = await res.json();

    return data.map((item: any) => ({
      placeId: String(item.place_id),
      name: item.name || item.display_name.split(',')[0],
      displayName: item.display_name,
      lat: parseFloat(item.lat),
      lon: parseFloat(item.lon),
      type: item.type || item.class,
      category: item.class,
      boundingbox: item.boundingbox,
    }));
  } catch (err) {
    console.warn('Nominatim search failed, returning local matches if any', err);
    // Filter local destinations as fallback
    return LUCKY_DESTINATIONS.filter((d) =>
      d.name.toLowerCase().includes(trimmed.toLowerCase())
    ).map((d) => ({
      placeId: `lucky-${d.name}`,
      name: d.name,
      displayName: `${d.name} (${d.tag})`,
      lat: d.lat,
      lon: d.lon,
      type: 'curated',
    }));
  }
}
