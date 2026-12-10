import * as Cesium from 'cesium';
import { BasemapId, BasemapOption } from '../types';

export const BASEMAP_OPTIONS: BasemapOption[] = [
  {
    id: 'esri-satellite',
    name: 'Esri World Imagery — highest detail',
    category: 'Satellite',
    description: 'Best available global optical imagery, reaching sub-metre detail in supported areas; ellipsoid ocean fill cleanly seals the polar caps.',
    attribution: 'Esri, Maxar, Earthstar Geographics, USDA FSA, USGS, Aerogrid, IGN, IGP',
    thumbnail: 'https://services.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/4/5/11',
  },
  {
    id: 'eox-sentinel2',
    name: 'EOX Sentinel-2 Cloudless (10m Mosaic)',
    category: 'Satellite',
    description: '10-meter seamless cloudless mosaic compiled from ESA Copernicus Sentinel-2 multispectral sensors.',
    attribution: 'Sentinel-2 cloudless - https://s2maps.eu by EOX IT Services GmbH (CC BY 4.0)',
    thumbnail: 'https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2020_3857/default/g/4/5/11.jpg',
  },
  {
    id: 'gebco-bathymetry',
    name: 'GEBCO 2025 Global Bathymetry',
    category: 'Scientific',
    description: 'Official 15 arc-second global terrain grid with shelves, trenches, seamounts, land, and under-ice polar topography.',
    attribution: 'GEBCO Compilation Group (2025), DOI 10.5285/37c52e96-24ea-67ce-e063-7086abc05f29',
    thumbnail: 'https://services.arcgisonline.com/ArcGIS/rest/services/Ocean/World_Ocean_Base/MapServer/tile/4/5/11',
  },
  {
    id: 'nasa-gibs-truecolor',
    name: 'NASA GIBS MODIS True Color',
    category: 'Scientific',
    description: 'NASA Earth observation daily satellite passes with interactive time scrubbing.',
    attribution: 'NASA EOSDIS GIBS / Worldview / NASA ESDIS Project',
    thumbnail: 'https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/MODIS_Terra_CorrectedReflectance_TrueColor/default/2024-05-01/GoogleMapsCompatible_Level9/4/5/11.jpg',
    hasTimeSlider: true,
  },
  {
    id: 'nasa-black-marble',
    name: 'NASA Black Marble (Earth at Night)',
    category: 'Scientific',
    description: 'VIIRS Day/Night Band composite showing nighttime city lights, infrastructure, and gas flares.',
    attribution: 'NASA Earth Observatory / Suomi NPP VIIRS / NOAA',
    thumbnail: 'https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/VIIRS_Black_Marble/default/GoogleMapsCompatible_Level8/4/5/11.png',
  },
  {
    id: 'nasa-blue-marble',
    name: 'NASA Blue Marble & Bathymetry Relief',
    category: 'Scientific',
    description: 'Shaded relief showing planetary topography and ocean floor bathymetric contours.',
    attribution: 'NASA Earth Observatory / Reto Stöckli / GIBS',
    thumbnail: 'https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/BlueMarble_ShadedRelief_Bathymetry/default/GoogleMapsCompatible_Level8/4/5/11.jpeg',
  },
  {
    id: 'carto-voyager',
    name: 'CartoDB Voyager Clean',
    category: 'Cartographic',
    description: 'Crisp vector cartographic street, coastal, and topographical mapping.',
    attribution: '© OpenStreetMap contributors, © CARTO',
    thumbnail: 'https://a.basemaps.cartocdn.com/rastertiles/voyager/4/11/5.png',
  },
  {
    id: 'carto-dark',
    name: 'CartoDB Dark Matter',
    category: 'Cartographic',
    description: 'Sleek dark theme optimized for ocean science data overlays and current streamlines.',
    attribution: '© OpenStreetMap contributors, © CARTO',
    thumbnail: 'https://a.basemaps.cartocdn.com/dark_all/4/11/5.png',
  },
];

/**
 * Creates a Cesium ImageryProvider for the specified basemap ID.
 * Uses robust, fast, production-grade endpoints with multi-domain threading.
 */
export function createBasemapProvider(
  id: BasemapId,
  selectedDate: string = '2024-05-01'
): Cesium.ImageryProvider {
  switch (id) {
    case 'esri-satellite': {
      return new Cesium.UrlTemplateImageryProvider({
        url: 'https://services.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
        maximumLevel: 19,
        tilingScheme: new Cesium.WebMercatorTilingScheme(),
        credit: new Cesium.Credit('Esri, Maxar, Earthstar Geographics'),
      });
    }

    case 'gebco-bathymetry': {
      return new Cesium.WebMapServiceImageryProvider({
        url: 'https://wms.gebco.net/2025/mapserv',
        layers: 'GEBCO_2025',
        maximumLevel: 12,
        tilingScheme: new Cesium.GeographicTilingScheme(),
        parameters: { format: 'image/png', transparent: false },
        enablePickFeatures: false,
        credit: new Cesium.Credit('GEBCO Compilation Group (2025)'),
      });
    }

    case 'eox-sentinel2': {
      return new Cesium.UrlTemplateImageryProvider({
        url: 'https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2020_3857/default/g/{z}/{y}/{x}.jpg',
        maximumLevel: 14,
        tilingScheme: new Cesium.WebMercatorTilingScheme(),
        credit: new Cesium.Credit('Sentinel-2 cloudless by EOX IT Services GmbH'),
      });
    }

    case 'nasa-gibs-truecolor': {
      const dateFormatted = selectedDate || '2024-05-01';
      return new Cesium.WebMapServiceImageryProvider({
        url: 'https://gibs.earthdata.nasa.gov/wms/epsg4326/best/wms.cgi',
        layers: 'MODIS_Terra_CorrectedReflectance_TrueColor',
        tilingScheme: new Cesium.GeographicTilingScheme(),
        maximumLevel: 9,
        parameters: { format: 'image/jpeg', transparent: false, time: dateFormatted },
        enablePickFeatures: false,
        credit: new Cesium.Credit('NASA Global Imagery Browse Services (GIBS) / MODIS Terra'),
      });
    }

    case 'nasa-black-marble': {
      return new Cesium.UrlTemplateImageryProvider({
        url: 'https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/VIIRS_Black_Marble/default/GoogleMapsCompatible_Level8/{z}/{y}/{x}.png',
        tilingScheme: new Cesium.WebMercatorTilingScheme(),
        maximumLevel: 8,
        credit: new Cesium.Credit('NASA Earth Observatory / Suomi NPP VIIRS Black Marble'),
      });
    }

    case 'nasa-blue-marble': {
      return new Cesium.WebMapServiceImageryProvider({
        url: 'https://gibs.earthdata.nasa.gov/wms/epsg4326/best/wms.cgi',
        layers: 'BlueMarble_ShadedRelief_Bathymetry',
        tilingScheme: new Cesium.GeographicTilingScheme(),
        maximumLevel: 8,
        parameters: { format: 'image/jpeg', transparent: false },
        enablePickFeatures: false,
        credit: new Cesium.Credit('NASA Earth Observatory / Blue Marble & Bathymetry'),
      });
    }

    case 'carto-voyager': {
      return new Cesium.UrlTemplateImageryProvider({
        url: 'https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}.png',
        subdomains: ['a', 'b', 'c', 'd'],
        maximumLevel: 19,
        tilingScheme: new Cesium.WebMercatorTilingScheme(),
        credit: new Cesium.Credit('© OpenStreetMap contributors, © CARTO'),
      });
    }

    case 'carto-dark': {
      return new Cesium.UrlTemplateImageryProvider({
        url: 'https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}.png',
        subdomains: ['a', 'b', 'c', 'd'],
        maximumLevel: 19,
        tilingScheme: new Cesium.WebMercatorTilingScheme(),
        credit: new Cesium.Credit('© OpenStreetMap contributors, © CARTO'),
      });
    }

    default:
      return new Cesium.UrlTemplateImageryProvider({
        url: 'https://services.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
        maximumLevel: 19,
        tilingScheme: new Cesium.WebMercatorTilingScheme(),
        credit: new Cesium.Credit('Esri, Maxar'),
      });
  }
}

/**
 * Creates Google Maps-style reference labels overlay for all places, cities, oceans, and landmarks worldwide
 */
export function createLabelsOverlayProvider(): Cesium.ImageryProvider {
  return new Cesium.UrlTemplateImageryProvider({
    url: 'https://services.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}',
    maximumLevel: 19,
    tilingScheme: new Cesium.WebMercatorTilingScheme(),
    credit: new Cesium.Credit('World Places and Reference Labels (Esri)'),
  });
}

/**
 * Creates national borders and coastline boundaries overlay
 */
export function createBordersOverlayProvider(): Cesium.ImageryProvider {
  return new Cesium.UrlTemplateImageryProvider({
    url: 'https://services.arcgisonline.com/ArcGIS/rest/services/Reference/World_Reference_Overlay/MapServer/tile/{z}/{y}/{x}',
    maximumLevel: 19,
    tilingScheme: new Cesium.WebMercatorTilingScheme(),
    credit: new Cesium.Credit('World Reference Coastlines & Borders'),
  });
}

/**
 * Creates GEBCO / NOAA Ocean Bathymetry Reference Overlay (depth sounding contours & underwater trenches)
 */
export function createOceanBathymetryReferenceOverlay(): Cesium.ImageryProvider {
  return new Cesium.UrlTemplateImageryProvider({
    url: 'https://services.arcgisonline.com/ArcGIS/rest/services/Ocean/World_Ocean_Reference/MapServer/tile/{z}/{y}/{x}',
    maximumLevel: 16,
    tilingScheme: new Cesium.WebMercatorTilingScheme(),
    credit: new Cesium.Credit('GEBCO / NOAA Underwater Soundings & Trench Annotations'),
  });
}

export async function create3DTerrainProvider(): Promise<Cesium.TerrainProvider> {
  return new Cesium.EllipsoidTerrainProvider();
}
