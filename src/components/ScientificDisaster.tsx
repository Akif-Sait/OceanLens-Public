import { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Crosshair, Database, Droplets, Loader2, Pause, Play, RotateCcw, ShieldCheck, Thermometer, Trash2, Waves } from 'lucide-react';
import { scientificApi, type DisasterSimulationPayload, type ReleaseSupport, type ScientificDataset, type ScientificSimulationResult } from '../services/scientificApi';
import { deleteDisasterRun, listDisasterRuns, saveDisasterRun, type SavedDisasterRun } from '../services/disasterRunStore';
import { plumeScale, selectPlumeFrame, strongestPlumeCell, type PlumeFields, type PlumeView } from '../services/plumeRaster';
import { ScientificEvidence } from './ScientificEvidence';

const outlets = [
  { name: 'Godavari delta', latitude: 16.75, longitude: 82.35, temperature: 26 },
  { name: 'Ganges–Brahmaputra delta', latitude: 21.65, longitude: 88.05, temperature: 27 },
  { name: 'Kerala west coast', latitude: 10.30, longitude: 75.50, temperature: 25 },
];

const sourceContains = (source: ScientificDataset, latitude: number, longitude: number) =>
  latitude >= source.latitude_range[0] && latitude <= source.latitude_range[1]
  && (source.id.startsWith('copernicus-glo12-global-') || source.id.startsWith('window-global-')
    || (longitude >= source.longitude_range[0] && longitude <= source.longitude_range[1]));

type PlumeVariable = 'temperature' | 'salinity' | 'speed' | 'off';

interface PlumeCheckpoint {
  elapsed_seconds: number;
  temperature_anomaly_c: number;
  salinity_anomaly_pss: number;
  freshwater_signal_fraction: number;
}

interface ScientificDisasterProps {
  releaseLatitude: number;
  releaseLongitude: number;
  isPickingCoordinates: boolean;
  onPickingChange: (active: boolean) => void;
  onReleaseChange: (latitude: number, longitude: number) => void;
  onFlyToRelease: (latitude: number, longitude: number) => void;
  onVisualConfigChange: (particleCount: number, releaseRadiusKm: number, particleSize: number) => void;
  onResultChange: (result: ScientificSimulationResult | null) => void;
  onPlaybackHourChange: (hour: number) => void;
  onDurationChange: (hours: number) => void;
}

export function ScientificDisaster({ releaseLatitude, releaseLongitude, isPickingCoordinates, onPickingChange, onReleaseChange, onFlyToRelease, onVisualConfigChange, onResultChange, onPlaybackHourChange, onDurationChange }: ScientificDisasterProps) {
  const [config, setConfig] = useState<DisasterSimulationPayload>({
    dataset_id: 'copernicus-glo12-indian-history-15d',
    release_latitude: releaseLatitude,
    release_longitude: releaseLongitude,
    release_time_index: 0,
    discharge_m3_s: 8_000,
    flood_duration_hours: 24,
    scenario_duration_hours: 72,
    river_temperature_c: 24,
    river_salinity_pss: 0.2,
    release_radius_m: 8_000,
    horizontal_diffusivity_m2_s: 25,
    vertical_diffusivity_m2_s: 0.001,
    mixing_depth_m: 10,
    particle_count: 300,
    random_seed: 42,
    displayed_particle_limit: 300,
  });
  const [result, setResult] = useState<ScientificSimulationResult | null>(null);
  const [datasets, setDatasets] = useState<ScientificDataset[]>([]);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState('');
  const [plumeVariable, setPlumeVariable] = useState<PlumeVariable>('salinity');
  const [plumeView, setPlumeView] = useState<PlumeView>('absolute');
  const [depthMapIndex, setDepthMapIndex] = useState(-1);
  const [overlayOpacity, setOverlayOpacity] = useState(0.82);
  const [showParticles, setShowParticles] = useState(true);
  const [showVectors, setShowVectors] = useState(false);
  const [showEvidence, setShowEvidence] = useState(false);
  const [playbackHour, setPlaybackHour] = useState(config.scenario_duration_hours);
  const [isPlaying, setIsPlaying] = useState(false);
  const [frameStepHours, setFrameStepHours] = useState(12);
  const [savedRuns, setSavedRuns] = useState<SavedDisasterRun[]>([]);
  const [selectedSavedRunId, setSelectedSavedRunId] = useState('');
  const [storageStatus, setStorageStatus] = useState('');
  const [releaseSupport, setReleaseSupport] = useState<ReleaseSupport | null>(null);
  const [releaseSupportError, setReleaseSupportError] = useState('');
  const suppressCoordinateResetRef = useRef(false);

  useEffect(() => {
    scientificApi.datasets().then((catalog) => {
      setDatasets(catalog.filter((item) => item.origin_kind !== 'synthetic'));
      setConfig((current) => catalog.some((item) => item.id === current.dataset_id)
        ? current
        : { ...current, dataset_id: catalog[0]?.id ?? current.dataset_id });
    }).catch((reason) => setError(reason instanceof Error ? reason.message : String(reason)));
    listDisasterRuns().then((runs) => {
      setSavedRuns(runs);
      setSelectedSavedRunId(runs[0]?.id ?? '');
    }).catch(() => setStorageStatus('Local replay storage is unavailable in this browser.'));
  }, []);

  useEffect(() => {
    setConfig((current) => ({ ...current, release_latitude: releaseLatitude, release_longitude: releaseLongitude }));
    if (suppressCoordinateResetRef.current) {
      suppressCoordinateResetRef.current = false;
      return;
    }
    setResult(null);
    setIsPlaying(false);
    onResultChange(null);
  }, [onResultChange, releaseLatitude, releaseLongitude]);

  useEffect(() => {
    if (!isPlaying || !result) return;
    const playbackLimit = Number(result.manifest.effective_duration_seconds ?? config.scenario_duration_hours * 3_600) / 3_600;
    const timer = window.setInterval(() => {
      const next = Math.min(playbackLimit, playbackHour + frameStepHours);
      setPlaybackHour(next);
      onPlaybackHourChange(next);
      if (next >= playbackLimit) setIsPlaying(false);
    }, 700);
    return () => window.clearInterval(timer);
  }, [config.scenario_duration_hours, frameStepHours, isPlaying, onPlaybackHourChange, playbackHour, result]);

  useEffect(() => {
    let cancelled = false;
    setReleaseSupport(null);
    setReleaseSupportError('');
    if (!datasets.some((source) => source.id === config.dataset_id && sourceContains(source, config.release_latitude, config.release_longitude))) return;
    scientificApi.releaseSupport(config.dataset_id, config.release_latitude, config.release_longitude, config.release_time_index).then((support) => {
      if (!cancelled) setReleaseSupport(support);
    }).catch((reason) => {
      if (!cancelled) setReleaseSupportError(reason instanceof Error ? reason.message : String(reason));
    });
    return () => { cancelled = true; };
  }, [config.dataset_id, config.release_latitude, config.release_longitude, config.release_time_index, datasets]);

  const displayResult = (simulation: ScientificSimulationResult, variable = plumeVariable, opacity = overlayOpacity, view = plumeView, depthIndex = depthMapIndex): ScientificSimulationResult => ({
    ...simulation,
    manifest: {
      ...simulation.manifest,
      disaster_overlay: {
        variable,
        opacity,
        view,
        depthMapIndex: depthIndex,
        showParticles,
        showVectors,
        method: simulation.manifest.plume_fields ? 'Server-calculated freshwater transport and depth-specific mixing' : 'Legacy particle-density reconstruction',
      },
    },
  });

  const publishOverlay = (variable: PlumeVariable, opacity = overlayOpacity) => {
    setPlumeVariable(variable);
    const depthIndex = variable === 'speed' ? -1 : depthMapIndex;
    if (variable === 'speed') setDepthMapIndex(-1);
    const view = variable === 'speed' ? 'baseline' : depthIndex >= 0 ? 'anomaly' : plumeView;
    setPlumeView(view);
    if (!result) return;
    const displayed = displayResult(result, variable, opacity, view, depthIndex);
    setResult(displayed);
    onResultChange(displayed);
  };

  const changeOverlayOpacity = (opacity: number) => {
    setOverlayOpacity(opacity);
    if (!result) return;
    const displayed = displayResult(result, plumeVariable, opacity);
    setResult(displayed);
    onResultChange(displayed);
  };

  const changePlaybackHour = (hour: number) => {
    setPlaybackHour(hour);
    onPlaybackHourChange(hour);
  };

  const changePlumeView = (view: PlumeView) => {
    setPlumeView(view);
    if (!result) return;
    const displayed = displayResult(result, plumeVariable, overlayOpacity, view);
    setResult(displayed);
    onResultChange(displayed);
  };

  const changeDepthMap = (index: number) => {
    setDepthMapIndex(index);
    const variable = index >= 0 && (plumeVariable === 'speed' || plumeVariable === 'off') ? 'salinity' : plumeVariable;
    if (variable !== plumeVariable) setPlumeVariable(variable);
    const view = index >= 0 ? 'anomaly' : plumeView;
    setPlumeView(view);
    if (!result) return;
    const displayed = displayResult(result, variable, overlayOpacity, view, index);
    setResult(displayed);
    onResultChange(displayed);
  };

  const toggleParticles = (visible: boolean) => {
    setShowParticles(visible);
    if (!result) return;
    const displayed = displayResult(result);
    displayed.manifest.disaster_overlay = { ...(displayed.manifest.disaster_overlay as Record<string, unknown>), showParticles: visible };
    setResult(displayed);
    onResultChange(displayed);
  };

  const toggleVectors = (visible: boolean) => {
    setShowVectors(visible);
    if (!result) return;
    const displayed = displayResult(result);
    displayed.manifest.disaster_overlay = { ...(displayed.manifest.disaster_overlay as Record<string, unknown>), showVectors: visible };
    setResult(displayed);
    onResultChange(displayed);
  };

  const run = async () => {
    setRunning(true);
    setError('');
    onPickingChange(false);
    try {
      const simulation = displayResult(await scientificApi.disasterSimulation(config));
      setResult(simulation);
      onResultChange(simulation);
      const effectiveHours = Number(simulation.manifest.effective_duration_seconds ?? config.scenario_duration_hours * 3_600) / 3_600;
      setPlaybackHour(effectiveHours);
      onPlaybackHourChange(effectiveHours);
      onDurationChange(effectiveHours);
      setRunning(false);
      const savedRun: SavedDisasterRun = {
        id: simulation.run_id,
        title: `${new Date(String(simulation.manifest.release_time)).toLocaleDateString()} · ${effectiveHours / 24 >= 1 ? `${(effectiveHours / 24).toFixed(effectiveHours % 24 ? 1 : 0)} days` : `${effectiveHours} hours`} · ${config.particle_count} particles`,
        saved_at: new Date().toISOString(),
        config,
        result: simulation,
      };
      try {
        await saveDisasterRun(savedRun);
        setSavedRuns((current) => [savedRun, ...current.filter((item) => item.id !== savedRun.id)]);
        setSelectedSavedRunId(savedRun.id);
        setStorageStatus('Saved locally until you delete it.');
      } catch {
        setStorageStatus('Run completed, but local replay storage was unavailable.');
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setRunning(false);
    }
  };

  const plume = result?.manifest.plume_checkpoints as PlumeCheckpoint[] | undefined;
  const currentPlume = plume?.reduce((nearest, checkpoint) => Math.abs(checkpoint.elapsed_seconds / 3_600 - playbackHour) < Math.abs(nearest.elapsed_seconds / 3_600 - playbackHour) ? checkpoint : nearest, plume[0]);
  const fields = result?.manifest.plume_fields as PlumeFields | undefined;
  const currentFrame = fields?.frames.length ? selectPlumeFrame(fields, playbackHour) : undefined;
  const [scaleMinimum, scaleMaximum] = depthMapIndex >= 0 && plumeVariable === 'temperature' ? [-2, 2] : plumeScale(plumeVariable === 'off' ? 'salinity' : plumeVariable, plumeView, fields);
  const comparisonCell = useMemo(() => depthMapIndex < 0 && fields?.frames.length ? strongestPlumeCell(fields, playbackHour) : null, [depthMapIndex, fields, playbackHour]);
  const legendUnits = plumeVariable === 'speed' ? 'm/s' : plumeVariable === 'temperature' ? '°C' : 'PSS';
  const quantityTitle = plumeVariable === 'speed' ? 'Source current speed' : plumeVariable === 'temperature' ? 'Plume temperature' : plumeVariable === 'salinity' ? 'Plume salinity' : 'Heatmap off';
  const budget = currentFrame?.budget;
  const floodVolumeKm3 = config.discharge_m3_s * config.flood_duration_hours * 3_600 / 1e9;
  const limitation = useMemo(() => (result?.manifest.limitations as string[] | undefined)?.[0], [result]);
  const selectedDataset = datasets.find((item) => item.id === config.dataset_id);
  const sourcesAtRelease = datasets.filter((item) => sourceContains(item, config.release_latitude, config.release_longitude));
  const selectedSourceCoversRelease = selectedDataset ? sourceContains(selectedDataset, config.release_latitude, config.release_longitude) : false;
  const verifiedRelease = releaseSupport?.requested_release.latitude === config.release_latitude
    && releaseSupport.requested_release.longitude === config.release_longitude
    && releaseSupport.source_checksum === selectedDataset?.checksum
    && (!releaseSupport.supported || new Date(releaseSupport.source_time ?? '').getTime() === new Date(selectedDataset?.times[config.release_time_index] ?? '').getTime())
    ? releaseSupport : null;
  const availableDurationHours = useMemo(() => {
    if (!selectedDataset || selectedDataset.times.length < 2) return 336;
    const start = new Date(selectedDataset.times[config.release_time_index] ?? selectedDataset.times[0]).getTime();
    const end = new Date(selectedDataset.times.at(-1)!).getTime();
    return Math.max(1, Math.floor((end - start) / 3_600_000));
  }, [config.release_time_index, selectedDataset]);
  const effectiveDurationHours = result ? Number(result.manifest.effective_duration_seconds ?? config.scenario_duration_hours * 3_600) / 3_600 : config.scenario_duration_hours;
  const releaseInstant = result ? new Date(String(result.manifest.release_time)) : null;
  const replayFrames = useMemo(() => {
    const frames: number[] = [];
    for (let hour = 0; hour <= effectiveDurationHours; hour += frameStepHours) frames.push(hour);
    if (frames.at(-1) !== effectiveDurationHours) frames.push(effectiveDurationHours);
    return frames;
  }, [effectiveDurationHours, frameStepHours]);

  const loadSavedRun = () => {
    const saved = savedRuns.find((item) => item.id === selectedSavedRunId);
    if (!saved) return;
    const coordinatesChange = saved.config.release_latitude !== releaseLatitude || saved.config.release_longitude !== releaseLongitude;
    suppressCoordinateResetRef.current = coordinatesChange;
    setConfig(saved.config);
    const displayed = displayResult(saved.result);
    setResult(displayed);
    onResultChange(displayed);
    if (coordinatesChange) onReleaseChange(saved.config.release_latitude, saved.config.release_longitude);
    const duration = Number(displayed.manifest.effective_duration_seconds ?? saved.config.scenario_duration_hours * 3_600) / 3_600;
    setPlaybackHour(0);
    onPlaybackHourChange(0);
    onDurationChange(duration);
    setIsPlaying(true);
    setStorageStatus('Loaded from this browser.');
  };

  const removeSavedRun = async () => {
    if (!selectedSavedRunId) return;
    await deleteDisasterRun(selectedSavedRunId);
    const remaining = savedRuns.filter((item) => item.id !== selectedSavedRunId);
    setSavedRuns(remaining);
    setSelectedSavedRunId(remaining[0]?.id ?? '');
    setStorageStatus('Saved run deleted.');
  };

  const chooseOutlet = (index: number) => {
    setDepthMapIndex(-1);
    const outlet = outlets[index];
    const preferred = datasets.find((source) => source.id === 'copernicus-glo12-godavari-water-column-6h' && sourceContains(source, outlet.latitude, outlet.longitude));
    const fallback = datasets.find((source) => sourceContains(source, outlet.latitude, outlet.longitude) && source.times.length > 1)
      ?? datasets.find((source) => sourceContains(source, outlet.latitude, outlet.longitude));
    const selected = datasets.find((source) => source.id === config.dataset_id);
    const source = preferred ?? (selected && sourceContains(selected, outlet.latitude, outlet.longitude) ? selected : fallback);
    const releaseTimeIndex = source?.id === config.dataset_id ? config.release_time_index : 0;
    const remainingHours = source && source.times.length > 1 ? Math.floor((new Date(source.times.at(-1)!).getTime() - new Date(source.times[releaseTimeIndex]).getTime()) / 3_600_000) : 336;
    const duration = Math.min(config.scenario_duration_hours, remainingHours, 336);
    setConfig((current) => ({ ...current, release_latitude: outlet.latitude, release_longitude: outlet.longitude, river_temperature_c: outlet.temperature, dataset_id: source?.id ?? current.dataset_id, release_time_index: releaseTimeIndex, scenario_duration_hours: duration }));
    onDurationChange(duration);
    onReleaseChange(outlet.latitude, outlet.longitude);
    onFlyToRelease(outlet.latitude, outlet.longitude);
    setResult(null);
    onResultChange(null);
  };

  return <main className="pointer-events-none absolute inset-x-0 bottom-0 top-[68px] z-10 flex gap-4 overflow-hidden p-4 text-[#e9f1f7]">
    <aside className="pointer-events-auto w-[320px] shrink-0 overflow-y-auto rounded-xl border border-[#29465a] bg-[#091a28]/96 p-4 shadow-2xl backdrop-blur-xl">
      <div className="flex items-center gap-2"><Droplets className="text-[#52e4db]" size={18}/><h1 className="text-lg font-semibold">River plume experiment</h1></div>
      <p className="mt-2 text-xs leading-5 text-[#9db1c2]">Compare the ocean baseline with a freshwater release. Discharge, release duration and mixing depth determine the temperature and salinity change.</p>
      <label className="mt-4 block text-[11px] text-[#92a9b9]">River outlet<select className="scientific-input mt-1" defaultValue="" onChange={(event) => chooseOutlet(Number(event.target.value))}><option value="" disabled>Choose a documented outlet</option>{outlets.map((outlet, index) => <option key={outlet.name} value={index}>{outlet.name}</option>)}</select></label>
      <div className="mt-3 text-[11px] text-[#92a9b9]">Ocean source at this outlet</div>
      <div className="mt-1 grid gap-1.5">
        {sourcesAtRelease.map((item) => <button key={item.id} type="button" onClick={() => { setDepthMapIndex(-1); const sourceHours = item.times.length < 2 ? 336 : Math.floor((new Date(item.times.at(-1)!).getTime() - new Date(item.times[0]).getTime()) / 3_600_000); const duration = Math.min(config.scenario_duration_hours, sourceHours, 336); setConfig((current) => ({ ...current, dataset_id: item.id, release_time_index: 0, scenario_duration_hours: duration })); onDurationChange(duration); setResult(null); onResultChange(null); }} className={`rounded-lg border p-2 text-left transition ${config.dataset_id === item.id ? 'border-[#36d9cc] bg-[#103039] text-white' : 'border-[#29465a] bg-[#071521] text-[#9db1c2] hover:border-[#3d657b]'}`}><span className="block truncate text-[10px] font-semibold" title={item.title}>{item.title}</span><span className="mt-0.5 block truncate text-[9px] text-[#7890a2]">{item.times.length > 1 ? `${item.times.length} source frames · ${new Date(item.times[0]).toLocaleDateString()} – ${new Date(item.times.at(-1)!).toLocaleDateString()}` : 'Time-frozen sensitivity run'} · {item.origin_kind}</span></button>)}
      </div>
      <p className="mt-2 text-[9px] leading-4 text-[#7890a2]">Bounding-box coverage only. The solver checks the actual wet-cell and depth support before running; coverage does not establish local accuracy.</p>
      {!selectedSourceCoversRelease && <p role="alert" className="mt-2 text-[10px] leading-4 text-amber-200">The selected source does not cover this outlet. Choose a source here or move the release point.</p>}
      {!sourcesAtRelease.length && <p className="mt-2 text-[10px] leading-4 text-amber-200">No downloaded ocean field covers these coordinates. This scenario cannot run until a suitable source is loaded.</p>}
      {selectedSourceCoversRelease && !verifiedRelease && !releaseSupportError && <p className="mt-2 text-[10px] text-[#91a9b8]">Checking wet-cell support at the release…</p>}
      {verifiedRelease?.supported && <p className={`mt-2 text-[10px] leading-4 ${Number(verifiedRelease.snap_distance_km) > 25 ? 'text-amber-200' : 'text-[#91a9b8]'}`}>Model release: {verifiedRelease.resolved_release?.latitude.toFixed(3)}°, {verifiedRelease.resolved_release?.longitude.toFixed(3)}° · {verifiedRelease.snap_distance_km?.toFixed(1)} km from selected point. {Number(verifiedRelease.snap_distance_km) > 25 ? 'The displacement is large for a coastal scenario.' : 'Wet-cell support is not local accuracy.'}</p>}
      {verifiedRelease && !verifiedRelease.supported && <p role="alert" className="mt-2 text-[10px] leading-4 text-amber-200">No valid wet release: {verifiedRelease.reason}</p>}
      {releaseSupportError && <p role="alert" className="mt-2 text-[10px] leading-4 text-amber-200">Release check unavailable: {releaseSupportError}</p>}
      {selectedDataset && <label className="mt-3 block text-[11px] text-[#92a9b9]">Scenario start<select className="scientific-input mt-1" value={config.release_time_index} onChange={(event) => { const releaseTimeIndex = Number(event.target.value); const remainingHours = selectedDataset.times.length < 2 ? 336 : Math.floor((new Date(selectedDataset.times.at(-1)!).getTime() - new Date(selectedDataset.times[releaseTimeIndex]).getTime()) / 3_600_000); const duration = Math.min(config.scenario_duration_hours, remainingHours, 336); setConfig((current) => ({ ...current, release_time_index: releaseTimeIndex, scenario_duration_hours: duration })); onDurationChange(duration); }}>{selectedDataset.times.map((time, index) => <option key={time} value={index} disabled={selectedDataset.times.length > 1 && index === selectedDataset.times.length - 1}>{new Date(time).toLocaleString()}{selectedDataset.times.length > 1 && index === selectedDataset.times.length - 1 ? ' · no following frame' : ''}</option>)}</select><span className="mt-1 block text-[9px] text-[#71899a]">{selectedDataset.times.length > 1 ? `${availableDurationHours} hours of time-varying currents remain from this start.` : 'One current field is held fixed for the requested sensitivity window.'}</span></label>}
      <button onClick={() => onPickingChange(!isPickingCoordinates)} className={`mt-3 flex w-full items-center justify-center gap-2 rounded-lg border py-2.5 text-xs font-semibold ${isPickingCoordinates ? 'border-[#f4b860] bg-[#f4b860] text-[#171006]' : 'border-[#36d9cc]/60 bg-[#36d9cc]/10 text-[#7ef4eb]'}`}><Crosshair size={14}/>{isPickingCoordinates ? 'Click the ocean now' : 'Pick outlet on globe'}</button>
      <div className="mt-3 grid grid-cols-2 gap-2"><NumberField label="Latitude" value={config.release_latitude} step={0.01} onChange={(value) => onReleaseChange(value, config.release_longitude)}/><NumberField label="Longitude" value={config.release_longitude} step={0.01} onChange={(value) => onReleaseChange(config.release_latitude, value)}/></div>
      <RangeField label="Peak discharge" value={config.discharge_m3_s} suffix="m³/s" min={500} max={100_000} step={500} onChange={(value) => setConfig({ ...config, discharge_m3_s: value })}/>
      <RangeField label="Flood pulse" value={config.flood_duration_hours} suffix="h" min={3} max={120} step={3} onChange={(value) => setConfig({ ...config, flood_duration_hours: value })}/>
      <RangeField label="Scenario duration" value={config.scenario_duration_hours} suffix="h" min={Math.min(12, availableDurationHours)} max={Math.min(336, availableDurationHours)} step={availableDurationHours < 12 ? 1 : 12} onChange={(value) => { setConfig({ ...config, scenario_duration_hours: value }); onDurationChange(value); }}/>
      <div className="mt-2 grid grid-cols-4 gap-1">{[72, 120, 168, 336].map((hours) => <button key={hours} type="button" disabled={hours > availableDurationHours} onClick={() => { setConfig((current) => ({ ...current, scenario_duration_hours: hours })); onDurationChange(hours); }} className={`rounded border py-1.5 text-[9px] ${config.scenario_duration_hours === hours ? 'border-[#36d9cc] bg-[#36d9cc]/15 text-[#77f1e8]' : 'border-[#29465a] text-[#7890a2]'} disabled:cursor-not-allowed disabled:opacity-25`}>{hours / 24}d</button>)}</div>
      <div className="mt-3 grid grid-cols-2 gap-2"><NumberField label="River temp · °C" value={config.river_temperature_c} step={0.5} onChange={(value) => setConfig({ ...config, river_temperature_c: value })}/><NumberField label="River salinity" value={config.river_salinity_pss} step={0.1} onChange={(value) => setConfig({ ...config, river_salinity_pss: value })}/></div>
      <RangeField label="Initial plume radius" value={config.release_radius_m / 1_000} suffix="km" min={1} max={40} step={1} onChange={(value) => { setConfig({ ...config, release_radius_m: value * 1_000 }); onVisualConfigChange(config.particle_count, value, 3); }}/>
      <RangeField label="Horizontal diffusivity" value={config.horizontal_diffusivity_m2_s} suffix="m²/s" min={1} max={200} step={1} onChange={(value) => setConfig({ ...config, horizontal_diffusivity_m2_s: value })}/>
      <RangeField label="Assumed mixing depth" value={config.mixing_depth_m ?? 10} suffix="m" min={1} max={50} step={1} onChange={(value) => setConfig({ ...config, mixing_depth_m: value })}/>
      {selectedDataset?.id === 'copernicus-glo12-godavari-water-column-6h' && <NumberField label="Vertical tracer diffusivity · m²/s" value={config.vertical_diffusivity_m2_s ?? 0.001} step={0.0001} onChange={(value) => setConfig({ ...config, vertical_diffusivity_m2_s: Math.max(0, Math.min(0.1, value)) })}/>}
      <RangeField label="Particles" value={config.particle_count} suffix="" min={100} max={1_000} step={50} onChange={(value) => { setConfig({ ...config, particle_count: value, displayed_particle_limit: value }); onVisualConfigChange(value, config.release_radius_m / 1_000, 3); }}/>
      <div className="mt-4 rounded-lg border border-[#29465a] bg-[#071521] p-3">
        <div className="text-[11px] font-semibold text-[#d8e5eb]">Ocean heatmap</div>
        <div className="mt-2 grid grid-cols-2 gap-1">
          <OverlayButton active={plumeVariable === 'salinity'} label="Salinity" icon={<Waves size={12}/>} onClick={() => publishOverlay('salinity')}/>
          <OverlayButton active={plumeVariable === 'temperature'} label="Temp" icon={<Thermometer size={12}/>} onClick={() => publishOverlay('temperature')}/>
          <OverlayButton active={plumeVariable === 'speed'} label="Current speed" icon={<Waves size={12}/>} onClick={() => publishOverlay('speed')}/>
          <OverlayButton active={plumeVariable === 'off'} label="Off" onClick={() => publishOverlay('off')}/>
        </div>
        {!!fields?.depth_map_depths_m?.length && <label className="mt-3 block text-[10px] text-[#92a9b9]">Map depth<select aria-label="Plume map depth" className="scientific-input mt-1" value={depthMapIndex} onChange={(event) => changeDepthMap(Number(event.target.value))}><option value={-1}>Surface · {fields.water_column_depths_m?.[0]?.toFixed(1)} m</option>{fields.depth_map_depths_m.map((depth, index) => <option key={depth} value={index}>{depth.toFixed(1)} m · change from baseline</option>)}</select><span className="mt-1 block text-[9px] text-[#71899a]">Below-surface maps show calculated ΔT or ΔS only; their source baseline is not rendered.</span></label>}
        <RangeField label="Heatmap opacity" value={Math.round(overlayOpacity * 100)} suffix="%" min={15} max={100} step={5} onChange={(value) => changeOverlayOpacity(value / 100)}/>
        <label className="mt-3 block text-[10px] text-[#92a9b9]">Field comparison<select aria-label="Plume field comparison" className="scientific-input mt-1" value={plumeView} onChange={(event) => changePlumeView(event.target.value as PlumeView)}><option value="anomaly" disabled={plumeVariable === 'speed'}>Change caused by release</option><option value="absolute" disabled={plumeVariable === 'speed' || depthMapIndex >= 0}>Ocean with release</option><option value="baseline" disabled={depthMapIndex >= 0}>Ocean baseline</option></select></label>
        <label className="mt-3 flex items-center gap-2 text-[11px] text-[#b8cad5]"><input type="checkbox" checked={showParticles} onChange={(event) => toggleParticles(event.target.checked)} className="accent-[#36d9cc]"/>Show particle trails and heads</label>
        <label className="mt-2 flex items-center gap-2 text-[11px] text-[#b8cad5]"><input type="checkbox" checked={showVectors} onChange={(event) => toggleVectors(event.target.checked)} className="accent-[#36d9cc]"/>Show source current arrows</label>
        {plumeVariable === 'speed' && <p className="mt-2 text-[10px] leading-4 text-[#f4b860]">Source speed is shown. Flood-induced changes require coupled circulation physics and are not calculated.{result && !currentFrame?.current_speed_m_s ? ' Rerun this saved scenario to include its current-speed grid.' : ''}</p>}
        <p className="mt-2 text-[9px] leading-4 text-[#7890a2]">{selectedDataset?.id === 'copernicus-glo12-godavari-water-column-6h' ? 'Native depth-varying source currents transport freshwater between 18 layers. Vertical mixing is assumed, not measured.' : 'Hourly fields are calculated from freshwater volume and the selected mixing depth.'} Particle display count does not change the field.</p>
      </div>
      <div className="mt-4 rounded-lg border border-[#29465a] bg-[#071521] p-3 text-[10px] text-[#91a9b8]"><span>Integrated flood volume</span><b className="float-right font-mono text-[#f4b860]">{floodVolumeKm3.toFixed(2)} km³</b></div>
      <button onClick={run} disabled={running || isPickingCoordinates || !selectedSourceCoversRelease || !verifiedRelease?.supported} className="mt-4 flex w-full items-center justify-center gap-2 rounded-lg bg-[#36d9cc] py-2.5 text-xs font-semibold text-[#041116] disabled:opacity-50">{running ? <Loader2 size={15} className="animate-spin"/> : <Play size={15}/>}Run screening model</button>
      <div className="mt-4 border-t border-[#29465a] pt-4">
        <div className="flex items-center gap-2 text-[10px] font-semibold text-[#d8e5eb]"><Database size={13} className="text-[#65e9df]"/>Saved local replays <span className="ml-auto font-mono text-[#7890a2]">{savedRuns.length}</span></div>
        {savedRuns.length ? <><select aria-label="Saved disaster runs" className="scientific-input mt-2" value={selectedSavedRunId} onChange={(event) => setSelectedSavedRunId(event.target.value)}>{savedRuns.map((saved) => <option key={saved.id} value={saved.id}>{saved.title}</option>)}</select><div className="mt-2 grid grid-cols-[1fr_auto] gap-2"><button type="button" onClick={loadSavedRun} className="flex items-center justify-center gap-1.5 rounded-md border border-[#36d9cc]/50 bg-[#36d9cc]/10 py-2 text-[9px] font-semibold text-[#77f1e8]"><RotateCcw size={12}/>Replay</button><button aria-label="Delete saved disaster run" type="button" onClick={removeSavedRun} className="rounded-md border border-red-400/30 px-3 text-red-300 hover:bg-red-400/10"><Trash2 size={12}/></button></div></> : <p className="mt-2 text-[9px] leading-4 text-[#71899a]">Completed runs are stored in this browser, not uploaded.</p>}
        {storageStatus && <p className="mt-2 text-[9px] text-[#79dcd5]">{storageStatus}</p>}
      </div>
      {error && <div className="mt-3 rounded-lg border border-red-400/30 bg-red-400/10 p-3 text-xs text-red-200">{error}</div>}
    </aside>

    <section className={`relative min-w-0 flex-1 rounded-xl border ${isPickingCoordinates ? 'border-[#f4b860]/80' : 'border-[#29465a]/60'}`}>
      <div className="pointer-events-auto absolute left-5 right-5 top-4 flex items-start justify-between gap-3"><div className="rounded-xl border border-white/10 bg-[#071521]/90 px-4 py-3 backdrop-blur-md"><h2 className="text-xl font-semibold">Where does the freshwater go?</h2><p className="mt-1 text-xs text-[#79dcd5]">{quantityTitle} · {plumeView === 'anomaly' ? 'change from the ocean baseline' : plumeView === 'baseline' ? 'ocean without the release' : 'ocean with the release'}</p></div><button type="button" onClick={() => setShowEvidence(true)} className="rounded-lg border border-[#36536a] bg-[#071521]/95 px-3 py-2 text-xs text-[#d8e5eb]">Accuracy & evidence</button></div>
      {!result && !running && <div className="absolute bottom-6 left-1/2 -translate-x-1/2 rounded-xl border border-white/10 bg-[#071521]/88 px-5 py-3 text-center text-xs text-[#a9bdca] backdrop-blur-md">Select a river outlet and run a reproducible scenario. The globe remains the primary evidence surface.</div>}
      {running && <div className="absolute inset-0 flex items-center justify-center bg-[#06111d]/65 text-sm"><Loader2 className="mr-2 animate-spin"/>Advecting and diffusing plume ensemble…</div>}
      {result && <div className="pointer-events-auto absolute bottom-5 left-5 right-5 rounded-xl border border-[#36d9cc]/35 bg-[#071521]/94 px-4 py-3 shadow-2xl backdrop-blur-md">
        <div className="flex items-center gap-3">
          <button className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#36d9cc] text-[#041116]" onClick={() => { if (playbackHour >= effectiveDurationHours) changePlaybackHour(0); setIsPlaying((playing) => !playing); }}>{isPlaying ? <Pause size={14}/> : <Play size={14}/>}</button>
          <input aria-label="Disaster simulation time" className="min-w-0 flex-1 accent-[#36d9cc]" type="range" min={0} max={effectiveDurationHours} step={1} value={playbackHour} onChange={(event) => { setIsPlaying(false); changePlaybackHour(Number(event.target.value)); }}/>
          <b className="w-14 text-right font-mono text-xs text-[#d8e5eb]">{playbackHour} h</b>
          <select aria-label="Replay frame interval" className="rounded-md border border-[#29465a] bg-[#0b1d2a] px-2 py-1.5 text-[9px] text-[#b8cad5]" value={frameStepHours} onChange={(event) => setFrameStepHours(Number(event.target.value))}>{[1, 3, 6, 12].map((hours) => <option key={hours} value={hours}>{hours}h frames</option>)}</select>
        </div>
        <div className="mt-2 flex gap-1 overflow-x-auto pb-1">{replayFrames.map((hour) => <button key={hour} type="button" title={releaseInstant ? new Date(releaseInstant.getTime() + hour * 3_600_000).toLocaleString() : `${hour} hours`} onClick={() => { setIsPlaying(false); changePlaybackHour(hour); }} className={`shrink-0 rounded border px-2 py-1 text-[8px] font-mono ${Math.abs(playbackHour - hour) < frameStepHours / 2 ? 'border-[#36d9cc] bg-[#36d9cc]/20 text-[#8df8f0]' : 'border-[#29465a] text-[#7890a2]'}`}>{releaseInstant ? new Date(releaseInstant.getTime() + hour * 3_600_000).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : `+${hour}h`}</button>)}</div>
        <div className="mt-2 flex items-end gap-3 text-[9px] text-[#89a3b3]">
          {plumeVariable !== 'off' && <div className="min-w-0 flex-1"><div className={`h-1.5 rounded-full ${plumeView === 'anomaly' ? 'bg-[linear-gradient(90deg,#2668dd,#6ecee8,#e2edef,#ffa55d,#da372d)]' : 'bg-[linear-gradient(90deg,#162b74,#0397b4,#46ccba,#cde28e,#f89f3f)]'}`}/><div className="mt-1 flex justify-between"><span>{scaleMinimum} {legendUnits} {plumeView === 'anomaly' ? 'change' : ''}</span><span>{scaleMaximum} · values beyond range use end colours</span></div>{plumeView === 'anomaly' && <p className="mt-1">Transparent = no calculated change. Uncoloured cells outside coverage have no data.</p>}</div>}
          <div className="shrink-0 text-right"><b className="block text-[#65e9df]">{quantityTitle}</b>{currentPlume && plumeVariable !== 'off' && plumeVariable !== 'speed' && <span className="font-mono">Peak Δ {plumeVariable === 'temperature' ? `${currentPlume.temperature_anomaly_c.toFixed(2)} °C` : `${currentPlume.salinity_anomaly_pss.toFixed(2)} PSS`}</span>}</div>
        </div>
      </div>}
    </section>

    <aside className="pointer-events-auto hidden w-[310px] shrink-0 space-y-3 overflow-y-auto xl:block">
      {result && <div className="rounded-xl border border-[#36536a] bg-[#071521]/96 p-4"><h3 className="text-sm font-semibold">What changes here?</h3>{depthMapIndex >= 0 ? <p className="mt-2 text-xs leading-5 text-[#9db1c2]">Showing the {fields?.depth_map_depths_m?.[depthMapIndex]?.toFixed(1)} m anomaly map. Exact depth-specific extrema and freshwater volume are in the water-column response below; the map colours are quantized for display.</p> : comparisonCell ? <>
        <p className="mt-2 text-[11px] leading-4 text-[#9db1c2]">Strongest freshwater signal at {comparisonCell.latitude.toFixed(3)}°, {comparisonCell.longitude.toFixed(3)}° · +{playbackHour} h</p>
        <table className="mt-3 w-full text-left text-[11px] tabular-nums"><thead className="border-b border-[#36536a] text-[#9db1c2]"><tr><th className="py-2 font-normal">Field</th><th className="font-normal">Baseline</th><th className="font-normal">Scenario</th><th className="font-normal">Δ</th></tr></thead><tbody>{comparisonCell.rows.map((row) => <tr key={row.variable} className="border-b border-[#203445]"><td className="py-3">{row.variable === 'temperature' ? 'Temp °C' : 'Salinity'}</td><td>{row.baseline?.toFixed(2) ?? '—'}</td><td>{row.scenario?.toFixed(2) ?? '—'}</td><td className="text-[#79dcd5]">{row.change == null ? '—' : `${row.change > 0 ? '+' : ''}${row.change.toFixed(2)}`}</td></tr>)}<tr><td className="py-3">Speed m/s</td><td>{comparisonCell.speed?.toFixed(3) ?? '—'}</td><td colSpan={2} className="text-[#f4b860]">Response not solved</td></tr></tbody></table>
        <p className="text-[10px] text-[#9db1c2]">Freshwater fraction {(comparisonCell.fraction * 100).toFixed(1)}%. Salinity in PSS-78.</p>
      </> : <p className="mt-2 text-xs leading-5 text-[#9db1c2]">No moving freshwater is mapped at this time. Advance the timeline, or rerun a legacy replay to calculate fields.</p>}</div>}
      <MetricCard title="Scenario forcing" rows={[["Discharge", `${config.discharge_m3_s.toLocaleString()} m³/s`], ["Pulse", `${config.flood_duration_hours} h`], ["Volume", `${floodVolumeKm3.toFixed(2)} km³`]]}/>
      <MetricCard title="At selected time" rows={[["Active parcels", String(currentFrame?.counts.active ?? '—')], ["Coast-retained", String(currentFrame?.counts.coast_retained ?? '—')], ["Peak Δ temperature", currentPlume ? `${currentPlume.temperature_anomaly_c.toFixed(2)} °C` : '—'], ["Peak Δ salinity", currentPlume ? `${currentPlume.salinity_anomaly_pss.toFixed(2)} PSS` : '—']]}/>
      {!!currentFrame?.depth_profile?.length && <div className="rounded-xl border border-[#29465a] bg-[#091a28]/96 p-4"><h3 className="text-xs font-semibold">Water-column response</h3><p className="mt-1 text-[9px] leading-4 text-[#91a9b8]">Source depth levels · peak local freshwater fraction · maximum |ΔT| and |ΔS|</p><div className="mt-3 max-h-64 space-y-2 overflow-y-auto pr-1">{currentFrame.depth_profile.map((level) => <div key={level.depth_m} className="grid grid-cols-[42px_1fr_42px] items-center gap-x-2 text-[9px]"><span className="font-mono text-[#91a9b8]">{level.depth_m.toFixed(1)} m</span><div className="h-1.5 overflow-hidden rounded-full bg-[#193445]"><div className="h-full rounded-full bg-[#36d9cc]" style={{ width: `${Math.min(100, level.peak_freshwater_fraction * 100)}%` }}/></div><span className="text-right font-mono text-[#79dcd5]">{(level.peak_freshwater_fraction * 100).toFixed(1)}%</span><span className="col-span-3 text-right font-mono text-[#7890a2]">|ΔT| {level.peak_absolute_temperature_change_c.toFixed(2)} °C · |ΔS| {level.peak_absolute_salinity_change_pss.toFixed(2)} PSS</span></div>)}</div></div>}
      {budget && <MetricCard title="Freshwater budget" rows={[["Released", `${(budget.released_volume_m3 / 1e6).toFixed(2)} million m³`], ["In mapped water", `${(budget.water_in_grid_m3 / 1e6).toFixed(2)} million m³`], ["Coast-retained", `${(budget.coast_retained_volume_m3 / 1e6).toFixed(2)} million m³`], ["Exited domain", `${(budget.exited_volume_m3 / 1e6).toFixed(2)} million m³`], ["Unresolved on grid", `${(budget.unresolved_volume_m3 / 1e6).toFixed(2)} million m³`], ["Balance residual", `${budget.balance_error_m3.toExponential(1)} m³`]]}/>}
      <div className="rounded-xl border border-amber-400/25 bg-[#17180f]/94 p-4 text-[10px] leading-5 text-amber-100"><div className="flex gap-2 font-semibold"><AlertTriangle size={15}/>Decision boundary</div><p className="mt-2 text-[#c9b990]">{limitation ?? 'This is a screening workflow, not an operational flood or inundation forecast.'}</p></div>
      <div className="flex gap-2 rounded-xl border border-[#27545a] bg-[#0c2428]/94 p-4 text-[10px] leading-5 text-[#bde7e4]"><ShieldCheck size={15} className="shrink-0"/>Every run exports source time, grid checksum, forcing, solver, random seed, and model limitations.</div>
    </aside>
    {showEvidence && <ScientificEvidence onClose={() => setShowEvidence(false)}/>}
  </main>;
}

function NumberField({ label, value, step, onChange }: { label: string; value: number; step: number; onChange: (value: number) => void }) {
  return <label className="block text-[10px] text-[#92a9b9]">{label}<input className="scientific-input mt-1" type="number" value={value} step={step} onChange={(event) => onChange(Number(event.target.value))}/></label>;
}

function RangeField({ label, value, suffix, min, max, step, onChange }: { label: string; value: number; suffix: string; min: number; max: number; step: number; onChange: (value: number) => void }) {
  return <label className="mt-4 block text-[10px] text-[#92a9b9]"><span className="flex justify-between"><span>{label}</span><b className="font-mono text-[#d8e5eb]">{value.toLocaleString()} {suffix}</b></span><input className="mt-2 w-full accent-[#36d9cc]" type="range" value={value} min={min} max={max} step={step} onChange={(event) => onChange(Number(event.target.value))}/></label>;
}

function OverlayButton({ active, label, icon, onClick }: { active: boolean; label: string; icon?: React.ReactNode; onClick: () => void }) {
  return <button type="button" onClick={onClick} className={`flex items-center justify-center gap-1 rounded-md border px-2 py-2 text-[9px] font-semibold transition ${active ? 'border-[#36d9cc] bg-[#36d9cc] text-[#041116]' : 'border-[#29465a] bg-[#0b1d2a] text-[#93aabd] hover:border-[#36d9cc]/60'}`}>{icon}{label}</button>;
}

function MetricCard({ title, rows }: { title: string; rows: string[][] }) {
  return <div className="rounded-xl border border-[#29465a] bg-[#091a28]/96 p-4 backdrop-blur-xl"><h3 className="text-xs font-semibold">{title}</h3><dl className="mt-3 space-y-2">{rows.map(([label, value]) => <div key={label} className="flex justify-between gap-3 text-[10px]"><dt className="text-[#7890a2]">{label}</dt><dd className="font-mono text-[#d8e5eb]">{value}</dd></div>)}</dl></div>;
}
