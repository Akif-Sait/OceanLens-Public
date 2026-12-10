import { useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import * as Cesium from 'cesium';
import { Activity, AlertTriangle, Box, Layers3, Loader2, Pause, Play, RadioTower, RotateCcw, Scissors, Waves, X } from 'lucide-react';
import { scientificApi, type CurrentVector, type DisplayRange, type HourlyForecastSummary, type InstrumentCatalog, type InstrumentHistory, type ObservationSummary, type OceanInstrument, type ScientificDataset, type SourceWindowStatus, type VolumeField } from '../services/scientificApi';
import { VolumeRenderer } from './VolumeRenderer';
import { BASEMAP_OPTIONS } from '../services/imageryProviders';
import type { BasemapId } from '../types';
import type { FlowGrid } from '../services/flowField';
import { attachCurrentTrails } from '../services/currentTrails';
import { HEATMAP_LOOKUPS, heatmapGradient } from '../services/heatmapPalette';

interface ScientificExploreProps { globeViewerRef: RefObject<Cesium.Viewer | null>; basemapId: BasemapId; onBasemapChange: (id: BasemapId) => void; onViewModeChange: (mode: 'globe' | 'volume') => void; onOpenCompare: (observationId?: string) => void; liveCelestialTime: boolean; clockOffsetHours: number; physicalSurfaceLighting: boolean }

const coastMaskRequests = new Map<string, Promise<ImageBitmap | null>>();
const coastMaskBitmaps = new Map<string, ImageBitmap>();

function surfaceMaskUrl(field: VolumeField): URL {
  const [, latitudeCount, longitudeCount] = field.shape;
  const url = new URL('https://gibs.earthdata.nasa.gov/wms/epsg4326/best/wms.cgi');
  url.search = new URLSearchParams({ SERVICE: 'WMS', REQUEST: 'GetMap', VERSION: '1.1.1', LAYERS: 'OSM_Land_Mask', STYLES: '', FORMAT: 'image/png', TRANSPARENT: 'true', SRS: 'EPSG:4326', BBOX: `${field.longitudes[0]},${field.latitudes[0]},${field.longitudes.at(-1)},${field.latitudes.at(-1)}`, WIDTH: String(longitudeCount), HEIGHT: String(latitudeCount) }).toString();
  return url;
}

function surfaceCanvas(field: VolumeField, depthIndex: number, range: DisplayRange | null, opacity: number): HTMLCanvasElement {
  const [, latitudeCount, longitudeCount] = field.shape;
  const canvas = document.createElement('canvas');
  canvas.width = longitudeCount;
  canvas.height = latitudeCount;
  canvas.dataset.sourceTime = field.time;
  const context = canvas.getContext('2d');
  if (!context) return canvas;
  const image = context.createImageData(longitudeCount, latitudeCount);
  const depthOffset = depthIndex * latitudeCount * longitudeCount;
  const minimum = range?.minimum ?? field.lower;
  const maximum = range?.maximum ?? field.lower + field.scale * 254;
  const palette = HEATMAP_LOOKUPS[field.variable.id] ?? HEATMAP_LOOKUPS.temperature;
  for (let latitudeIndex = 0; latitudeIndex < latitudeCount; latitudeIndex += 1) {
    for (let longitudeIndex = 0; longitudeIndex < longitudeCount; longitudeIndex += 1) {
      const raw = field.values[depthOffset + latitudeIndex * longitudeCount + longitudeIndex];
      const targetLatitude = latitudeCount - 1 - latitudeIndex;
      const pixelIndex = (targetLatitude * longitudeCount + longitudeIndex) * 4;
      if (raw === 0) { image.data[pixelIndex + 3] = 0; continue; }
      const physicalValue = field.lower + (raw - 1) * field.scale;
      const value = Math.max(0, Math.min(1, (physicalValue - minimum) / (maximum - minimum)));
      const colourIndex = Math.round(value * 255) * 3;
      image.data[pixelIndex] = palette[colourIndex]; image.data[pixelIndex + 1] = palette[colourIndex + 1]; image.data[pixelIndex + 2] = palette[colourIndex + 2]; image.data[pixelIndex + 3] = Math.round(255 * opacity);
    }
  }
  context.putImageData(image, 0, 0);
  const mask = coastMaskBitmaps.get(surfaceMaskUrl(field).href);
  if (mask) {
    context.globalCompositeOperation = 'destination-out';
    context.drawImage(mask, 0, 0, longitudeCount, latitudeCount);
    context.globalCompositeOperation = 'source-over';
  }
  return canvas;
}

function refreshGlobeSurface(viewer: Cesium.Viewer) {
  if (viewer.isDestroyed()) return;
  viewer.scene.requestRender();
}

export function ScientificExplore({ globeViewerRef, basemapId, onBasemapChange, onViewModeChange, onOpenCompare, liveCelestialTime, clockOffsetHours, physicalSurfaceLighting }: ScientificExploreProps) {
  const [viewMode, setViewMode] = useState<'globe' | 'volume'>('globe');
  const [datasets, setDatasets] = useState<ScientificDataset[]>([]);
  const [dataset, setDataset] = useState<ScientificDataset | null>(null);
  const [field, setField] = useState<VolumeField | null>(null);
  const [displayRange, setDisplayRange] = useState<(DisplayRange & { key: string }) | null>(null);
  const [observations, setObservations] = useState<ObservationSummary[]>([]);
  const [vectors, setVectors] = useState<CurrentVector[]>([]);
  const [instrumentCatalog, setInstrumentCatalog] = useState<InstrumentCatalog | null>(null);
  const [instrumentError, setInstrumentError] = useState<string | null>(null);
  const [selectedInstrument, setSelectedInstrument] = useState<OceanInstrument | null>(null);
  const [instrumentHistory, setInstrumentHistory] = useState<InstrumentHistory | null>(null);
  const [variable, setVariable] = useState('temperature');
  const [timeIndex, setTimeIndex] = useState(0);
  const [timeOffsetHours, setTimeOffsetHours] = useState(0);
  const [rangeStartHours, setRangeStartHours] = useState(0);
  const [rangeEndHours, setRangeEndHours] = useState(0);
  const [requestedStart, setRequestedStart] = useState('');
  const [requestedEnd, setRequestedEnd] = useState('');
  const [sourceWindowJob, setSourceWindowJob] = useState<SourceWindowStatus | null>(null);
  const [sourceWindowError, setSourceWindowError] = useState<string | null>(null);
  const [isTimePlaying, setIsTimePlaying] = useState(false);
  const [isPreparingPlayback, setIsPreparingPlayback] = useState(false);
  const playbackRequestVersion = useRef(0);
  const playbackCanvasesRef = useRef(new Map<number, HTMLCanvasElement>());
  const playbackFlowGridsRef = useRef(new Map<number, FlowGrid>());
  const playbackPendingRef = useRef(new Map<number, Promise<void>>());
  const playbackFlowPendingRef = useRef(new Map<number, Promise<void>>());
  const playbackPositionRef = useRef<number | null>(null);
  const playbackSliderRef = useRef<HTMLInputElement | null>(null);
  const playbackTimeLabelRef = useRef<HTMLDivElement | null>(null);
  const playbackCenterRef = useRef<{ longitude: number; latitude: number } | null>(null);
  const playbackRangeRef = useRef<DisplayRange | null>(null);
  const globeDatasetBeforeVolume = useRef<string | null>(null);
  const surfaceEntityRef = useRef<Cesium.Entity | null>(null);
  const surfaceViewerRef = useRef<Cesium.Viewer | null>(null);
  const [opacity, setOpacity] = useState(0.72);
  const [threshold, setThreshold] = useState(0.55);
  const [exaggeration, setExaggeration] = useState(70);
  const [displayMode, setDisplayMode] = useState<'volume' | 'slice' | 'isosurface'>('volume');
  const [showObservations, setShowObservations] = useState(true);
  const [showGlobeField, setShowGlobeField] = useState(true);
  const [showCurrents, setShowCurrents] = useState(true);
  const [currentDensity, setCurrentDensity] = useState(44);
  const [currentStyle, setCurrentStyle] = useState<'trails' | 'arrows'>('trails');
  const [flowGrid, setFlowGrid] = useState<FlowGrid | null>(null);
  const [flowError, setFlowError] = useState<string | null>(null);
  const [flowAcceleration, setFlowAcceleration] = useState(86400);
  const [observationCorrected, setObservationCorrected] = useState(true);
  const isGlobal = dataset?.id?.startsWith('copernicus-glo12-global-') || dataset?.id?.startsWith('window-global-') || false;
  const correctionSupported = !isGlobal && !dataset?.id?.startsWith('window-') && dataset?.id !== 'copernicus-glo12-indian-hourly-surface';
  const effectiveObservationCorrection = observationCorrected && correctionSupported;
  const [showInstruments, setShowInstruments] = useState(true);
  const [hiddenInstrumentTypes, setHiddenInstrumentTypes] = useState<Set<string>>(() => new Set());
  const [globeFieldOpacity, setGlobeFieldOpacity] = useState(0.42);
  const [globalContrastMode, setGlobalContrastMode] = useState<'local' | 'global'>('local');
  const [contrastCenter, setContrastCenter] = useState<{ longitude: number; latitude: number } | null>(null);
  const [globeDepthIndex, setGlobeDepthIndex] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [fieldRequestVersion, setFieldRequestVersion] = useState(0);
  const [forecastSummary, setForecastSummary] = useState<HourlyForecastSummary | null>(null);
  const [forecastField, setForecastField] = useState<VolumeField | null>(null);
  const [forecastFlowGrid, setForecastFlowGrid] = useState<FlowGrid | null>(null);
  const [forecastLead, setForecastLead] = useState(1);
  const [forecastBusy, setForecastBusy] = useState(false);
  const [forecastError, setForecastError] = useState<string | null>(null);
  const overlayField = forecastField ?? field;
  const activeFlowGrid = forecastSummary ? forecastFlowGrid : flowGrid;
  const activeFlowGridRef = useRef(activeFlowGrid);
  useEffect(() => { activeFlowGridRef.current = activeFlowGrid; }, [activeFlowGrid]);
  const fieldDatasetId = field?.dataset_id;
  const fieldDepthCount = field?.depths_m.length ?? 0;
  const selectedDepthM = field?.depths_m[globeDepthIndex];
  const sourceDisplayRange = displayRange?.key === `${dataset?.id}:${variable}:${globeDepthIndex}` ? displayRange : null;
  const trailCount = currentDensity * (isGlobal ? 75 : 25);
  useEffect(() => onViewModeChange(viewMode), [onViewModeChange, viewMode]);

  useEffect(() => {
    const viewer = globeViewerRef.current;
    if (!viewer || viewer.isDestroyed() || !isGlobal || viewMode !== 'globe') return;
    const updateCenter = () => {
      const midpoint = new Cesium.Cartesian2(viewer.canvas.clientWidth / 2, viewer.canvas.clientHeight / 2);
      const position = viewer.camera.pickEllipsoid(midpoint);
      if (!position) return;
      const cartographic = Cesium.Cartographic.fromCartesian(position);
      const longitude = Cesium.Math.toDegrees(cartographic.longitude);
      const latitude = Cesium.Math.toDegrees(cartographic.latitude);
      setContrastCenter((current) => current && Math.abs(current.longitude - longitude) < 2 && Math.abs(current.latitude - latitude) < 2 ? current : { longitude, latitude });
    };
    updateCenter();
    const removeListener = viewer.camera.moveEnd.addEventListener(updateCenter);
    return () => removeListener();
  }, [globeViewerRef, isGlobal, viewMode]);

  useEffect(() => {
    let cancelled = false;
    let retryTimer: number | undefined;
    const loadCatalog = () => {
      scientificApi.datasets().then((catalog) => {
        if (!cancelled) {
          setDatasets(catalog);
          setDataset(catalog.find((item) => item.id === 'copernicus-glo12-indian-hourly-surface') ?? catalog.find((item) => item.id === 'copernicus-glo12-indian-history-15d') ?? catalog.find((item) => item.id === 'copernicus-glo12-indian-operational') ?? catalog[0] ?? null);
          setError(null);
        }
      }).catch((reason) => {
        if (!cancelled) { setError(reason.message); retryTimer = window.setTimeout(loadCatalog, 1_500); }
      });
    };
    loadCatalog();
    return () => { cancelled = true; if (retryTimer) window.clearTimeout(retryTimer); };
  }, []);
  useEffect(() => {
    if (!dataset) return;
    playbackRequestVersion.current += 1;
    const maximum = dataset.times.length < 2 ? 0 : (new Date(dataset.times.at(-1)!).getTime() - new Date(dataset.times[0]).getTime()) / 3_600_000;
    setField(null);
    setFieldError(null);
    setTimeIndex(Math.max(0, dataset.times.length - 1));
    setTimeOffsetHours(maximum);
    setRangeStartHours(0);
    setRangeEndHours(maximum);
    setRequestedStart(toDateTimeLocal(dataset.times[0]));
    setRequestedEnd(toDateTimeLocal(dataset.times.at(-1)!));
    setSourceWindowJob(null);
    setSourceWindowError(null);
    setGlobeDepthIndex(0);
    setIsTimePlaying(false);
    setIsPreparingPlayback(false);
    setForecastSummary(null);
    setForecastField(null);
    setForecastFlowGrid(null);
    setForecastError(null);
  }, [dataset]);
  useEffect(() => {
    if (!sourceWindowJob || sourceWindowJob.status !== 'running') return;
    let cancelled = false;
    const check = async () => {
      try {
        const status = await scientificApi.sourceWindowStatus(sourceWindowJob.id);
        if (cancelled) return;
        if (status.status === 'ready') {
          const catalog = await scientificApi.datasets();
          const nextDataset = catalog.find((item) => item.id === status.dataset_id);
          if (!nextDataset) throw new Error('Downloaded source window is not yet in the catalog. Retry loading the range.');
          if (cancelled) return;
          setDatasets(catalog);
          setDataset(nextDataset);
        } else if (status.status === 'running') {
          if (status.progress !== sourceWindowJob.progress) setSourceWindowJob(status);
        } else if (status.status === 'failed' || status.status === 'missing') {
          setSourceWindowJob(status);
          setSourceWindowError(status.detail ?? 'The source-window download stopped before a complete file was available.');
        }
      } catch (reason) {
        if (!cancelled) setSourceWindowError(reason instanceof Error ? reason.message : String(reason));
      }
    };
    void check();
    const timer = window.setInterval(() => { void check(); }, 2_000);
    return () => { cancelled = true; window.clearInterval(timer); };
  }, [sourceWindowJob]);
  useEffect(() => {
    playbackRequestVersion.current += 1;
    playbackCanvasesRef.current.clear();
    playbackFlowGridsRef.current.clear();
    playbackPendingRef.current.clear();
    playbackFlowPendingRef.current.clear();
    playbackPositionRef.current = null;
    setIsTimePlaying(false);
  }, [dataset?.id, effectiveObservationCorrection, globeDepthIndex, globeFieldOpacity, globalContrastMode, showGlobeField, variable, viewMode]);
  useEffect(() => {
    if (!isTimePlaying && !isPreparingPlayback) {
      playbackCanvasesRef.current.clear();
      playbackFlowGridsRef.current.clear();
      playbackPendingRef.current.clear();
      playbackFlowPendingRef.current.clear();
    }
  }, [isPreparingPlayback, isTimePlaying]);
  useEffect(() => {
    if (!isTimePlaying || !dataset) return;
    const firstTime = new Date(dataset.times[0]).getTime();
    const selectedTimeMs = firstTime + timeOffsetHours * 3_600_000;
    const frameTimes = dataset.times.map((instant) => new Date(instant).getTime());
    let currentIndex = playbackPositionRef.current ?? frameTimes.findIndex((time) => time >= selectedTimeMs - 60_000);
    if (currentIndex < 0) { setIsTimePlaying(false); return; }
    playbackPositionRef.current = currentIndex;
    const startIndex = currentIndex;
    const endTime = firstTime + rangeEndHours * 3_600_000;
    let cancelled = false;
    const queueFutureCanvas = (index: number) => {
      if (index >= frameTimes.length || frameTimes[index] > endTime || playbackCanvasesRef.current.has(index) || playbackPendingRef.current.has(index)) return;
      const hours = (frameTimes[index] - firstTime) / 3_600_000;
      const pending = scientificApi.field(dataset.id, variable, index, effectiveObservationCorrection, hours).then((nextField) => {
        if (cancelled) return;
        const localRange = isGlobal && globalContrastMode === 'local' && playbackCenterRef.current ? localOceanRange(nextField, globeDepthIndex, playbackCenterRef.current) : null;
        playbackCanvasesRef.current.set(index, surfaceCanvas(nextField, globeDepthIndex, localRange ?? playbackRangeRef.current, globeFieldOpacity));
      }).catch((reason) => {
        if (!cancelled) { setFieldError(reason instanceof Error ? reason.message : String(reason)); setIsTimePlaying(false); }
      }).finally(() => playbackPendingRef.current.delete(index));
      playbackPendingRef.current.set(index, pending);
    };
    const queueFutureFlow = (index: number) => {
      if (!showCurrents || currentStyle !== 'trails' || selectedDepthM == null || index >= frameTimes.length || frameTimes[index] > endTime || playbackFlowGridsRef.current.has(index) || playbackFlowPendingRef.current.has(index)) return;
      const hours = (frameTimes[index] - firstTime) / 3_600_000;
      const pending = scientificApi.flowGrid(dataset.id, index, selectedDepthM, effectiveObservationCorrection, hours).then((grid) => {
        if (!cancelled) playbackFlowGridsRef.current.set(index, grid);
      }).catch((reason) => {
        if (!cancelled) { setFlowError(reason instanceof Error ? reason.message : String(reason)); setIsTimePlaying(false); }
      }).finally(() => playbackFlowPendingRef.current.delete(index));
      playbackFlowPendingRef.current.set(index, pending);
    };
    const timer = window.setInterval(() => {
      const nextIndex = currentIndex + 1;
      if (nextIndex >= frameTimes.length || frameTimes[nextIndex] > endTime) {
        setTimeIndex(currentIndex);
        setTimeOffsetHours((frameTimes[currentIndex] - firstTime) / 3_600_000);
        setIsTimePlaying(false);
        return;
      }
      const canvas = viewMode === 'globe' && showGlobeField ? playbackCanvasesRef.current.get(nextIndex) : null;
      if (viewMode === 'globe' && showGlobeField && !canvas) return;
      if (showCurrents && currentStyle === 'trails' && !playbackFlowGridsRef.current.has(nextIndex)) return;
      currentIndex = nextIndex;
      playbackPositionRef.current = nextIndex;
      const nextFlowGrid = playbackFlowGridsRef.current.get(nextIndex);
      if (nextFlowGrid) activeFlowGridRef.current = nextFlowGrid;
      const flowCanvas = globeViewerRef.current?.container.querySelector<HTMLCanvasElement>('canvas[data-oceanlens-flow]');
      if (flowCanvas) flowCanvas.dataset.bufferedFlowTime = nextFlowGrid?.time ?? '';
      const nextHours = (frameTimes[nextIndex] - firstTime) / 3_600_000;
      if (playbackSliderRef.current) playbackSliderRef.current.value = String(nextHours);
      if (playbackTimeLabelRef.current) playbackTimeLabelRef.current.textContent = new Date(frameTimes[nextIndex]).toLocaleString();
      if (canvas) {
        const viewer = globeViewerRef.current;
        const rectangle = surfaceEntityRef.current?.rectangle;
        if (viewer && !viewer.isDestroyed() && rectangle) {
          rectangle.material = new Cesium.ImageMaterialProperty({ image: canvas, transparent: true });
          refreshGlobeSurface(viewer);
        }
      }
      if ((nextIndex - startIndex) % 6 === 0) {
        setTimeIndex(nextIndex);
        setTimeOffsetHours(nextHours);
      }
      queueFutureCanvas(nextIndex + 47);
      queueFutureFlow(nextIndex + 95);
      playbackCanvasesRef.current.delete(nextIndex - 3);
      playbackFlowGridsRef.current.delete(nextIndex - 3);
    }, 1000 / 24);
    return () => { cancelled = true; window.clearInterval(timer); };
  }, [currentStyle, dataset, effectiveObservationCorrection, globeDepthIndex, globeFieldOpacity, globeViewerRef, globalContrastMode, isGlobal, isTimePlaying, rangeEndHours, selectedDepthM, showCurrents, showGlobeField, variable, viewMode]);
  useEffect(() => {
    if (!dataset || isTimePlaying) return;
    const resolvedTimeIndex = Math.min(timeIndex, Math.max(0, dataset.times.length - 1));
    let cancelled = false;
    scientificApi.field(dataset.id, variable, resolvedTimeIndex, effectiveObservationCorrection, timeOffsetHours).then((nextField) => { if (!cancelled) { setField(nextField); setFieldError(null); } }).catch((reason) => { if (!cancelled) setFieldError(reason.message); });
    return () => { cancelled = true; };
  }, [dataset, effectiveObservationCorrection, fieldRequestVersion, isTimePlaying, variable, timeIndex, timeOffsetHours]);
  useEffect(() => { if (dataset) scientificApi.observations(dataset.id).then(setObservations).catch(() => setObservations([])); }, [dataset]);
  useEffect(() => {
    if (!dataset || fieldDatasetId !== dataset.id || globeDepthIndex >= fieldDepthCount) return;
    const key = `${dataset.id}:${variable}:${globeDepthIndex}`;
    let cancelled = false;
    scientificApi.displayRange(dataset.id, variable, globeDepthIndex).then((range) => {
      if (!cancelled) setDisplayRange({ ...range, key });
    }).catch(() => { if (!cancelled) setDisplayRange(null); });
    return () => { cancelled = true; };
  }, [dataset, fieldDatasetId, fieldDepthCount, globeDepthIndex, variable]);
  useEffect(() => {
    let cancelled = false;
    scientificApi.instruments().then((catalog) => {
      if (!cancelled) { setInstrumentCatalog(catalog); setInstrumentError(null); }
    }).catch((reason) => {
      if (!cancelled) setInstrumentError(reason.message);
    });
    return () => { cancelled = true; };
  }, []);
  useEffect(() => {
    setInstrumentHistory(null);
    if (!selectedInstrument?.history_available) return;
    let cancelled = false;
    scientificApi.instrumentHistory(selectedInstrument.id).then((history) => {
      if (!cancelled) setInstrumentHistory(history);
    }).catch(() => undefined);
    return () => { cancelled = true; };
  }, [selectedInstrument]);
  const toggleInstrumentType = (platformType: string) => {
    setHiddenInstrumentTypes((current) => {
      const next = new Set(current);
      if (next.has(platformType)) next.delete(platformType); else next.add(platformType);
      return next;
    });
    if (selectedInstrument?.platform_type === platformType) {
      setSelectedInstrument(null);
      setInstrumentHistory(null);
    }
  };
  useEffect(() => {
    let cancelled = false;
    if (!showCurrents || currentStyle !== 'arrows') { setVectors([]); return; }
    const depthM = field?.depths_m[globeDepthIndex] ?? 0;
    if (dataset) scientificApi.vectors(dataset.id, timeIndex, depthM, currentDensity, effectiveObservationCorrection, timeOffsetHours).then((nextVectors) => { if (!cancelled) setVectors(nextVectors); }).catch(() => { if (!cancelled) setVectors([]); });
    return () => { cancelled = true; };
  }, [currentDensity, currentStyle, dataset, effectiveObservationCorrection, field?.depths_m, globeDepthIndex, showCurrents, timeIndex, timeOffsetHours]);
  useEffect(() => {
    let cancelled = false;
    setFlowError(null);
    if (!dataset || forecastSummary || isTimePlaying || selectedDepthM == null || !showCurrents || currentStyle !== 'trails' || viewMode !== 'globe') return;
    scientificApi.flowGrid(dataset.id, timeIndex, selectedDepthM, effectiveObservationCorrection, timeOffsetHours).then((grid) => {
      if (!cancelled) setFlowGrid(grid);
    }).catch((reason) => { if (!cancelled) setFlowError(reason.message); });
    return () => { cancelled = true; };
  }, [dataset, timeIndex, timeOffsetHours, effectiveObservationCorrection, selectedDepthM, showCurrents, currentStyle, viewMode, forecastSummary, isTimePlaying]);
  useEffect(() => { setFlowGrid(null); }, [dataset?.id, selectedDepthM]);
  useEffect(() => {
    if (!forecastSummary) return;
    let cancelled = false;
    setForecastField(null);
    setForecastFlowGrid(null);
    Promise.all([
      scientificApi.nextDayField(forecastSummary.origin_index, forecastLead, variable),
      scientificApi.nextDayFlowGrid(forecastSummary.origin_index, forecastLead),
    ]).then(([nextField, nextFlow]) => {
      if (!cancelled) { setForecastField(nextField); setForecastFlowGrid(nextFlow); setForecastError(null); }
    }).catch((reason) => { if (!cancelled) setForecastError(reason.message); });
    return () => { cancelled = true; };
  }, [forecastLead, forecastSummary, variable]);
  useEffect(() => {
    const viewer = globeViewerRef.current;
    if (!viewer || viewer.isDestroyed() || !activeFlowGrid || !showCurrents || currentStyle !== 'trails' || viewMode !== 'globe') return;
    return attachCurrentTrails(viewer, () => activeFlowGridRef.current, trailCount, flowAcceleration);
  }, [globeViewerRef, Boolean(activeFlowGrid), dataset?.id, showCurrents, currentStyle, trailCount, flowAcceleration, viewMode]);
  useEffect(() => {
    const viewer = globeViewerRef.current;
    if (!viewer || viewer.isDestroyed() || viewMode !== 'globe') return;
    const updateCelestialTime = () => {
      const instant = new Date(Date.now() + (liveCelestialTime ? 0 : clockOffsetHours * 3_600_000));
      viewer.clock.currentTime = Cesium.JulianDate.fromDate(instant);
      viewer.clock.shouldAnimate = false;
      viewer.scene.globe.enableLighting = physicalSurfaceLighting;
      viewer.scene.globe.dynamicAtmosphereLighting = true;
      viewer.scene.globe.dynamicAtmosphereLightingFromSun = true;
      viewer.scene.light = new Cesium.SunLight({ intensity: 2.15 });
      if (viewer.scene.sun) viewer.scene.sun.show = true;
      if (viewer.scene.moon) viewer.scene.moon.show = true;
      viewer.scene.requestRender();
    };
    updateCelestialTime();
    const timer = liveCelestialTime ? window.setInterval(updateCelestialTime, 30_000) : undefined;
    return () => { if (timer) window.clearInterval(timer); };
  }, [clockOffsetHours, globeViewerRef, liveCelestialTime, physicalSurfaceLighting, viewMode]);
  const displayCenter = isTimePlaying ? playbackCenterRef.current ?? contrastCenter : contrastCenter;
  const localDisplayRange = useMemo(() => isGlobal && overlayField && overlayField.dataset_id === dataset?.id && displayCenter ? localOceanRange(overlayField, globeDepthIndex, displayCenter) : null, [dataset?.id, displayCenter, globeDepthIndex, isGlobal, overlayField]);
  const activeDisplayRange = globalContrastMode === 'local' && isGlobal ? localDisplayRange ?? sourceDisplayRange : sourceDisplayRange;
  useEffect(() => () => {
    const viewer = surfaceViewerRef.current;
    const entity = surfaceEntityRef.current;
    if (viewer && entity && !viewer.isDestroyed()) viewer.entities.remove(entity);
    surfaceEntityRef.current = null;
    surfaceViewerRef.current = null;
  }, [globeViewerRef, showGlobeField, viewMode]);
  useEffect(() => {
    const viewer = globeViewerRef.current;
    if (!viewer || viewer.isDestroyed() || !overlayField || viewMode !== 'globe' || !showGlobeField) return;
    if (isTimePlaying && playbackCanvasesRef.current.has(timeIndex) && surfaceEntityRef.current) return;
    let cancelled = false;
    const [, latitudeCount, longitudeCount] = overlayField.shape;
    const canvas = surfaceCanvas(overlayField, globeDepthIndex, activeDisplayRange, globeFieldOpacity);
    const context = canvas.getContext('2d');
    if (!context) return;
    const west = overlayField.longitudes[0];
    const east = overlayField.longitudes.at(-1)!;
    const south = overlayField.latitudes[0];
    const north = overlayField.latitudes.at(-1)!;
    const maskUrl = surfaceMaskUrl(overlayField);
    const maskKey = maskUrl.href;
    const cachedMask = coastMaskBitmaps.get(maskKey);
    let overlay = surfaceEntityRef.current;
    if (!overlay || surfaceViewerRef.current !== viewer) {
      if (overlay && surfaceViewerRef.current && !surfaceViewerRef.current.isDestroyed()) surfaceViewerRef.current.entities.remove(overlay);
      overlay = viewer.entities.add({
        id: 'oceanlens-scientific-surface',
        rectangle: {
          coordinates: Cesium.Rectangle.fromDegrees(west, south, east, north),
          material: new Cesium.ImageMaterialProperty({ image: canvas, transparent: true }),
        },
      });
      surfaceEntityRef.current = overlay;
      surfaceViewerRef.current = viewer;
    } else if (overlay.rectangle) {
      overlay.rectangle.coordinates = new Cesium.ConstantProperty(Cesium.Rectangle.fromDegrees(west, south, east, north));
      overlay.rectangle.material = new Cesium.ImageMaterialProperty({ image: canvas, transparent: true });
    }
    refreshGlobeSurface(viewer);
    const applyCoastMask = async () => {
      if (!overlay) return;
      try {
        if (!coastMaskRequests.has(maskKey)) coastMaskRequests.set(maskKey, fetch(maskUrl, { signal: AbortSignal.timeout(5_000) }).then((response) => response.ok ? response.blob().then(createImageBitmap) : null).then((bitmap) => { if (bitmap) coastMaskBitmaps.set(maskKey, bitmap); return bitmap; }).catch(() => { coastMaskRequests.delete(maskKey); return null; }));
        const bitmap = await coastMaskRequests.get(maskKey);
        if (bitmap && !cancelled && !viewer.isDestroyed()) {
          context.globalCompositeOperation = 'destination-out';
          context.drawImage(bitmap, 0, 0, longitudeCount, latitudeCount);
          context.globalCompositeOperation = 'source-over';
          if (!cancelled && !viewer.isDestroyed() && surfaceEntityRef.current === overlay && overlay?.rectangle) {
            overlay.rectangle.material = new Cesium.ImageMaterialProperty({ image: canvas, transparent: true });
            refreshGlobeSurface(viewer);
          }
        }
      } catch {}
    };
    if (!cachedMask) void applyCoastMask();
    return () => { cancelled = true; };
  }, [activeDisplayRange, globeDepthIndex, globeFieldOpacity, globeViewerRef, isTimePlaying, overlayField, showGlobeField, timeIndex, viewMode]);

  useEffect(() => {
    const viewer = globeViewerRef.current;
    if (!viewer || viewer.isDestroyed() || viewMode !== 'globe') return;
    const markers = showObservations ? observations.map((observation) => {
      const entity = viewer.entities.add({
        id: `oceanlens-${observation.id}`,
        position: Cesium.Cartesian3.fromDegrees(observation.longitude, observation.latitude, 3500),
        point: { pixelSize: 9, color: Cesium.Color.fromCssColorString('#f4b860'), outlineColor: Cesium.Color.fromCssColorString('#07121e'), outlineWidth: 3, distanceDisplayCondition: new Cesium.DistanceDisplayCondition(0, 6_000_000), scaleByDistance: new Cesium.NearFarScalar(200_000, 1.2, 6_000_000, 0.65) },
        label: { text: observation.id.replace(/^osmc-/, '').replace(/-\d{8}T\d{4}$/, ''), font: '600 12px "JetBrains Mono", monospace', fillColor: Cesium.Color.fromCssColorString('#ffe0a6'), showBackground: true, backgroundColor: Cesium.Color.fromCssColorString('#06111ee8'), backgroundPadding: new Cesium.Cartesian2(7, 5), pixelOffset: new Cesium.Cartesian2(0, -22), distanceDisplayCondition: new Cesium.DistanceDisplayCondition(0, 2_600_000), translucencyByDistance: new Cesium.NearFarScalar(300_000, 1, 2_600_000, 0) },
      });
      (entity as Cesium.Entity & { observationData: ObservationSummary }).observationData = observation;
      return entity;
    }) : [];
    const removeObservationSelectionListener = viewer.selectedEntityChanged.addEventListener((entity) => {
      const observation = (entity as Cesium.Entity & { observationData?: ObservationSummary } | undefined)?.observationData;
      if (observation) onOpenCompare(observation.id);
    });
    const currentArrows = !forecastSummary && showCurrents && currentStyle === 'arrows' ? vectors.map((vector, index) => {
      const scale = 0.72 / Math.max(0.15, vector.speed);
      const endLatitude = vector.latitude + vector.v * scale;
      const endLongitude = vector.longitude + vector.u * scale / Math.max(0.3, Math.cos(vector.latitude * Math.PI / 180));
      const confidence = vector.observation_confidence ?? 0;
      const colour = Cesium.Color.fromCssColorString(confidence > 0.2 ? '#ffe178f2' : '#5efff0d9');
      const material = new Cesium.PolylineArrowMaterialProperty(colour);
      return viewer.entities.add({ id: `oceanlens-current-${index}`, polyline: { positions: Cesium.Cartesian3.fromDegreesArrayHeights([vector.longitude, vector.latitude, 8_000, endLongitude, endLatitude, 8_000]), width: confidence > 0.2 ? 2.4 : 1.65, clampToGround: false, arcType: Cesium.ArcType.GEODESIC, distanceDisplayCondition: new Cesium.DistanceDisplayCondition(0, 14_000_000), material, depthFailMaterial: material } });
    }) : [];
    refreshGlobeSurface(viewer);
    return () => { removeObservationSelectionListener(); if (!viewer.isDestroyed()) { markers.forEach((marker) => viewer.entities.remove(marker)); currentArrows.forEach((arrow) => viewer.entities.remove(arrow)); viewer.scene.requestRender(); } };
  }, [currentStyle, forecastSummary, globeViewerRef, observations, onOpenCompare, showCurrents, showObservations, vectors, viewMode]);

  useEffect(() => {
    const viewer = globeViewerRef.current;
    if (!viewer || viewer.isDestroyed() || viewMode !== 'globe' || !showInstruments || !instrumentCatalog) return;
    let cancelled = false;
    const source = new Cesium.CustomDataSource('global-ocean-observing-network');
    void viewer.dataSources.add(source);
    const renderInstruments = () => {
      if (cancelled || viewer.isDestroyed()) return;
      const altitude = viewer.camera.positionCartographic.height;
      const cellDegrees = altitude > 8_000_000 ? 10 : altitude > 3_200_000 ? 5 : 0;
      const rectangle = viewer.camera.computeViewRectangle(viewer.scene.globe.ellipsoid);
      const visible = instrumentCatalog.instruments.filter((instrument) =>
        !hiddenInstrumentTypes.has(instrument.platform_type) &&
        (!rectangle || Cesium.Rectangle.contains(rectangle, Cesium.Cartographic.fromDegrees(instrument.longitude, instrument.latitude))));
      const groups = new Map<string, OceanInstrument[]>();
      for (const instrument of visible) {
        const key = cellDegrees === 0 ? instrument.id : `${Math.floor((instrument.longitude + 180) / cellDegrees)}:${Math.floor((instrument.latitude + 90) / cellDegrees)}`;
        const group = groups.get(key);
        if (group) group.push(instrument); else groups.set(key, [instrument]);
      }
      source.entities.suspendEvents();
      source.entities.removeAll();
      for (const [key, group] of groups) {
        const first = group[0];
        const latitude = group.reduce((total, instrument) => total + instrument.latitude, 0) / group.length;
        const longitude = group.reduce((total, instrument) => total + instrument.longitude, 0) / group.length;
        const typeCounts = new Map<string, number>();
        for (const instrument of group) typeCounts.set(instrument.platform_type, (typeCounts.get(instrument.platform_type) ?? 0) + 1);
        const dominantType = [...typeCounts].sort((left, right) => right[1] - left[1])[0][0];
        const grouped = group.length > 1;
        const size = grouped ? group.length > 50 ? 30 : 27 : 21;
        const entity = source.entities.add({
          id: grouped ? `ocean-group-${cellDegrees}-${key}` : `ocean-instrument-${first.id}`,
          name: grouped ? `${group.length} observing platforms` : first.name,
          position: Cesium.Cartesian3.fromDegrees(longitude, latitude, 2_500),
          billboard: {
            image: grouped ? clusterIcon(size, group.length > 999 ? `${(group.length / 1000).toFixed(1)}k` : String(group.length), instrumentColour(dominantType), typeCounts.size > 1) : instrumentIcon(first.platform_type),
            width: size,
            height: size,
            verticalOrigin: Cesium.VerticalOrigin.CENTER,
            eyeOffset: new Cesium.Cartesian3(0, 0, -12_000),
            scaleByDistance: new Cesium.NearFarScalar(150_000, 1.45, 20_000_000, 0.72),
          },
        }) as Cesium.Entity & { instrumentData?: OceanInstrument; groupLocation?: { longitude: number; latitude: number } };
        if (grouped) entity.groupLocation = { longitude, latitude }; else entity.instrumentData = first;
      }
      source.entities.resumeEvents();
      viewer.scene.requestRender();
    };
    renderInstruments();
    const removeCameraListener = viewer.camera.moveEnd.addEventListener(renderInstruments);
    const removeSelectionListener = viewer.selectedEntityChanged.addEventListener((entity) => {
      const selected = entity as Cesium.Entity & { instrumentData?: OceanInstrument; groupLocation?: { longitude: number; latitude: number } } | undefined;
      if (selected?.groupLocation) {
        viewer.camera.flyTo({ destination: Cesium.Cartesian3.fromDegrees(selected.groupLocation.longitude, selected.groupLocation.latitude, 2_000_000) });
        return;
      }
      const instrument = selected?.instrumentData;
      if (instrument) setSelectedInstrument(instrument);
    });
    return () => {
      cancelled = true;
      removeCameraListener();
      removeSelectionListener();
      if (!viewer.isDestroyed()) {
        viewer.dataSources.remove(source, true);
        viewer.scene.requestRender();
      }
    };
  }, [globeViewerRef, hiddenInstrumentTypes, instrumentCatalog, showInstruments, viewMode]);

  const activeVariable = useMemo(() => dataset?.variables.find((item) => item.id === variable), [dataset, variable]);
  const visibleInstrumentCount = useMemo(() => instrumentCatalog?.instruments.reduce((count, instrument) => count + (hiddenInstrumentTypes.has(instrument.platform_type) ? 0 : 1), 0) ?? 0, [hiddenInstrumentTypes, instrumentCatalog]);
  const observationSupportedVectors = useMemo(() => vectors.reduce((count, vector) => count + ((vector.observation_confidence ?? 0) > 0.2 ? 1 : 0), 0), [vectors]);
  const selectedInstrumentProfile = useMemo(() => selectedInstrument ? observations.find((observation) => observation.id.toLowerCase().startsWith(`osmc-${selectedInstrument.network_id.toLowerCase()}-`)) : undefined, [observations, selectedInstrument]);
  const timeWindowHours = dataset && dataset.times.length > 1 ? (new Date(dataset.times.at(-1)!).getTime() - new Date(dataset.times[0]).getTime()) / 3_600_000 : 0;
  const selectedTime = dataset ? new Date(new Date(dataset.times[0]).getTime() + timeOffsetHours * 3_600_000) : null;
  const sourceFramesInRange = dataset?.times.filter((instant) => {
    const hours = (new Date(instant).getTime() - new Date(dataset.times[0]).getTime()) / 3_600_000;
    return hours >= rangeStartHours && hours <= rangeEndHours;
  }) ?? [];
  const region = isGlobal ? 'global' : 'indian';
  const globalHourlyAvailable = datasets.some((item) => item.id === 'copernicus-glo12-global-hourly-overview');
  const globalNativeAvailable = datasets.some((item) => item.id === 'copernicus-glo12-global-surface');
  const sourceCadenceHours = dataset && dataset.times.length > 1 ? (new Date(dataset.times[1]).getTime() - new Date(dataset.times[0]).getTime()) / 3_600_000 : null;
  const chooseTime = (hours: number) => {
    if (!dataset) return;
    playbackRequestVersion.current += 1;
    setIsPreparingPlayback(false);
    const bounded = Math.max(0, Math.min(timeWindowHours, hours));
    const target = new Date(dataset.times[0]).getTime() + bounded * 3_600_000;
    setIsTimePlaying(false);
    setForecastSummary(null);
    setForecastField(null);
    setForecastFlowGrid(null);
    setTimeOffsetHours(bounded);
    setTimeIndex(dataset.times.reduce((best, instant, index) => Math.abs(new Date(instant).getTime() - target) < Math.abs(new Date(dataset.times[best]).getTime() - target) ? index : best, 0));
  };
  const playTimeline = async () => {
    if (isTimePlaying) {
      const currentIndex = playbackPositionRef.current;
      if (dataset && currentIndex != null) {
        setTimeIndex(currentIndex);
        setTimeOffsetHours((new Date(dataset.times[currentIndex]).getTime() - new Date(dataset.times[0]).getTime()) / 3_600_000);
      }
      setIsTimePlaying(false);
      return;
    }
    if (!dataset || sourceFramesInRange.length < 2 || isPreparingPlayback) return;
    const requestVersion = ++playbackRequestVersion.current;
    setIsPreparingPlayback(true);
    setFieldError(null);
    setForecastSummary(null);
    setForecastField(null);
    setForecastFlowGrid(null);
    const firstTime = new Date(dataset.times[0]).getTime();
    const firstFrame = new Date(sourceFramesInRange[0]).getTime();
    const lastFrame = new Date(sourceFramesInRange.at(-1)!).getTime();
    const selectedTimeMs = firstTime + timeOffsetHours * 3_600_000;
    const playbackStartMs = selectedTimeMs < firstFrame || selectedTimeMs >= lastFrame ? firstFrame : selectedTimeMs;
    const firstIndex = dataset.times.findIndex((instant) => new Date(instant).getTime() >= playbackStartMs);
    try {
      playbackCanvasesRef.current.clear();
      playbackFlowGridsRef.current.clear();
      playbackPendingRef.current.clear();
      playbackFlowPendingRef.current.clear();
      playbackCenterRef.current = contrastCenter;
      playbackRangeRef.current = sourceDisplayRange ?? await scientificApi.displayRange(dataset.id, variable, globeDepthIndex).catch(() => null);
      const firstHours = (new Date(dataset.times[firstIndex]).getTime() - firstTime) / 3_600_000;
      const firstField = await scientificApi.field(dataset.id, variable, firstIndex, effectiveObservationCorrection, firstHours);
      const playbackDepthM = firstField.depths_m[globeDepthIndex] ?? firstField.depths_m[0];
      const preloadEnd = Math.min(dataset.times.length, firstIndex + 48);
      const pending: Promise<unknown>[] = [];
      const fieldPromises = new Map<number, Promise<VolumeField>>();
      for (let index = firstIndex; index < preloadEnd; index += 1) {
        const hours = (new Date(dataset.times[index]).getTime() - firstTime) / 3_600_000;
        if (hours > rangeEndHours) break;
        const fieldPromise = scientificApi.field(dataset.id, variable, index, effectiveObservationCorrection, hours);
        fieldPromises.set(index, fieldPromise);
        pending.push(fieldPromise);
      }
      if (showCurrents && currentStyle === 'trails' && playbackDepthM != null) {
        for (let index = firstIndex; index < Math.min(dataset.times.length, firstIndex + 96); index += 1) {
          const hours = (new Date(dataset.times[index]).getTime() - firstTime) / 3_600_000;
          if (hours > rangeEndHours) break;
          pending.push(scientificApi.flowGrid(dataset.id, index, playbackDepthM, effectiveObservationCorrection, hours).then((grid) => { playbackFlowGridsRef.current.set(index, grid); }));
        }
      }
      await Promise.all(pending);
      if (playbackRequestVersion.current !== requestVersion) return;
      const flowCanvas = globeViewerRef.current?.container.querySelector<HTMLCanvasElement>('canvas[data-oceanlens-flow]');
      if (flowCanvas) {
        flowCanvas.dataset.preloadedGrids = String(playbackFlowGridsRef.current.size);
      }
      if (viewMode === 'globe' && showGlobeField) {
        for (const [index, fieldPromise] of fieldPromises) {
          const nextField = await fieldPromise;
          const localRange = isGlobal && globalContrastMode === 'local' && playbackCenterRef.current ? localOceanRange(nextField, globeDepthIndex, playbackCenterRef.current) : null;
          playbackCanvasesRef.current.set(index, surfaceCanvas(nextField, globeDepthIndex, localRange ?? playbackRangeRef.current, globeFieldOpacity));
        }
        const firstCanvas = playbackCanvasesRef.current.get(firstIndex);
        const viewer = globeViewerRef.current;
        const rectangle = surfaceEntityRef.current?.rectangle;
        if (firstField && firstCanvas && viewer && !viewer.isDestroyed() && rectangle) {
          rectangle.coordinates = new Cesium.ConstantProperty(Cesium.Rectangle.fromDegrees(firstField.longitudes[0], firstField.latitudes[0], firstField.longitudes.at(-1)!, firstField.latitudes.at(-1)!));
          rectangle.material = new Cesium.ImageMaterialProperty({ image: firstCanvas, transparent: true });
          refreshGlobeSurface(viewer);
        }
      }
      setTimeIndex(firstIndex);
      playbackPositionRef.current = firstIndex;
      const firstFlowGrid = playbackFlowGridsRef.current.get(firstIndex);
      if (firstFlowGrid) { activeFlowGridRef.current = firstFlowGrid; setFlowGrid(firstFlowGrid); }
      setField(firstField);
      setTimeOffsetHours((new Date(dataset.times[firstIndex]).getTime() - firstTime) / 3_600_000);
      setIsTimePlaying(true);
    } catch (reason) {
      if (playbackRequestVersion.current === requestVersion) setFieldError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      if (playbackRequestVersion.current === requestVersion) setIsPreparingPlayback(false);
    }
  };
  const loadRequestedRange = async () => {
    if (!dataset) return;
    setSourceWindowError(null);
    const startMs = new Date(requestedStart).getTime();
    const endMs = new Date(requestedEnd).getTime();
    if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) {
      setSourceWindowError('Choose a valid start and end time, with the end after the start.');
      return;
    }
    const sourceHourMs = 3_600_000;
    const start = Math.floor(startMs / sourceHourMs) * sourceHourMs;
    const end = Math.ceil(endMs / sourceHourMs) * sourceHourMs;
    if (end - start > 240 * sourceHourMs) {
      setSourceWindowError('A source request can cover at most 240 hourly intervals.');
      return;
    }
    const first = new Date(dataset.times[0]).getTime();
    const last = new Date(dataset.times.at(-1)!).getTime();
    if (dataset.times.length > 1 && start >= first && end <= last) {
      const startHours = (start - first) / sourceHourMs;
      const endHours = (end - first) / sourceHourMs;
      setRangeStartHours(startHours);
      setRangeEndHours(endHours);
      chooseTime(startHours);
      return;
    }
    try {
      const status = await scientificApi.requestSourceWindow(region, new Date(start).toISOString(), new Date(end).toISOString());
      if (status.status === 'ready') {
        const catalog = await scientificApi.datasets();
        const nextDataset = catalog.find((item) => item.id === status.dataset_id);
        if (!nextDataset) throw new Error('Downloaded source window is not yet in the catalog. Retry loading the range.');
        setDatasets(catalog);
        setDataset(nextDataset);
      } else if (status.status === 'running') {
        setSourceWindowJob(status);
      } else {
        setSourceWindowError(status.detail ?? 'Could not start the source-window download.');
      }
    } catch (reason) {
      setSourceWindowError(reason instanceof Error ? reason.message : String(reason));
    }
  };
  const openVolume = () => {
    if (dataset && dataset.depth_range_m[1] <= dataset.depth_range_m[0]) {
      const multiDepth = datasets.find((item) => item.id === 'copernicus-glo12-indian-history-15d') ?? datasets.find((item) => item.id === 'copernicus-glo12-indian-operational');
      if (!multiDepth) return;
      globeDatasetBeforeVolume.current = dataset.id;
      setDataset(multiDepth);
    }
    setViewMode('volume');
  };
  const openGlobe = () => {
    if (region === 'indian') {
      setDataset(datasets.find((item) => item.id === globeDatasetBeforeVolume.current) ?? datasets.find((item) => item.id === 'copernicus-glo12-indian-hourly-surface') ?? dataset);
      globeDatasetBeforeVolume.current = null;
    }
    setViewMode('globe');
  };
  const runForecast = () => {
    if (dataset?.id !== 'copernicus-glo12-indian-hourly-surface') return;
    setForecastBusy(true);
    setForecastError(null);
    scientificApi.nextDayForecast().then((prediction) => {
      if (prediction.source_checksum !== dataset.checksum) throw new Error('The source changed while the forecast was prepared. Reload the data.');
      setIsTimePlaying(false);
      setCurrentStyle('trails');
      setForecastLead(1);
      setForecastSummary(prediction);
    }).catch((reason) => setForecastError(reason.message)).finally(() => setForecastBusy(false));
  };
  const forecastMetric = forecastSummary?.validation[variable]?.[String(([1, 6, 12, 24] as const).reduce((best, lead) => Math.abs(lead - forecastLead) < Math.abs(best - forecastLead) ? lead : best, 1))];
  if (error) return <WorkspaceError message={error} />;

  return (
    <main className={`pointer-events-none absolute inset-x-0 top-[68px] bottom-0 z-10 flex overflow-hidden border-t border-[#24394a] text-[#e9f1f7] ${viewMode === 'volume' ? 'bg-[#07121e] shadow-2xl' : 'bg-transparent'}`}>
      <aside className="pointer-events-auto ml-4 mt-3 mb-3 w-[300px] shrink-0 overflow-y-auto rounded-xl border border-[#24394a] bg-[#0d1d2b]/95 p-4 backdrop-blur-xl">
        <h1 className="text-lg font-semibold">{viewMode === 'globe' ? 'Explore the global ocean' : 'Explore the water column'}</h1>
        <p className="mt-1 text-xs leading-5 text-[#9db1c2]">{viewMode === 'globe' ? 'Rotate Earth, choose a region, then inspect its available source depths.' : 'Data-driven volume inspection with physical coordinates and masks.'}</p>
        <div className="mt-4 grid grid-cols-2 rounded-lg border border-[#294357] p-1">
          <button onClick={openGlobe} className={`rounded-md py-2 text-[11px] ${viewMode === 'globe' ? 'bg-[#36d9cc] font-semibold text-[#041116]' : 'text-[#9db1c2]'}`}>Global globe</button>
          <button disabled={region === 'global'} title={region === 'global' ? 'This global source contains one surface level; multi-depth volume is not available.' : undefined} onClick={openVolume} className={`rounded-md py-2 text-[11px] disabled:cursor-not-allowed disabled:opacity-40 ${viewMode === 'volume' ? 'bg-[#36d9cc] font-semibold text-[#041116]' : 'text-[#9db1c2]'}`}>3D volume</button>
        </div>
        <ControlLabel label="Selection" />
        <select aria-label="Ocean region" className="scientific-input mt-1" value={region} onChange={(event) => { if (event.target.value === 'global') setViewMode('globe'); setDataset(datasets.find((item) => item.id === (event.target.value === 'global' ? globalHourlyAvailable ? 'copernicus-glo12-global-hourly-overview' : 'copernicus-glo12-global-surface' : 'copernicus-glo12-indian-hourly-surface')) ?? datasets.find((item) => item.id === 'copernicus-glo12-indian-history-15d') ?? datasets.find((item) => item.id === 'copernicus-glo12-indian-operational') ?? null); }}>
          <option value="indian">Indian subcontinent</option>
          {(globalHourlyAvailable || globalNativeAvailable) && <option value="global">Global ocean</option>}
        </select>
        {region === 'global' && globalHourlyAvailable && globalNativeAvailable && <label className="mt-3 block text-[10px] text-[#9db1c2]">Global source<select aria-label="Global ocean source" className="scientific-input mt-1" value={dataset?.id} onChange={(event) => setDataset(datasets.find((item) => item.id === event.target.value) ?? null)}><option value="copernicus-glo12-global-hourly-overview">Hourly overview · sampled 1° grid</option><option value="copernicus-glo12-global-surface">Native 1/12° · one source time</option>{dataset?.id.startsWith('window-global-') && <option value={dataset.id}>Selected hourly window · sampled 1° grid</option>}</select></label>}
        {dataset && <p className="mt-2 text-[10px] leading-4 text-[#7890a2]">{dataset.times.length > 1 ? `${dataset.times.length} source frames · ${sourceCadenceHours} h cadence · ${new Date(dataset.times[0]).toLocaleDateString()}–${new Date(dataset.times.at(-1)!).toLocaleDateString()}` : 'One source frame · no time animation available'}</p>}
        {dataset && <div className="mt-3 space-y-2 text-[10px] text-[#92a9b9]">
          <label className="block">Start date and time<input aria-label="Ocean start date and time" className="scientific-input mt-1" type="datetime-local" value={requestedStart} onChange={(event) => setRequestedStart(event.target.value)}/></label>
          <label className="block">End date and time<input aria-label="Ocean end date and time" className="scientific-input mt-1" type="datetime-local" value={requestedEnd} onChange={(event) => setRequestedEnd(event.target.value)}/></label>
          <button onClick={() => { void loadRequestedRange(); }} disabled={sourceWindowJob?.status === 'running'} className="w-full rounded-lg bg-[#36d9cc] py-2 text-[11px] font-semibold text-[#041116] disabled:opacity-50">{sourceWindowJob?.status === 'running' ? 'Downloading source hours…' : 'Load source hours'}</button>
          {sourceWindowJob?.status === 'running' && <p role="status" className="text-[10px] text-[#79dcd5]">{sourceWindowJob.progress ?? 'Connecting to Copernicus and preparing source fields'}</p>}
          {sourceWindowError && <p role="alert" className="rounded-md border border-amber-500/40 bg-[#261d0c]/90 p-2 text-amber-100">{sourceWindowError}</p>}
          <p className="leading-4 text-[#71899a]">{sourceFramesInRange.length} downloaded frames in range. Missing hours are fetched from Copernicus in the background, up to 10 days per request. Times round outward to source UTC hours. {region === 'global' ? 'Global playback uses a sampled 1° overview.' : 'Indian playback uses the native 1/12° regional grid.'}</p>
        </div>}
        {viewMode === 'globe' && <><ControlLabel label="Open-source basemap"/><select className="scientific-input mt-1" value={basemapId} onChange={(event) => onBasemapChange(event.target.value as BasemapId)}>{BASEMAP_OPTIONS.map((option) => <option key={option.id} value={option.id}>{option.name}</option>)}</select><p className="mt-2 text-[10px] leading-4 text-[#7890a2]">{BASEMAP_OPTIONS.find((option) => option.id === basemapId)?.description}</p></>}
        <ControlLabel label="Heatmap" />
        <select className="scientific-input mt-1" value={variable} onChange={(event) => { setField(null); setVariable(event.target.value); }}>
          {dataset?.variables.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
        </select>
        {fieldError && <div role="alert" className="mt-3 rounded-lg border border-amber-500/40 bg-[#261d0c]/90 p-2.5 text-[10px] leading-4 text-amber-100"><div>Field unavailable: {fieldError}</div><button onClick={() => setFieldRequestVersion((version) => version + 1)} className="mt-2 font-semibold text-[#6eece3]">Retry field</button></div>}
        {viewMode === 'globe' ? <>
          <Slider label="Analysis depth" value={Math.min(globeDepthIndex, Math.max(0, (field?.depths_m.length ?? 1) - 1))} min={0} max={Math.max(0, (field?.depths_m.length ?? 1) - 1)} step={1} onChange={setGlobeDepthIndex} valueLabel={`${field?.depths_m[globeDepthIndex]?.toFixed(1) ?? '—'} m`}/>
          <p className="mt-1 text-[9px] text-[#71899a]">{field?.depths_m.length ?? 0} source depth levels available in this selection.</p>
          <div className="mt-4 rounded-xl border border-[#27445a] bg-[#071723]/90 p-3">
            <div className="mb-2 text-[10px] font-semibold uppercase tracking-[0.12em] text-[#7794a7]">Scientific overlays</div>
            <label className="flex items-center gap-2 text-xs text-[#c3d1dc]"><input type="checkbox" checked={showGlobeField} onChange={(event) => setShowGlobeField(event.target.checked)} className="accent-[#36d9cc]"/><span>{activeVariable?.label ?? 'Scientific'} heatmap</span><span className={`ml-auto font-mono text-[9px] ${showGlobeField ? 'text-[#6edfd8]' : 'text-[#627989]'}`}>{showGlobeField ? 'ON' : 'OFF'}</span></label>
            <label className="mt-3 flex items-center gap-2 text-xs text-[#c3d1dc]"><input aria-label="Show ocean currents" type="checkbox" checked={showCurrents} onChange={(event) => setShowCurrents(event.target.checked)} className="accent-[#36d9cc]"/><span>Ocean currents</span></label>
            {showCurrents && <>
              <div className="mt-3 flex gap-1">{(['trails', 'arrows'] as const).map((style) => <button key={style} aria-pressed={currentStyle === style} onClick={() => setCurrentStyle(style)} className={`flex-1 rounded border px-2 py-1.5 text-[10px] ${currentStyle === style ? 'border-[#36d9cc] text-[#82eee5]' : 'border-[#294357] text-[#8299aa]'}`}>{style === 'trails' ? 'Flow trails' : 'Vector arrows'}</button>)}</div>
              <Slider label={currentStyle === 'trails' ? 'Trail density' : 'Vector sampling target'} value={currentDensity} min={24} max={108} step={6} onChange={setCurrentDensity} valueLabel={currentStyle === 'trails' ? `${trailCount.toLocaleString()} max` : `${currentDensity} × ${currentDensity}`}/>
              {currentStyle === 'trails' ? <>
                <label className="mt-2 block text-[10px] text-[#9db1c2]">Animation pace<select aria-label="Current animation pace" className="scientific-input mt-1" value={flowAcceleration} onChange={(event) => setFlowAcceleration(Number(event.target.value))}><option value={21600}>6 flow hours / second</option><option value={86400}>24 flow hours / second</option><option value={172800}>48 flow hours / second</option></select></label>
                <p className="mt-2 text-[9px] leading-4 text-[#91a8b9]">{flowError ? `Currents unavailable: ${flowError}` : !activeFlowGrid ? 'Loading velocity grid…' : `${activeFlowGrid.longitudes.length} × ${activeFlowGrid.latitudes.length} velocity grid · ${activeFlowGrid.depth_m.toFixed(1)} m. Faster currents move faster. Accelerated display; not particle trajectories.`}</p>
                {activeFlowGrid && <p className="mt-1 text-[9px] text-[#70899a]">{activeFlowGrid.correction_status}. Land and missing-data cells stop trails.</p>}
              </> : <div className="mt-1 flex justify-between font-mono text-[8px] text-[#70899a]"><span>GLO12 analysis</span><span>{observationSupportedVectors.toLocaleString()} locally supported</span></div>}
            </>}
          </div>
          <label className="mt-3 flex items-start gap-2 rounded-lg border border-[#31516a] bg-[#0a1c29] p-2.5 text-[10px] leading-4 text-[#c3d1dc]"><input type="checkbox" checked={effectiveObservationCorrection} disabled={!correctionSupported} onChange={(event) => setObservationCorrected(event.target.checked)} className="mt-0.5 accent-[#36d9cc] disabled:opacity-40"/><span><b className="block text-[#dceaf2]">Measurement-assisted analysis</b>{correctionSupported ? 'Locally correct GLO12 with timestamped, depth-matched NOAA OSMC observations.' : 'Source fields shown without experimental local correction.'}</span></label>
          {field?.observation_correction?.requested && <div className={`mt-2 rounded-lg border px-2.5 py-2 text-[9px] leading-4 ${field.observation_correction.applied ? 'border-emerald-400/25 bg-emerald-400/5 text-[#a9d8c8]' : 'border-amber-400/25 bg-amber-400/5 text-amber-100'}`}><div className="flex justify-between gap-2"><span>{field.observation_correction.applied ? 'Correction active' : 'Base analysis retained'}</span><span className="font-mono">{field.observation_correction.used_observations} observations</span></div><p className="mt-1 text-[#7794a7]">{field.observation_correction.warning}</p></div>}
          <label className="mt-3 flex items-center gap-2 text-xs text-[#c3d1dc]"><input type="checkbox" checked={showInstruments} onChange={(event) => setShowInstruments(event.target.checked)} className="accent-[#36d9cc]"/> Global observing network</label>
          <div className="mt-3 rounded-xl border border-[#27445a] bg-[#071723]/90 p-3">
            <div className="flex items-center justify-between"><span className="flex items-center gap-2 text-[11px] font-semibold text-[#dceaf2]"><RadioTower size={13} className="text-[#45e4dd]"/>Live platforms</span><span className="font-mono text-[11px] text-[#72eee6]">{instrumentCatalog ? `${visibleInstrumentCount.toLocaleString()} / ${instrumentCatalog.total.toLocaleString()}` : 'loading'}</span></div>
            <div className="mt-2 flex items-center justify-between border-t border-[#21394b] pt-2 text-[9px]"><span className="text-[#7890a2]">Device layers</span><span className="flex gap-2"><button onClick={() => setHiddenInstrumentTypes(new Set())} className="text-[#68e9df] hover:text-white">Show all</button><button onClick={() => setHiddenInstrumentTypes(new Set(Object.keys(instrumentCatalog?.by_type ?? {})))} className="text-[#91a6b5] hover:text-white">Hide all</button></span></div>
            <div className="mt-2 grid grid-cols-2 gap-1">
              {instrumentLegend(instrumentCatalog).map((item) => { const visible = !hiddenInstrumentTypes.has(item.type); return <button key={item.type} onClick={() => toggleInstrumentType(item.type)} aria-pressed={visible} className={`flex min-w-0 items-center gap-1 rounded-md border px-1 py-1 text-left text-[8px] transition ${visible ? 'border-[#28485b] bg-[#0d2432] text-[#b8cbd7]' : 'border-transparent bg-[#08131d] text-[#536a79] opacity-60'}`}><img src={instrumentIcon(item.type)} className={`h-4 w-4 shrink-0 ${visible ? '' : 'grayscale'}`} alt=""/><span className="truncate">{instrumentTypeLabel(item.type)}</span><span className="ml-auto font-mono">{item.count}</span></button>; })}
            </div>
            {instrumentError && <p className="mt-2 text-[9px] text-amber-300">Catalog unavailable: {instrumentError}</p>}
            {instrumentCatalog && <p className="mt-3 border-t border-[#21394b] pt-2 text-[9px] leading-4 text-[#7890a2]">Select device families here. Zooming closer replaces clusters with individual scientific symbols.</p>}
          </div>
          {region === 'global' && <label className="mt-3 block text-[10px] text-[#9db1c2]">Color scale<select aria-label="Global heatmap color scale" className="scientific-input mt-1" value={globalContrastMode} onChange={(event) => setGlobalContrastMode(event.target.value as 'local' | 'global')}><option value="local">Local ocean contrast</option><option value="global">Fixed global range</option></select><span className="mt-1 block leading-4 text-[#7890a2]">Local contrast rescales colors around the map center; legend values remain physical and update as you move.</span></label>}
          <Slider label="Field opacity" value={globeFieldOpacity} min={0} max={1} step={0.02} onChange={setGlobeFieldOpacity} valueLabel={globeFieldOpacity.toFixed(2)}/>
          <div className="mt-5 rounded-xl border border-[#36d9cc]/30 bg-[#102b31] p-3"><div className="text-xs font-semibold text-[#c8f3ef]">{region === 'global' ? 'Global surface source' : 'Indian Ocean analysis domain'}</div><p className="mt-1 text-[10px] leading-4 text-[#91bdb9]">{region === 'global' ? dataset?.id === 'copernicus-glo12-global-hourly-overview' || dataset?.id.startsWith('window-global-') ? 'Hourly Copernicus fields sampled every 12th native cell for global playback. This overview cannot resolve coastal or mesoscale features; choose the native snapshot for spatial detail.' : 'Native 1/12° horizontal grid; only one downloaded depth and time. Multi-depth global data is not yet loaded.' : dataset ? `${dataset.longitude_range[0].toFixed(0)}–${dataset.longitude_range[1].toFixed(0)}° longitude · ${dataset.latitude_range[0].toFixed(0)}–${dataset.latitude_range[1].toFixed(0)}° latitude · ${field?.depths_m.length ?? 0} depth levels` : 'Loading source domain…'}</p>{region !== 'global' && <button onClick={openVolume} className="mt-3 w-full rounded-lg bg-[#36d9cc] py-2 text-xs font-semibold text-[#041116]">Open available depths →</button>}</div>
        </> : <><ControlLabel label="Display" />
        <div className="mt-1 grid grid-cols-3 rounded-lg border border-[#294357] p-1">
          {([['volume', Box], ['slice', Scissors], ['isosurface', Layers3]] as const).map(([mode, Icon]) => (
            <button key={mode} onClick={() => setDisplayMode(mode)} className={`flex flex-col items-center gap-1 rounded-md py-2 text-[10px] capitalize ${displayMode === mode ? 'bg-[#36d9cc] text-[#041116]' : 'text-[#9db1c2] hover:bg-white/5'}`}><Icon size={14}/>{mode}</button>
          ))}
        </div>
        <Slider label={displayMode === 'slice' ? 'Slice depth' : 'Scalar threshold'} value={threshold} min={0} max={1} step={0.01} onChange={setThreshold} valueLabel={displayMode === 'slice' ? `${field?.depths_m[Math.min((field?.depths_m.length ?? 1) - 1, Math.round(threshold * ((field?.depths_m.length ?? 1) - 1)))].toFixed(0) ?? '—'} m` : `${Math.round(threshold * 100)}%`} />
        <Slider label="Volume opacity" value={opacity} min={0.1} max={1} step={0.01} onChange={setOpacity} valueLabel={opacity.toFixed(2)} />
        <Slider label="Vertical scale" value={exaggeration} min={25} max={110} step={1} onChange={setExaggeration} valueLabel={`${exaggeration}%`} />
        <div className="mt-5 border-t border-[#24394a] pt-4">
          <div className="flex items-center gap-2 text-sm font-medium"><Waves size={15} className="text-[#36d9cc]"/>Scientific layers</div>
          <div className="mt-3 flex items-center gap-2 text-xs text-[#c3d1dc]"><span className="text-emerald-400">✓</span> Wet-cell mask enforced</div>
          <div className="mt-2 flex items-center gap-2 text-xs text-[#c3d1dc]"><span className="text-emerald-400">✓</span> Bathymetry reference grid</div>
          <label className="mt-2 flex items-center gap-2 text-xs text-[#c3d1dc]"><input type="checkbox" checked={showObservations} onChange={(event) => setShowObservations(event.target.checked)} className="accent-[#36d9cc]"/> Observation markers</label>
        </div>
        </>}
      </aside>
      <section className={`relative min-w-0 flex-1 ${viewMode === 'volume' ? 'pointer-events-auto' : 'pointer-events-none'}`}>
        <div className="absolute left-5 top-4 z-10">
          <h2 className="text-xl font-semibold drop-shadow-[0_2px_8px_#000]">{viewMode === 'globe' ? 'Global ocean context' : `Indian Ocean / ${activeVariable?.label ?? 'Field'}`}</h2>
          <p className="mt-1 font-mono text-xs text-[#b7c9d5] drop-shadow-[0_2px_6px_#000]">{viewMode === 'globe' ? 'Drag to rotate · scroll to zoom · source-grid coast mask' : `${dataset?.latitude_range[0] ?? '—'}–${dataset?.latitude_range[1] ?? '—'}° · ${dataset?.longitude_range[0] ?? '—'}–${dataset?.longitude_range[1] ?? '—'}° · ${field?.depths_m.map((depth) => depth.toFixed(0)).join(' / ') ?? '—'} m`}</p>
        </div>
        {viewMode === 'volume' && <><button onClick={openGlobe} className="absolute right-5 top-4 z-10 flex items-center gap-2 rounded-lg border border-[#294357] bg-[#0a1723]/90 px-3 py-2 text-xs text-[#c8d7e2]"><RotateCcw size={14}/>Back to globe</button>
        {field ? <VolumeRenderer field={field} opacity={opacity} threshold={threshold} displayMode={displayMode} verticalExaggeration={exaggeration}/> : <div className="absolute inset-0 flex items-center justify-center text-sm text-[#9db1c2]"><Loader2 className="mr-2 animate-spin"/>Preparing volume texture…</div>}
        {showObservations && observations.map((observation) => <button key={observation.id} onClick={() => onOpenCompare(observation.id)} title={`Open ${observation.id}`} className="absolute z-10 flex items-center gap-1.5 text-[10px] text-[#ffd18b]" style={{ left: `${20 + ((observation.longitude - 65) / 25) * 55}%`, top: `${25 + ((20 - observation.latitude) / 25) * 38}%` }}><span className="h-3 w-3 rounded-full border-2 border-[#f4b860] bg-[#07121e] shadow-[0_0_0_4px_rgb(244_184_96_/_16%)]"/><span className="rounded bg-[#07121e]/80 px-1.5 py-0.5 font-mono">{observation.id.replace(/^osmc-/, '').replace(/-\d{8}T\d{4}$/, '')}</span></button>)}
        {dataset?.synthetic_warning && <div className="absolute bottom-20 left-5 right-5 flex items-start gap-2 rounded-lg border border-amber-500/40 bg-[#261d0c]/95 px-3 py-2 text-xs text-amber-100"><AlertTriangle size={15} className="mt-0.5 shrink-0 text-amber-400"/><span><b>Synthetic verification fixture.</b> {dataset.synthetic_warning}</span></div>}
        <div className="absolute bottom-5 left-5 w-[360px]">
          <div className="mb-1 flex justify-between text-[10px] text-[#b8c8d4]"><span>{activeVariable?.label}</span><span>{activeVariable?.units}</span></div>
          <div className="h-3 rounded-sm" style={{ background: heatmapGradient(variable) }}/>
          <div className="mt-1 flex justify-between font-mono text-[10px] text-[#9db1c2]"><span>{activeDisplayRange?.minimum.toFixed(1) ?? field?.lower.toFixed(1) ?? '—'}</span><span>{activeDisplayRange?.maximum.toFixed(1) ?? (field ? (field.lower + field.scale * 254).toFixed(1) : '—')}</span></div>
        </div>
        <button onClick={() => onOpenCompare()} className="absolute bottom-5 right-5 rounded-lg bg-[#36d9cc] px-4 py-2 text-xs font-semibold text-[#041116] hover:bg-[#63e5dc]">Compare observations →</button>
        </>}
      </section>
      <aside className="pointer-events-auto hidden w-[320px] shrink-0 overflow-y-auto border-l border-[#24394a] bg-[#0b1926]/95 p-4 backdrop-blur-xl xl:block">
        {selectedInstrument && <InstrumentDetails instrument={selectedInstrument} history={instrumentHistory} onCompare={selectedInstrumentProfile ? () => onOpenCompare(selectedInstrumentProfile.id) : undefined} onClose={() => { setSelectedInstrument(null); setInstrumentHistory(null); }}/>} 
        {viewMode === 'globe' && dataset?.id === 'copernicus-glo12-indian-hourly-surface' && <div className="mb-5 rounded-xl border border-[#36d9cc]/30 bg-[#0b2832]/95 p-3">
          <div className="flex items-center justify-between gap-2"><h3 className="text-sm font-semibold">Predict next 24 hours</h3><span className="rounded bg-[#173c47] px-1.5 py-0.5 font-mono text-[9px] text-[#86e9e0]">EXPERIMENTAL</span></div>
          <p className="mt-2 text-[10px] leading-4 text-[#a3bdc8]">A past-only hourly model. Later source hours are kept out of training and scored against persistence before this forecast is issued.</p>
          {!forecastSummary ? <button onClick={runForecast} disabled={forecastBusy} className="mt-3 w-full rounded-lg bg-[#36d9cc] py-2 text-xs font-semibold text-[#041116] disabled:opacity-60">{forecastBusy ? 'Training and checking…' : 'Train and predict tomorrow'}</button> : <>
            <div className="mt-3 flex items-center justify-between text-[10px]"><span className="text-[#9db1c2]">Issued {new Date(forecastSummary.origin_time).toLocaleString()}</span><button onClick={() => { setForecastSummary(null); setForecastField(null); setForecastFlowGrid(null); }} className="text-[#6be7dc]">Return to source</button></div>
            <div className="mt-3 flex items-center justify-between text-xs"><span>+{forecastLead} h</span><span className="font-mono text-[#88e5de]">{new Date(forecastSummary.hourly[forecastLead - 1].valid_time).toLocaleString()}</span></div>
            <input aria-label="Forecast lead hour" className="mt-2 w-full accent-[#36d9cc]" type="range" min={1} max={24} step={1} value={forecastLead} onChange={(event) => setForecastLead(Number(event.target.value))}/>
            <div className="mt-2 grid grid-cols-3 gap-1 text-center text-[9px]"><div className="rounded bg-[#071b28] p-2">{forecastSummary.hourly[forecastLead - 1].mean_temperature_c.toFixed(2)} °C<span className="mt-1 block text-[#7890a2]">mean temp</span></div><div className="rounded bg-[#071b28] p-2">{forecastSummary.hourly[forecastLead - 1].mean_salinity_pss.toFixed(2)}<span className="mt-1 block text-[#7890a2]">mean PSS</span></div><div className="rounded bg-[#071b28] p-2">{forecastSummary.hourly[forecastLead - 1].mean_speed_m_s.toFixed(2)} m/s<span className="mt-1 block text-[#7890a2]">mean speed</span></div></div>
            <p className="mt-2 text-[9px] leading-4 text-[#a3bdc8]">Held-out {activeVariable?.label.toLowerCase()}: {forecastMetric?.rmse == null ? 'not scored' : `${forecastMetric.rmse.toFixed(3)} ${activeVariable?.units} RMSE`} vs {forecastMetric?.persistence_rmse?.toFixed(3) ?? '—'} persistence. {forecastMetric?.mse_skill_vs_persistence == null ? '' : `${(forecastMetric.mse_skill_vs_persistence * 100).toFixed(0)}% MSE skill.`}</p>
            <p className="mt-1 text-[9px] leading-4 text-[#70899a]">Only {forecastSummary.validation_origins.length} held-out issue times. Reference is Copernicus model output, not independent measurements. Not for emergency decisions.</p>
          </>}
          {forecastError && <p role="alert" className="mt-2 text-[10px] text-amber-200">{forecastError}</p>}
        </div>}
        <h3 className={`${selectedInstrument ? 'mt-6 border-t border-[#24394a] pt-5' : ''} text-sm font-semibold`}>Dataset provenance</h3>
        <dl className="mt-4 space-y-3 text-xs"><Info label="Origin" value={forecastField ? 'experimental forecast' : dataset?.origin_kind === 'forecast' ? 'operational analysis/forecast product' : dataset?.origin_kind ?? '—'}/><Info label="Source" value={dataset?.source_name ?? '—'}/><Info label="Valid time" value={overlayField ? new Date(overlayField.time).toLocaleString() : '—'}/><Info label="Checksum" value={dataset ? dataset.checksum.slice(0, 14) + '…' : '—'}/><Info label="Grid" value={overlayField ? `${overlayField.shape[2]} × ${overlayField.shape[1]} × ${overlayField.shape[0]}` : '—'}/></dl>
        {viewMode === 'globe' && instrumentCatalog && <div className="mt-6 border-t border-[#24394a] pt-5"><h3 className="text-sm font-semibold">Network sources</h3><div className="mt-3 space-y-3">{instrumentCatalog.sources.map((source) => <a key={source.id} href={source.source_url} target="_blank" rel="noreferrer" className="block rounded-lg border border-[#253e51] bg-[#071521]/80 p-2.5 hover:border-[#3e6b82]"><div className="flex items-center justify-between gap-2 text-[10px]"><span className="font-medium text-[#d5e4ec]">{source.label}</span><span className={source.status === 'live' ? 'text-emerald-400' : source.status === 'cached' ? 'text-amber-300' : 'text-red-300'}>{source.status}</span></div><div className="mt-1 font-mono text-[9px] text-[#7f98aa]">{source.count.toLocaleString()} platforms</div></a>)}</div></div>}
      </aside>
      {viewMode === 'globe' && <div className="pointer-events-auto absolute bottom-4 left-[332px] right-[320px] rounded-xl border border-[#24394a] bg-[#071522]/92 px-4 py-3 shadow-[0_18px_60px_rgb(0_0_0_/_35%)] backdrop-blur-xl">
        <div className="flex items-center gap-4">
          <button aria-label={isPreparingPlayback ? 'Buffering source timeline' : isTimePlaying ? 'Pause source timeline' : 'Play source timeline'} disabled={sourceFramesInRange.length < 2 || isPreparingPlayback} onClick={playTimeline} className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#36d9cc] text-[#041116] disabled:cursor-not-allowed disabled:bg-[#29404e] disabled:text-[#738996]">{isPreparingPlayback ? <Loader2 size={13} className="animate-spin"/> : isTimePlaying ? <Pause size={13}/> : <Play size={13}/>}</button>
          <div className="min-w-44"><div ref={playbackTimeLabelRef} data-testid="ocean-playback-time" className="text-[11px] font-medium">{isTimePlaying && selectedTime ? selectedTime.toLocaleString() : overlayField ? new Date(overlayField.time).toLocaleString() : 'Loading field'}</div><div className="mt-1 text-[9px] text-[#7890a2]">{forecastField ? `Experimental +${forecastLead} h · held-out skill shown at right` : dataset?.times.length === 1 ? 'Time-frozen source snapshot' : `${dataset?.times.length ?? 0} ${dataset?.origin_kind === 'forecast' ? 'analysis/forecast' : 'source analysis'} frames`} · {activeVariable?.label} · {overlayField?.depths_m[globeDepthIndex]?.toFixed(1) ?? '—'} m</div></div>
          <input ref={playbackSliderRef} aria-label="Ocean analysis time" disabled={(dataset?.times.length ?? 0) < 2} className="min-w-0 flex-1 accent-[#36d9cc] disabled:opacity-40" type="range" min={rangeStartHours} max={rangeEndHours} step={1} value={Math.max(rangeStartHours, Math.min(rangeEndHours, timeOffsetHours))} onChange={(event) => chooseTime(Number(event.target.value))}/>
          <div data-testid="ocean-heatmap-legend" title={activeDisplayRange?.method} className="w-44"><div className="h-2.5 rounded shadow-[0_0_18px_rgb(54_217_204_/_18%)]" style={{ background: heatmapGradient(variable) }}/><div className="mt-1 flex justify-between font-mono text-[9px] text-[#a5b7c4]"><span>{activeDisplayRange?.minimum.toFixed(1) ?? field?.lower.toFixed(1) ?? '—'} {activeVariable?.units}</span><span>{activeDisplayRange?.maximum.toFixed(1) ?? (field ? (field.lower + field.scale * 254).toFixed(1) : '—')} {activeVariable?.units}</span></div></div>
        </div>
      </div>}
      {viewMode === 'volume' && <div className="pointer-events-auto absolute bottom-0 left-[316px] right-[250px] flex h-12 items-center gap-4 border-t border-[#24394a] bg-[#0a1723]/95 px-5">
        <button disabled={sourceFramesInRange.length < 2 || isPreparingPlayback} onClick={playTimeline} className="flex h-8 w-8 items-center justify-center rounded-full bg-[#36d9cc] text-[#041116] disabled:bg-[#29404e]">{isPreparingPlayback ? <Loader2 size={13} className="animate-spin"/> : isTimePlaying ? <Pause size={13}/> : <Play size={13}/>}</button>
        <input aria-label="Dataset timestamp" disabled={(dataset?.times.length ?? 0) < 2} className="flex-1 accent-[#36d9cc] disabled:opacity-40" type="range" min={rangeStartHours} max={rangeEndHours} step={1} value={Math.max(rangeStartHours, Math.min(rangeEndHours, timeOffsetHours))} onChange={(event) => chooseTime(Number(event.target.value))}/>
        <span className="w-36 font-mono text-[11px] text-[#c8d7e2]">{selectedTime?.toLocaleString() ?? '—'}</span>
      </div>}
    </main>
  );
}

function ControlLabel({ label }: { label: string }) { return <label className="mt-4 block text-[11px] font-medium text-[#b9c9d5]">{label}</label> }

function toDateTimeLocal(isoTime: string): string {
  const instant = new Date(isoTime);
  return new Date(instant.getTime() - instant.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}
function Slider({ label, value, min, max, step, onChange, valueLabel }: { label: string; value: number; min: number; max: number; step: number; onChange: (value: number) => void; valueLabel: string }) { return <div className="mt-4"><div className="flex justify-between text-[11px] text-[#b9c9d5]"><span>{label}</span><span className="font-mono">{valueLabel}</span></div><input aria-label={label} className="mt-2 w-full accent-[#36d9cc]" type="range" value={value} min={min} max={max} step={step} onChange={(event) => onChange(Number(event.target.value))}/></div> }
function Info({ label, value }: { label: string; value: string }) { return <div><dt className="text-[#71889a]">{label}</dt><dd className="mt-1 break-words font-mono text-[#d4e0e8]">{value}</dd></div> }
function WorkspaceError({ message }: { message: string }) { return <div className="absolute inset-x-3 top-[72px] bottom-3 z-30 flex items-center justify-center rounded-xl border border-red-500/30 bg-[#07121e] text-sm text-red-200"><div className="max-w-md text-center"><AlertTriangle className="mx-auto mb-3 text-red-400"/><b>Scientific API unavailable</b><p className="mt-2 text-[#9db1c2]">Start it with <code>uv run oceanlens api</code>.</p><p className="mt-2 text-xs">{message}</p></div></div> }
function localOceanRange(field: VolumeField, depthIndex: number, center: { longitude: number; latitude: number }): DisplayRange | null {
  const [, latitudeCount, longitudeCount] = field.shape;
  const latitudeStep = Math.max(1, Math.ceil(latitudeCount / 400));
  const longitudeStep = Math.max(1, Math.ceil(longitudeCount / 900));
  const depthOffset = depthIndex * latitudeCount * longitudeCount;
  const samples: number[] = [];
  for (let latitudeIndex = 0; latitudeIndex < latitudeCount; latitudeIndex += latitudeStep) {
    if (Math.abs(field.latitudes[latitudeIndex] - center.latitude) > 25) continue;
    for (let longitudeIndex = 0; longitudeIndex < longitudeCount; longitudeIndex += longitudeStep) {
      const longitudeDistance = Math.abs(((field.longitudes[longitudeIndex] - center.longitude + 540) % 360) - 180);
      if (longitudeDistance > 25) continue;
      const raw = field.values[depthOffset + latitudeIndex * longitudeCount + longitudeIndex];
      if (raw > 0) samples.push(field.lower + (raw - 1) * field.scale);
    }
  }
  if (samples.length < 32) return null;
  samples.sort((left, right) => left - right);
  const lower = samples[Math.floor((samples.length - 1) * 0.02)];
  const upper = samples[Math.ceil((samples.length - 1) * 0.98)];
  const minimumSpan = field.variable.id === 'temperature' ? 2 : field.variable.id === 'salinity' ? 0.5 : 0.15;
  const midpoint = (lower + upper) / 2;
  return {
    minimum: upper - lower < minimumSpan ? midpoint - minimumSpan / 2 : lower,
    maximum: upper - lower < minimumSpan ? midpoint + minimumSpan / 2 : upper,
    depth_m: field.depths_m[depthIndex],
    method: '2nd–98th percentile of sampled wet cells within 25° of map center',
  };
}
function instrumentColour(platformType: string): string {
  if (platformType === 'argo_float') return '#34e4d5';
  if (platformType === 'drifting_buoy') return '#a78bfa';
  if (platformType === 'tsunami_buoy') return '#ff5f6d';
  if (platformType.includes('buoy') || platformType.includes('mooring')) return '#ffb84d';
  if (platformType === 'tide_gauge' || platformType === 'coastal_station') return '#62e693';
  if (platformType === 'glider' || platformType === 'autonomous_surface_vehicle') return '#ff79c6';
  if (platformType === 'hf_radar') return '#4da3ff';
  if (platformType === 'research_vessel') return '#d8e4ec';
  if (platformType === 'ice_buoy') return '#a8e7ff';
  return '#8ba4b5';
}

function instrumentTypeLabel(platformType: string): string {
  return platformType.split('_').map((part) => part.charAt(0).toUpperCase() + part.slice(1)).join(' ');
}

function instrumentLegend(catalog: InstrumentCatalog | null): Array<{ type: string; count: number }> {
  if (!catalog) return [];
  const priority = ['argo_float', 'drifting_buoy', 'moored_buoy', 'wave_buoy', 'tsunami_buoy', 'tide_gauge', 'glider', 'hf_radar'];
  const priorityIndex = new Map(priority.map((type, index) => [type, index]));
  return Object.entries(catalog.by_type)
    .map(([type, count]) => ({ type, count }))
    .filter((item) => item.count > 0)
    .sort((left, right) => {
      const leftPriority = priorityIndex.get(left.type) ?? priority.length;
      const rightPriority = priorityIndex.get(right.type) ?? priority.length;
      return leftPriority - rightPriority || right.count - left.count || left.type.localeCompare(right.type);
    });
}

const clusterIconCache = new Map<string, string>();
function clusterIcon(size: number, text: string, colour: string, mixed: boolean): string {
  const cacheKey = `${size}:${text}:${colour}:${mixed}`;
  const cached = clusterIconCache.get(cacheKey);
  if (cached) return cached;
  const canvas = document.createElement('canvas');
  canvas.width = size * 2;
  canvas.height = size * 2;
  const context = canvas.getContext('2d');
  if (!context) return '';
  context.scale(2, 2);
  context.translate(size / 2, size / 2);
  context.beginPath();
  for (let index = 0; index < 6; index += 1) {
    const angle = Math.PI / 6 + index * Math.PI / 3;
    const radius = size * 0.42;
    const x = Math.cos(angle) * radius;
    const y = Math.sin(angle) * radius;
    if (index === 0) context.moveTo(x, y); else context.lineTo(x, y);
  }
  context.closePath();
  context.fillStyle = '#07141fe8';
  context.shadowColor = colour;
  context.shadowBlur = 5;
  context.fill();
  context.shadowBlur = 0;
  context.lineWidth = 1.25;
  context.strokeStyle = colour;
  context.stroke();
  context.beginPath();
  context.moveTo(-size * 0.25, -size * 0.29);
  context.lineTo(size * 0.25, -size * 0.29);
  context.strokeStyle = mixed ? '#f4b860' : colour;
  context.lineWidth = 2;
  context.stroke();
  context.fillStyle = '#ecf9ff';
  context.font = `600 ${text.length > 3 ? 8 : 10}px "JetBrains Mono", monospace`;
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  context.fillText(text, 0, 1.5);
  const icon = canvas.toDataURL('image/png');
  clusterIconCache.set(cacheKey, icon);
  return icon;
}

const instrumentIconCache = new Map<string, string>();
function instrumentIcon(platformType: string): string {
  const cached = instrumentIconCache.get(platformType);
  if (cached) return cached;
  const size = 28;
  const canvas = document.createElement('canvas');
  canvas.width = size * 2;
  canvas.height = size * 2;
  const context = canvas.getContext('2d');
  if (!context) return '';
  const colour = instrumentColour(platformType);
  context.scale(2, 2);
  context.translate(size / 2, size / 2);
  context.strokeStyle = colour;
  context.fillStyle = '#06131ee8';
  context.lineWidth = 1.8;
  context.lineCap = 'round';
  context.lineJoin = 'round';
  context.shadowColor = colour;
  context.shadowBlur = 4;
  context.beginPath();
  context.arc(0, 0, 11.5, 0, Math.PI * 2);
  context.fill();
  context.shadowBlur = 0;
  context.stroke();
  drawInstrumentGlyph(context, platformType, colour);
  const icon = canvas.toDataURL('image/png');
  instrumentIconCache.set(platformType, icon);
  return icon;
}

function drawInstrumentGlyph(context: CanvasRenderingContext2D, platformType: string, colour: string) {
  context.strokeStyle = colour;
  context.fillStyle = colour;
  context.lineWidth = 1.7;
  context.beginPath();
  if (platformType === 'argo_float') {
    context.moveTo(0, -7); context.lineTo(5, 0); context.lineTo(0, 7); context.lineTo(-5, 0); context.closePath(); context.stroke();
    context.moveTo(0, -4); context.lineTo(0, 4); context.stroke();
  } else if (platformType === 'drifting_buoy') {
    context.arc(0, -2, 4, 0, Math.PI * 2); context.stroke(); context.moveTo(0, 2); context.bezierCurveTo(-4, 5, 4, 6, 0, 8); context.stroke();
  } else if (platformType.includes('mooring')) {
    context.moveTo(0, -7); context.lineTo(0, 5); context.moveTo(-5, 1); context.quadraticCurveTo(0, 8, 5, 1); context.moveTo(-4, -3); context.lineTo(4, -3); context.stroke();
  } else if (platformType === 'wave_buoy') {
    context.arc(0, -3, 3, 0, Math.PI * 2); context.fill(); context.moveTo(-7, 3); context.quadraticCurveTo(-3.5, 0, 0, 3); context.quadraticCurveTo(3.5, 6, 7, 3); context.stroke();
  } else if (platformType === 'tsunami_buoy') {
    context.moveTo(-6, 5); context.lineTo(0, -7); context.lineTo(6, 5); context.closePath(); context.stroke(); context.moveTo(0, -3); context.lineTo(0, 1); context.stroke(); context.fillRect(-1, 3, 2, 2);
  } else if (platformType === 'tide_gauge' || platformType === 'coastal_station') {
    context.strokeRect(-5.5, -6, 11, 12); context.moveTo(-3, 2); context.lineTo(-1, -1); context.lineTo(1, 2); context.lineTo(4, -3); context.stroke();
  } else if (platformType === 'hf_radar') {
    context.arc(0, 5, 2, Math.PI, 0); context.moveTo(-4, 4); context.arc(0, 4, 5, Math.PI, 0); context.moveTo(-7, 3); context.arc(0, 3, 8, Math.PI, 0); context.stroke();
  } else if (platformType === 'glider' || platformType === 'autonomous_surface_vehicle') {
    context.moveTo(-7, 4); context.lineTo(7, -5); context.lineTo(2, 5); context.lineTo(0, 1); context.closePath(); context.stroke();
  } else if (platformType === 'research_vessel') {
    context.moveTo(-7, 1); context.lineTo(7, 1); context.lineTo(4, 6); context.lineTo(-4, 6); context.closePath(); context.stroke(); context.strokeRect(-2, -5, 5, 6);
  } else if (platformType === 'ice_buoy') {
    for (let index = 0; index < 3; index += 1) { context.rotate(Math.PI / 3); context.moveTo(-7, 0); context.lineTo(7, 0); }
    context.stroke();
  } else {
    context.rect(-4.5, -4.5, 9, 9); context.stroke(); context.fillRect(-1.5, -1.5, 3, 3);
  }
}

function InstrumentDetails({ instrument, history, onCompare, onClose }: { instrument: OceanInstrument; history: InstrumentHistory | null; onCompare?: () => void; onClose: () => void }) {
  const latestPoint = history?.points.at(-1);
  const latestMeasurements = Object.entries(latestPoint?.measurements ?? {}).filter(([, value]) => value !== null);
  const recentReports = history?.points.slice(-5).reverse() ?? [];
  return <div className="rounded-xl border border-[#31566d] bg-[#071722]/95 p-3 shadow-[0_16px_50px_rgb(0_0_0_/_35%)]">
    <div className="flex items-start gap-3"><img src={instrumentIcon(instrument.platform_type)} className="mt-0.5 h-8 w-8 shrink-0" alt=""/><div className="min-w-0 flex-1"><div className="text-[10px] uppercase tracking-[0.14em] text-[#7794a7]">{instrumentTypeLabel(instrument.platform_type)}</div><h3 className="mt-1 break-words text-sm font-semibold text-white">{instrument.name}</h3><div className="mt-1 font-mono text-[10px] text-[#8fa8b9]">{instrument.network_id}</div></div><button aria-label="Close instrument details" onClick={onClose} className="rounded-md p-1 text-[#8298a8] hover:bg-white/10 hover:text-white"><X size={14}/></button></div>
    <div className="mt-3 flex items-center gap-2 rounded-lg bg-[#102532] px-2.5 py-2 text-[10px]"><Activity size={13} className="text-emerald-400"/><span className="text-[#9fb4c2]">Status</span><span className="ml-auto font-mono text-emerald-300">{instrument.status}</span></div>
    <dl className="mt-3 grid grid-cols-2 gap-3 text-[10px]"><Info label="Latitude" value={`${instrument.latitude.toFixed(5)}°`}/><Info label="Longitude" value={`${instrument.longitude.toFixed(5)}°`}/><Info label="Program" value={instrument.program ?? '—'}/><Info label="Country" value={instrument.country ?? '—'}/><Info label="Owner" value={instrument.owner ?? '—'}/><Info label="Model" value={instrument.model ?? '—'}/><Info label="Elevation" value={instrument.elevation_m == null ? '—' : `${instrument.elevation_m.toFixed(1)} m`}/><Info label="Water depth" value={instrument.water_depth_m == null ? '—' : `${instrument.water_depth_m.toFixed(1)} m`}/></dl>
    <dl className="mt-3 space-y-2 border-t border-[#254052] pt-3 text-[10px]"><Info label="Latest observation" value={instrument.latest_observation_at ? new Date(instrument.latest_observation_at).toLocaleString() : 'Not published by source'}/><Info label="Metadata updated" value={instrument.metadata_updated_at ? new Date(instrument.metadata_updated_at).toLocaleString() : 'Not published by source'}/><Info label="Catalog ID" value={instrument.id}/></dl>
    <div className="mt-3"><div className="text-[10px] text-[#71889a]">Measurements</div><div className="mt-2 flex flex-wrap gap-1">{instrument.measurements.length ? instrument.measurements.map((measurement) => <span key={measurement} className="rounded bg-[#173044] px-1.5 py-1 text-[9px] text-[#bfdae9]">{measurement.replaceAll('_', ' ')}</span>) : <span className="text-[10px] text-[#738a99]">Metadata only</span>}</div></div>
    {onCompare && <button onClick={onCompare} className="mt-4 w-full rounded-lg bg-[#f4b860] py-2 text-[10px] font-semibold text-[#1a1207] hover:bg-[#ffd18b]">Compare measured profile →</button>}
    {instrument.history_available && <div className="mt-4 border-t border-[#254052] pt-3"><div className="flex items-center justify-between text-[10px]"><span className="font-medium text-[#d3e5ee]">Last 24 hours</span><span className="font-mono text-[#70e7dd]">{history ? `${history.points.length} reports` : 'loading'}</span></div>{latestPoint && <div className="mt-2 rounded-lg bg-[#091e2b] p-2"><div className="font-mono text-[9px] text-[#7892a4]">Latest · {new Date(latestPoint.observed_at).toLocaleString()}</div><div className="mt-2 grid grid-cols-2 gap-1.5">{latestMeasurements.map(([name, value]) => <div key={name} className="flex justify-between gap-2 text-[9px]"><span className="truncate text-[#7892a4]">{name}</span><span className="font-mono text-[#e3edf2]">{value} {history?.units[name] ?? ''}</span></div>)}</div></div>}<div className="mt-2 space-y-1">{recentReports.map((report) => <div key={report.observed_at} className="flex items-center justify-between rounded bg-[#0b1c28] px-2 py-1.5 text-[8px]"><span className="font-mono text-[#7892a4]">{new Date(report.observed_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span><span className="text-[#b8cad5]">{Object.values(report.measurements).filter((value) => value !== null).length} values</span></div>)}</div>{history && Object.keys(history.source_errors).length > 0 && <div className="mt-2 text-[8px] leading-3 text-amber-300">Some feeds unavailable: {Object.keys(history.source_errors).join(', ')}</div>}</div>}
    <a href={instrument.source_url} target="_blank" rel="noreferrer" className="mt-4 block rounded-lg border border-[#31566d] py-2 text-center text-[10px] font-medium text-[#70e7dd] hover:bg-[#123044]">Open authoritative source →</a>
    <div className="mt-2 text-[9px] leading-4 text-[#71899a]">{instrument.source_name}</div>
  </div>;
}
