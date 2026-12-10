import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Cpu, Crosshair, Globe2, Loader2, LocateFixed, MapPinned, Pause, Play, RotateCcw, ShieldCheck } from 'lucide-react';
import { scientificApi, type ReleaseSupport, type ScientificDataset, type ScientificSimulationResult, type SimulationPayload } from '../services/scientificApi';

type SimulationScope = 'global' | 'regional';
const globalDatasetId = 'copernicus-glo12-global-hourly-overview';
const isGlobalDataset = (datasetId: string) => datasetId.includes('global-surface') || datasetId === globalDatasetId || datasetId.startsWith('window-global-');
const sourceContains = (source: ScientificDataset, latitude: number, longitude: number) =>
  latitude >= source.latitude_range[0] && latitude <= source.latitude_range[1]
  && (isGlobalDataset(source.id) || (longitude >= source.longitude_range[0] && longitude <= source.longitude_range[1]));

const baseConfig: SimulationPayload = {
  dataset_id: 'copernicus-glo12-indian-history-15d',
  release_time_index: 9,
  release_latitude: 8.8,
  release_longitude: 75,
  depth_m: 0.494025,
  release_radius_m: 2_000,
  particle_count: 120,
  duration_seconds: 21_600,
  integration_dt_seconds: 900,
  checkpoint_interval_seconds: 3_600,
  diffusivity_m2_s: 0,
  random_seed: 42,
  device_request: 'auto',
  observation_corrected: false,
  displayed_particle_limit: 120,
  current_preview_density: 36,
  body_diameter_cm: 1,
  body_density_kg_m3: 1_025,
  water_density_kg_m3: 1_025,
  water_density_mode: 'source',
  vertical_motion_enabled: true,
  vertical_diffusivity_m2_s: 0.00001,
  maximum_vertical_speed_m_s: 0.5,
};

interface ScientificSimulationProps {
  releaseLatitude: number;
  releaseLongitude: number;
  isPickingCoordinates: boolean;
  onPickingChange: (active: boolean) => void;
  onReleaseChange: (latitude: number, longitude: number) => void;
  onVisualConfigChange: (particleCount: number, releaseRadiusKm: number, particleSize: number) => void;
  onDepthChange: (depthM: number) => void;
  onResultChange: (result: ScientificSimulationResult | null) => void;
  onPlaybackHourChange: (hour: number) => void;
  onDurationChange: (hours: number) => void;
  onFlyToRelease: () => void;
  onViewGlobal: () => void;
}

export function ScientificSimulation({
  releaseLatitude,
  releaseLongitude,
  isPickingCoordinates,
  onPickingChange,
  onReleaseChange,
  onVisualConfigChange,
  onDepthChange,
  onResultChange,
  onPlaybackHourChange,
  onDurationChange,
  onFlyToRelease,
  onViewGlobal,
}: ScientificSimulationProps) {
  const [scope, setScope] = useState<SimulationScope>('regional');
  const [datasets, setDatasets] = useState<ScientificDataset[]>([]);
  const [config, setConfig] = useState<SimulationPayload>(() => ({
    ...baseConfig,
    release_latitude: releaseLatitude,
    release_longitude: releaseLongitude,
  }));
  const [particleSize, setParticleSize] = useState(3);
  const [result, setResult] = useState<ScientificSimulationResult | null>(null);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState('');
  const [progress, setProgress] = useState(1);
  const [isPlaying, setIsPlaying] = useState(false);
  const [releaseSupport, setReleaseSupport] = useState<ReleaseSupport | null>(null);
  const [releaseSupportError, setReleaseSupportError] = useState('');
  const preserveResultForResolvedRelease = useRef(false);

  useEffect(() => {
    scientificApi.datasets().then(setDatasets).catch(() => setDatasets([]));
  }, []);

  useEffect(() => {
    let cancelled = false;
    setReleaseSupport(null);
    setReleaseSupportError('');
    if (!datasets.some((source) => source.id === config.dataset_id && sourceContains(source, config.release_latitude, config.release_longitude))) return;
    const timer = window.setTimeout(() => {
      scientificApi.releaseSupport(config.dataset_id, config.release_latitude, config.release_longitude, config.release_time_index, config.depth_m).then((support) => {
        if (!cancelled) setReleaseSupport(support);
      }).catch((reason) => {
        if (!cancelled) setReleaseSupportError(reason instanceof Error ? reason.message : String(reason));
      });
    }, 150);
    return () => { cancelled = true; window.clearTimeout(timer); };
  }, [config.dataset_id, config.depth_m, config.release_latitude, config.release_longitude, config.release_time_index, datasets]);

  useEffect(() => {
    setConfig((previous) => ({
      ...previous,
      release_latitude: releaseLatitude,
      release_longitude: releaseLongitude,
    }));
    if (preserveResultForResolvedRelease.current) {
      preserveResultForResolvedRelease.current = false;
      return;
    }
    setResult(null);
    onResultChange(null);
  }, [releaseLatitude, releaseLongitude]);

  useEffect(() => {
    if (!isPlaying || !result) return;
    const timer = window.setInterval(() => {
      setProgress((previous) => Math.min(1, previous + 0.01));
    }, 100);
    return () => window.clearInterval(timer);
  }, [isPlaying, result]);

  useEffect(() => {
    if (!result) return;
    const effectiveHours = Number(result.manifest.effective_duration_seconds ?? config.duration_seconds) / 3_600;
    onPlaybackHourChange(progress * effectiveHours);
    if (isPlaying && progress >= 1) setIsPlaying(false);
  }, [config.duration_seconds, isPlaying, onPlaybackHourChange, progress, result]);

  const updateRelease = (latitude: number, longitude: number) => {
    const boundedLatitude = scope === 'global' ? Math.max(-80, Math.min(90, latitude)) : Math.max(-10, Math.min(30, latitude));
    const boundedLongitude = scope === 'global' ? Math.max(-180, Math.min(180, longitude)) : Math.max(60, Math.min(100, longitude));
    setConfig((previous) => ({ ...previous, release_latitude: boundedLatitude, release_longitude: boundedLongitude }));
    onReleaseChange(boundedLatitude, boundedLongitude);
    setResult(null);
    onResultChange(null);
  };

  const applyScope = (nextScope: SimulationScope) => {
    const isGlobal = nextScope === 'global';
    const hourlyGlobal = datasets.find((dataset) => dataset.id === globalDatasetId);
    const globalSource = hourlyGlobal ?? datasets.find((dataset) => dataset.id === 'copernicus-glo12-global-surface');
    const globalDepth = globalSource?.depth_range_m[0] ?? 0.494025;
    const latitude = isGlobal ? Math.max(-80, Math.min(90, config.release_latitude)) : Math.max(-10, Math.min(30, config.release_latitude));
    const longitude = isGlobal ? Math.max(-180, Math.min(180, config.release_longitude)) : Math.max(60, Math.min(100, config.release_longitude));
    setScope(nextScope);
    setConfig((previous) => ({
      ...previous,
      dataset_id: isGlobal ? globalSource?.id ?? 'copernicus-glo12-global-surface' : 'copernicus-glo12-indian-history-15d',
      release_time_index: isGlobal ? 0 : Math.min(previous.release_time_index, 13),
      duration_seconds: isGlobal && hourlyGlobal ? Math.min(previous.duration_seconds, (hourlyGlobal.times.length - 1) * 3_600) : previous.duration_seconds,
      depth_m: isGlobal ? globalDepth : previous.depth_m,
      vertical_motion_enabled: !isGlobal,
      observation_corrected: !isGlobal,
      release_latitude: latitude,
      release_longitude: longitude,
      current_preview_density: isGlobal ? 36 : 44,
    }));
    onReleaseChange(latitude, longitude);
    onDepthChange(isGlobal ? globalDepth : config.depth_m);
    setResult(null);
    onResultChange(null);
    if (isGlobal) onViewGlobal();
  };

  const updateParticleCount = (particleCount: number) => {
    const boundedCount = Math.max(25, Math.min(2_000, Math.round(particleCount)));
    const displayedLimit = Math.min(config.displayed_particle_limit, boundedCount);
    setConfig((previous) => ({ ...previous, particle_count: boundedCount, displayed_particle_limit: displayedLimit }));
    onVisualConfigChange(boundedCount, config.release_radius_m / 1000, particleSize);
  };

  const updateReleaseRadius = (radiusKm: number) => {
    const boundedRadius = Math.max(0.5, Math.min(25, radiusKm));
    setConfig((previous) => ({ ...previous, release_radius_m: boundedRadius * 1000 }));
    onVisualConfigChange(config.particle_count, boundedRadius, particleSize);
  };

  const updateParticleSize = (size: number) => {
    setParticleSize(size);
    onVisualConfigChange(config.particle_count, config.release_radius_m / 1000, size);
  };

  const applyPreset = (preset: 'diagnostic' | 'day' | 'five-day') => {
    const presetConfig = preset === 'diagnostic'
      ? { particle_count: 80, displayed_particle_limit: 80, release_radius_m: 1_000, duration_seconds: 21_600, integration_dt_seconds: 900, diffusivity_m2_s: 0 }
      : preset === 'five-day'
        ? { particle_count: 300, displayed_particle_limit: 300, release_radius_m: 4_000, duration_seconds: 432_000, integration_dt_seconds: 900, diffusivity_m2_s: 5 }
        : { particle_count: 160, displayed_particle_limit: 160, release_radius_m: 2_000, duration_seconds: 86_400, integration_dt_seconds: 900, diffusivity_m2_s: 0 };
    const durationSeconds = Math.min(presetConfig.duration_seconds, Math.max(3_600, availableDurationHours * 3_600));
    setConfig((previous) => ({ ...previous, ...presetConfig, duration_seconds: durationSeconds }));
    onVisualConfigChange(presetConfig.particle_count, presetConfig.release_radius_m / 1_000, particleSize);
    onDurationChange(durationSeconds / 3_600);
    setResult(null);
    onResultChange(null);
  };

  const run = async () => {
    onPickingChange(false);
    setRunning(true);
    setError('');
    try {
      const simulation = await scientificApi.simulate(config);
      const resolvedRelease = simulation.manifest.resolved_release as { latitude?: number; longitude?: number } | undefined;
      if (Number.isFinite(resolvedRelease?.latitude) && Number.isFinite(resolvedRelease?.longitude)) {
        const resolvedLatitude = Number(resolvedRelease?.latitude);
        const resolvedLongitude = Number(resolvedRelease?.longitude);
        if (Math.abs(resolvedLatitude - config.release_latitude) > 1e-5 || Math.abs(resolvedLongitude - config.release_longitude) > 1e-5) {
          preserveResultForResolvedRelease.current = true;
          setConfig((previous) => ({ ...previous, release_latitude: resolvedLatitude, release_longitude: resolvedLongitude }));
          onReleaseChange(resolvedLatitude, resolvedLongitude);
        }
      }
      setResult(simulation);
      onResultChange(simulation);
      setProgress(1);
      onPlaybackHourChange(Number(simulation.manifest.effective_duration_seconds ?? config.duration_seconds) / 3_600);
      if (scope === 'global') onViewGlobal();
      else onFlyToRelease();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setRunning(false);
    }
  };

  const exportResult = () => {
    if (!result) return;
    const blob = new Blob([JSON.stringify(result, null, 2)], { type: 'application/json' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = `${result.run_id}.json`;
    link.click();
    URL.revokeObjectURL(link.href);
  };

  const radiusKm = config.release_radius_m / 1000;
  const durationHours = config.duration_seconds / 3_600;
  const playbackDurationHours = result ? Number(result.manifest.effective_duration_seconds ?? config.duration_seconds) / 3_600 : durationHours;
  const releaseDensity = config.particle_count / (Math.PI * radiusKm * radiusKm);
  const globalAvailable = datasets.some((dataset) => isGlobalDataset(dataset.id));
  const selectedDataset = datasets.find((dataset) => dataset.id === config.dataset_id);
  const selectedSourceCoversRelease = selectedDataset ? sourceContains(selectedDataset, config.release_latitude, config.release_longitude) : false;
  const resolvedDepthM = selectedDataset ? Math.max(selectedDataset.depth_range_m[0], Math.min(selectedDataset.depth_range_m[1], config.depth_m)) : config.depth_m;
  const verifiedRelease = releaseSupport?.requested_release.latitude === config.release_latitude
    && releaseSupport.requested_release.longitude === config.release_longitude
    && releaseSupport.source_checksum === selectedDataset?.checksum
    && Math.abs(Number(releaseSupport.source_depth_m) - resolvedDepthM) < 0.01
    && new Date(releaseSupport.source_time ?? '').getTime() === new Date(selectedDataset?.times[config.release_time_index] ?? '').getTime()
    ? releaseSupport : null;
  const releaseReady = selectedSourceCoversRelease && verifiedRelease?.supported && Number(verifiedRelease.snap_distance_km) <= 25;
  const availableDurationHours = selectedDataset && selectedDataset.times.length > 1
    ? Math.max(1, Math.floor((new Date(selectedDataset.times.at(-1)!).getTime() - new Date(selectedDataset.times[config.release_time_index] ?? selectedDataset.times[0]).getTime()) / 3_600_000))
    : 336;
  const observationCorrection = result?.manifest.observation_correction as { applied?: boolean; used_observations?: number; release_confidence?: number } | undefined;
  const currentFieldLabel = scope === 'global'
    ? selectedDataset && selectedDataset.times.length > 1 ? 'GLO12 hourly · sampled 1°' : 'GLO12 native · one time'
    : observationCorrection?.applied ? `GLO12 + ${observationCorrection.used_observations ?? 0} OSMC` : 'GLO12 Indian Ocean';
  const drift = result ? summarizeDrift(result) : null;
  const releaseSnapKm = Number(result?.manifest.release_snap_distance_km ?? 0);
  const releaseTime = typeof result?.manifest.release_time === 'string' ? new Date(result.manifest.release_time).toLocaleString() : '—';

  return <main className="pointer-events-none absolute inset-x-0 bottom-0 top-[68px] z-10 flex flex-col overflow-hidden text-[#e9f1f7]">
    <div className="flex min-h-0 flex-1 gap-4 p-4">
      <aside className="pointer-events-auto w-[300px] shrink-0 overflow-y-auto rounded-xl border border-[#29465a] bg-[#0a1a28]/95 p-4 shadow-2xl backdrop-blur-xl">
        <h1 className="text-lg font-semibold">Release setup</h1>
        <p className="mt-1 text-xs leading-5 text-[#9db1c2]">Choose a wet location directly on the globe, then configure the release footprint.</p>
        <div className="mt-4 rounded-xl border border-[#29465a] bg-[#071521] p-1.5">
          <div className="grid grid-cols-2 gap-1.5">
            <ScopeButton active={scope === 'global'} icon={<Globe2 size={14}/>} label="Global surface" onClick={() => applyScope('global')}/>
            <ScopeButton active={scope === 'regional'} icon={<MapPinned size={14}/>} label="Regional depth" onClick={() => applyScope('regional')}/>
          </div>
          <p className="px-2 pb-1 pt-2 text-[9px] leading-4 text-[#7890a2]">{scope === 'global' ? `Choose sampled 1° hourly currents for time-varying transport or the native 1/12° single snapshot${globalAvailable ? '' : ' · source cache unavailable'}.` : 'Four downloaded depths across 60-100 E, 10 S-30 N with optional local OSMC correction.'}</p>
        </div>
        <label className="mt-3 block text-[10px] text-[#92a9b9]">Ocean source<select aria-label="Simulation ocean source" className="scientific-input mt-1" value={config.dataset_id} onChange={(event) => { const next = datasets.find((dataset) => dataset.id === event.target.value); if (!next) return; const nextScope = isGlobalDataset(next.id) ? 'global' : 'regional'; const remaining = next.times.length > 1 ? Math.floor((new Date(next.times.at(-1)!).getTime() - new Date(next.times[0]).getTime()) / 3_600_000) : 336; setScope(nextScope); setConfig((previous) => ({ ...previous, dataset_id: next.id, release_time_index: 0, depth_m: nextScope === 'global' ? next.depth_range_m[0] : Math.max(next.depth_range_m[0], Math.min(next.depth_range_m[1], previous.depth_m)), duration_seconds: Math.min(previous.duration_seconds, remaining * 3_600), vertical_motion_enabled: nextScope === 'regional' && next.depth_range_m[1] > next.depth_range_m[0] && previous.vertical_motion_enabled, observation_corrected: nextScope === 'regional' && !next.id.startsWith('window-') && next.id !== 'copernicus-glo12-indian-hourly-surface' && next.id !== 'copernicus-glo12-godavari-water-column-6h' })); setResult(null); onResultChange(null); }}>{datasets.filter((item) => item.origin_kind !== 'synthetic' && (scope === 'global' ? isGlobalDataset(item.id) : !isGlobalDataset(item.id))).map((item) => <option key={item.id} value={item.id}>{item.title}</option>)}</select></label>
        {selectedDataset && <label className="mt-3 block text-[10px] text-[#92a9b9]">Release analysis time<select aria-label="Simulation release time" disabled={selectedDataset.times.length < 2} className="scientific-input mt-1 disabled:opacity-50" value={config.release_time_index} onChange={(event) => { const releaseTimeIndex = Number(event.target.value); const remaining = Math.max(1, Math.floor((new Date(selectedDataset.times.at(-1)!).getTime() - new Date(selectedDataset.times[releaseTimeIndex]).getTime()) / 3_600_000)); const duration = Math.min(config.duration_seconds, remaining * 3_600); setConfig((previous) => ({ ...previous, release_time_index: releaseTimeIndex, duration_seconds: duration })); onDurationChange(duration / 3_600); }}>{selectedDataset.times.map((time, index) => <option key={time} value={index} disabled={selectedDataset.times.length > 1 && index === selectedDataset.times.length - 1}>{new Date(time).toLocaleString()}{selectedDataset.times.length > 1 && index === selectedDataset.times.length - 1 ? ' · no future frame' : ''}</option>)}</select><span className="mt-1 block text-[9px] text-[#71899a]">{selectedDataset.times.length > 1 ? `${availableDurationHours} h of time-varying currents available.` : 'One source snapshot is held fixed; no temporal evolution is claimed.'}</span></label>}
        <div className="mt-4 grid grid-cols-3 gap-1.5">
          <PresetButton label="Quick" onClick={() => applyPreset('diagnostic')}/>
          <PresetButton label="1 day" onClick={() => applyPreset('day')}/>
          <PresetButton label="5 days" onClick={() => applyPreset('five-day')}/>
        </div>
        <button onClick={() => onPickingChange(!isPickingCoordinates)} className={`mt-4 flex w-full items-center justify-center gap-2 rounded-lg border py-2.5 text-xs font-semibold transition ${isPickingCoordinates ? 'border-[#f4b860] bg-[#f4b860] text-[#171006]' : 'border-[#36d9cc]/60 bg-[#36d9cc]/10 text-[#7ef4eb] hover:bg-[#36d9cc]/20'}`}><Crosshair size={15}/>{isPickingCoordinates ? 'Click the ocean now' : 'Pick release on globe'}</button>
        <button onClick={onFlyToRelease} className="mt-2 flex w-full items-center justify-center gap-2 rounded-lg border border-[#36536a] py-2 text-[11px] text-[#b9cad5] hover:border-[#36d9cc]"><LocateFixed size={14}/>Fly to release</button>
        <div className="mt-4 grid grid-cols-2 gap-2"><NumberInput label="Latitude" value={config.release_latitude} step={0.01} onChange={(value) => updateRelease(value, config.release_longitude)}/><NumberInput label="Longitude" value={config.release_longitude} step={0.01} onChange={(value) => updateRelease(config.release_latitude, value)}/></div>
        {scope === 'global'
          ? <div className="mt-3 rounded-lg border border-[#244356] bg-[#0a1c29] px-3 py-2 text-[10px] text-[#9db1c2]"><span className="text-[#d7e3ea]">Analysis depth</span><span className="float-right font-mono text-[#65e9df]">0.494 m surface</span></div>
          : <NumberInput label="Depth · m" value={config.depth_m} step={1} onChange={(value) => { const depthM = Math.max(0.494025, Math.min(1_941.8929, value)); setConfig({ ...config, depth_m: depthM }); onDepthChange(depthM); }}/>
        }
        <RangeInput label="Release radius" value={radiusKm} suffix="km" min={0.5} max={25} step={0.5} onChange={updateReleaseRadius}/>
        <RangeInput label="Simulation particles" value={config.particle_count} suffix="" min={25} max={2_000} step={25} onChange={updateParticleCount}/>
        <RangeInput label="Rendered particles" value={config.displayed_particle_limit} suffix="" min={25} max={Math.min(1_000, config.particle_count)} step={25} onChange={(value) => setConfig({ ...config, displayed_particle_limit: Math.round(value) })}/>
        <RangeInput label="Screen marker size" value={particleSize} suffix="px" min={1} max={8} step={0.5} onChange={updateParticleSize}/>
        <fieldset className="mt-4 rounded-lg border border-[#29465a] bg-[#071521] p-3">
          <legend className="px-1 text-xs font-semibold">Body transport physics</legend>
          <label className="mb-3 flex items-start gap-2 text-[10px] text-[#b8cad5]"><input aria-label="Enable vertical body physics" type="checkbox" disabled={scope === 'global' || !selectedDataset || selectedDataset.depth_range_m[1] <= selectedDataset.depth_range_m[0]} checked={config.vertical_motion_enabled ?? false} onChange={(event) => setConfig({ ...config, vertical_motion_enabled: event.target.checked })} className="mt-0.5 accent-[#36d9cc] disabled:opacity-40"/><span>Buoyancy / settling through depth-resolved currents<span className="block text-[#71899a]">Requires a regional multi-depth source.</span></span></label>
          <NumberInput label="Equivalent diameter · cm (max 5000)" value={config.body_diameter_cm ?? 1} step={1} onChange={(value) => setConfig({ ...config, body_diameter_cm: Math.max(0.01, Math.min(5_000, value)) })}/>
          <NumberInput label="Body density · kg/m³" value={config.body_density_kg_m3 ?? 1_025} step={10} onChange={(value) => setConfig({ ...config, body_density_kg_m3: Math.max(0.01, Math.min(25_000, value)) })}/>
          <label className="mt-3 block text-[10px] text-[#92a9b9]">Water density<select aria-label="Water density method" className="scientific-input mt-1" value={config.water_density_mode ?? 'source'} onChange={(event) => setConfig({ ...config, water_density_mode: event.target.value as 'source' | 'assumed' })}><option value="source">Source temperature + salinity (TEOS-10)</option><option value="assumed">Fixed user value</option></select></label>
          {config.water_density_mode === 'assumed' && <NumberInput label="Assumed water density · kg/m³" value={config.water_density_kg_m3 ?? 1_025} step={1} onChange={(value) => setConfig({ ...config, water_density_kg_m3: Math.max(950, Math.min(1_100, value)) })}/>}
          <p className="mt-3 text-[10px] leading-4 text-[#f4b860]">{config.water_density_mode === 'source' ? 'Buoyancy responds to source temperature, salinity and pressure at each trajectory step.' : (config.body_density_kg_m3 ?? 1_025) < (config.water_density_kg_m3 ?? 1_025) ? 'Floating tendency at assumed density.' : (config.body_density_kg_m3 ?? 1_025) > (config.water_density_kg_m3 ?? 1_025) ? 'Sinking tendency at assumed density.' : 'Neutrally buoyant at assumed density.'} Equivalent-sphere mass {(Math.PI / 6 * ((config.body_diameter_cm ?? 1) / 100) ** 3 * (config.body_density_kg_m3 ?? 1_025)).toPrecision(4)} kg.</p>
          {(config.vertical_motion_enabled ?? false) && (
            <NumberInput label="Vertical diffusivity · m²/s" value={config.vertical_diffusivity_m2_s ?? 0} step={0.00001} onChange={(value) => setConfig({ ...config, vertical_diffusivity_m2_s: Math.max(0, Math.min(1, value)) })}/>
          )}
          <p className="mt-2 text-[10px] leading-4 text-[#9db1c2]">Enabled runs use equivalent-sphere drag and depth-varying currents. Source density uses TEOS-10 but cannot resolve salinity fronts finer than the model grid. Wind, waves, vertical ocean velocity, shape and oil weathering are absent.</p>
        </fieldset>
        <RangeInput label="Duration" value={durationHours} suffix="h" min={Math.min(6, availableDurationHours)} max={Math.min(336, availableDurationHours)} step={Math.min(6, availableDurationHours)} onChange={(hours) => { setConfig((previous) => ({ ...previous, duration_seconds: hours * 3_600 })); onDurationChange(hours); }}/>
        <RangeInput label="RK2 integration step" value={config.integration_dt_seconds / 60} suffix="min" min={5} max={60} step={5} onChange={(minutes) => setConfig((previous) => ({ ...previous, integration_dt_seconds: minutes * 60 }))}/>
        <div className="mt-3 rounded-lg border border-[#29465a] bg-[#071521] p-3 text-[10px] leading-4 text-[#91a9b8]"><span className="text-[#d7e3ea]">Release density</span><span className="float-right font-mono text-[#f4b860]">{releaseDensity.toFixed(releaseDensity < 10 ? 1 : 0)} particles/km²</span><br/>Uniform random disk · deterministic seed {config.random_seed}<span className="mt-1 block text-[#65e9df]">Batched RK2 engine · multi-day runs target seconds, not minutes.</span></div>
        <NumberInput label="Diffusivity · m²/s" value={config.diffusivity_m2_s} step={1} onChange={(value) => setConfig({ ...config, diffusivity_m2_s: Math.max(0, value) })}/>
        <NumberInput label="Random seed" value={config.random_seed} step={1} onChange={(value) => setConfig({ ...config, random_seed: Math.round(value) })}/>
        {!selectedSourceCoversRelease && selectedDataset && <p role="alert" className="mt-3 text-[10px] leading-4 text-amber-200">This source does not cover the selected release. Choose a covering source or move the point.</p>}
        {selectedSourceCoversRelease && !verifiedRelease && !releaseSupportError && <p className="mt-3 text-[10px] text-[#91a9b8]">Checking wet-cell and current support at {resolvedDepthM.toFixed(1)} m…</p>}
        {verifiedRelease?.supported && <p className={`mt-3 text-[10px] leading-4 ${Number(verifiedRelease.snap_distance_km) > 25 ? 'text-amber-200' : 'text-[#91a9b8]'}`}>Model release: {verifiedRelease.resolved_release?.latitude.toFixed(3)}°, {verifiedRelease.resolved_release?.longitude.toFixed(3)}° · {verifiedRelease.snap_distance_km?.toFixed(1)} km from selected point. {Number(verifiedRelease.snap_distance_km) > 25 ? 'Move the release closer to supported water before running.' : 'Center support does not guarantee the full release disk.'}</p>}
        {verifiedRelease && !verifiedRelease.supported && <p role="alert" className="mt-3 text-[10px] leading-4 text-amber-200">No valid wet release: {verifiedRelease.reason}</p>}
        {releaseSupportError && <p role="alert" className="mt-3 text-[10px] leading-4 text-red-200">Release check failed: {releaseSupportError}</p>}
        <button onClick={run} disabled={running || isPickingCoordinates || !releaseReady || (scope === 'global' && !globalAvailable)} className="mt-5 flex w-full items-center justify-center gap-2 rounded-lg bg-[#36d9cc] py-2.5 text-xs font-semibold text-[#041116] disabled:opacity-50">{running ? <Loader2 size={15} className="animate-spin"/> : <Play size={15}/>}Run calculation</button>
        {error && <p className="mt-3 rounded-lg border border-red-400/25 bg-red-400/10 p-3 text-xs leading-5 text-red-200">{error}</p>}
        <div className="mt-4 flex gap-2 rounded-lg bg-[#102b31] p-3 text-[10px] leading-4 text-[#bde7e4]"><ShieldCheck size={15} className="shrink-0"/>{scope === 'global' ? selectedDataset && selectedDataset.times.length > 1 ? 'Time-varying 1° overview currents with wet masks and dateline wrapping; not a native-resolution coastal forecast.' : 'Global, time-frozen surface-current diagnostic with dateline wrapping and native wet masks.' : `Regional ${selectedDataset && selectedDataset.times.length > 1 ? 'time-varying' : 'time-frozen'} RK2 transport with GEBCO support. Vertical body physics ${config.vertical_motion_enabled ? 'on' : 'off'}.`}</div>
      </aside>

      <section className={`relative min-w-0 flex-1 overflow-hidden rounded-xl border ${isPickingCoordinates ? 'border-[#f4b860]/80 shadow-[inset_0_0_80px_rgb(244_184_96_/_8%)]' : 'border-[#29465a]/80'}`}>
        <div className="absolute left-5 top-4 z-10 rounded-xl border border-white/10 bg-[#071521]/82 px-4 py-3 shadow-xl backdrop-blur-md"><h2 className="text-xl font-semibold">Where will the currents carry them?</h2><p className="mt-1 text-xs text-[#79dcd5]">{scope === 'global' ? 'Global GLO12 surface currents · periodic RK2 particles' : 'Depth-resolved GLO12 currents · GEBCO-constrained RK2 particles'}</p></div>
        <div className="absolute right-5 top-5 z-10 rounded-lg border border-[#36536a] bg-[#071521]/88 px-3 py-2 font-mono text-[10px] text-[#c7d7e1]">{config.release_latitude.toFixed(3)}°, {config.release_longitude.toFixed(3)}° · {radiusKm.toFixed(1)} km radius</div>
        {result ? <><div className="absolute bottom-6 left-1/2 -translate-x-1/2 rounded-xl border border-[#36d9cc]/35 bg-[#071521]/88 px-5 py-3 text-center text-xs text-[#b9d8d5] backdrop-blur-md"><span className="font-semibold text-[#65e9df]">Trajectories are plotted directly on the globe.</span><br/>{releaseSnapKm > 0.05 ? `Shoreline click resolved ${releaseSnapKm.toFixed(1)} km to the nearest supported ocean cell. ` : ''}Drag or zoom Earth and scrub the {playbackDurationHours}-hour timeline.</div><button onClick={() => { setIsPlaying(false); setResult(null); onResultChange(null); }} className="pointer-events-auto absolute bottom-5 right-5 z-10 flex items-center gap-2 rounded-lg border border-[#3a586c] bg-[#091725] px-3 py-2 text-[10px] text-[#c6d5df] hover:border-[#36d9cc]"><RotateCcw size={13}/>Clear trajectories</button></> : running ? <div className="absolute inset-0 flex items-center justify-center bg-[#06111d]/75 backdrop-blur-sm"><Loader2 className="mr-2 animate-spin"/>Computing RK2 trajectories…</div> : isPickingCoordinates ? <div className="absolute inset-0 flex items-center justify-center"><div className="relative flex h-24 w-24 items-center justify-center rounded-full border border-[#f4b860]/60 bg-[#f4b860]/10 text-[#ffd18b]"><Crosshair size={40}/><span className="absolute top-28 whitespace-nowrap rounded-lg bg-[#071521]/90 px-4 py-2 text-xs">Rotate or zoom, then click an ocean location</span></div></div> : <div className="absolute bottom-6 left-1/2 -translate-x-1/2 rounded-xl border border-white/10 bg-[#071521]/82 px-5 py-3 text-center text-xs text-[#a9bdca] backdrop-blur-md">The interactive globe is your release map. Select <span className="font-semibold text-[#65e9df]">Pick release on globe</span> or edit the coordinates.</div>}
      </section>

      <aside className="pointer-events-auto w-[250px] shrink-0 space-y-4">
        <InfoCard title="Compute" icon={<Cpu size={16}/>} rows={[["Resolved device", result?.resolved_device ?? '—'], ['Solver', result?.solver ?? 'RK2 midpoint'], ['Runtime', result ? `${result.runtime_ms.toFixed(0)} ms` : '—'], ['Current field', currentFieldLabel]]}/>
        <InfoCard title="Scientific support" rows={[["Velocity time", releaseTime], ['Domain', scope === 'global' ? '80 S-90 N, periodic' : 'Indian Ocean subset'], ['Boundary', scope === 'global' ? 'Native GLO12 wet mask' : 'GLO12 mask + GEBCO'], ['OSMC constraints', observationCorrection?.applied ? String(observationCorrection.used_observations ?? 0) : '—']]}/>
        <InfoCard title="Particle outcome" rows={[["Active", String(result?.counts.active ?? '—')], ['Beached', String(result?.counts.beached ?? '—')], ['Exited / invalid', result ? `${result.counts.exited ?? 0} / ${result.counts.invalid ?? 0}` : '—'], ['Mean drift', drift ? `${drift.meanKilometres.toFixed(1)} km` : '—'], ['Mean speed', drift ? `${drift.meanSpeed.toFixed(2)} m/s` : '—']]}/>
        {result && <div className="rounded-xl border border-[#24394a] bg-[#0d1d2b]/95 p-4 text-[11px] text-[#9db1c2] backdrop-blur-xl">Displaying {result.displayed_particles.toLocaleString()} of {result.total_particles.toLocaleString()} simulated particles.<div className="mt-2 font-mono text-[9px]">{result.run_id}</div><button onClick={exportResult} className="mt-3 w-full rounded-md border border-[#36536a] py-2 text-[#d7e3ea] hover:border-[#36d9cc]">Export run + manifest</button></div>}
      </aside>
    </div>
    {result && <div className="pointer-events-auto mx-4 mb-4 flex h-14 items-center gap-4 rounded-xl border border-[#24394a] bg-[#0d1d2b]/95 px-4 backdrop-blur-xl"><button aria-label={isPlaying ? 'Pause trajectory playback' : 'Play trajectory playback'} onClick={() => { if (!isPlaying && progress >= 1) { setProgress(0); onPlaybackHourChange(0); } setIsPlaying((playing) => !playing); }} className="flex h-8 w-8 items-center justify-center rounded-full bg-[#36d9cc] text-[#041116]">{isPlaying ? <Pause size={14}/> : <Play size={14}/>}</button><input aria-label="Trajectory playback" className="flex-1 accent-[#36d9cc]" type="range" min={0} max={1} step={0.01} value={progress} onChange={(event) => { const nextProgress = Number(event.target.value); setIsPlaying(false); setProgress(nextProgress); onPlaybackHourChange(nextProgress * playbackDurationHours); }}/><span className="min-w-14 text-right font-mono text-xs">{Math.round(progress * playbackDurationHours)} h</span></div>}
  </main>;
}

function PresetButton({ label, onClick }: { label: string; onClick: () => void }) {
  return <button type="button" onClick={onClick} className="rounded-md border border-[#29465a] bg-[#071521] px-2 py-1.5 text-[10px] text-[#a9bdca] transition hover:border-[#36d9cc] hover:text-[#65e9df]">{label}</button>;
}

function ScopeButton({ active, icon, label, onClick }: { active: boolean; icon: ReactNode; label: string; onClick: () => void }) {
  return <button type="button" onClick={onClick} className={`flex items-center justify-center gap-1.5 rounded-lg px-2 py-2 text-[10px] font-semibold transition ${active ? 'bg-[#36d9cc] text-[#041116]' : 'text-[#9db1c2] hover:bg-white/5 hover:text-white'}`}>{icon}{label}</button>;
}

function summarizeDrift(result: ScientificSimulationResult) {
  const durationSeconds = Number(result.manifest.effective_duration_seconds ?? 0);
  const distances = result.trajectories.flatMap((trajectory) => {
    const start = trajectory.points[0];
    const end = trajectory.points.at(-1);
    if (!start || !end) return [];
    const latitudeRadians = ((start.latitude + end.latitude) / 2) * Math.PI / 180;
    const northMetres = (end.latitude - start.latitude) * 111_320;
    const eastMetres = (end.longitude - start.longitude) * 111_320 * Math.cos(latitudeRadians);
    return [Math.hypot(eastMetres, northMetres)];
  });
  const meanMetres = distances.reduce((sum, distance) => sum + distance, 0) / Math.max(1, distances.length);
  return { meanKilometres: meanMetres / 1_000, meanSpeed: durationSeconds > 0 ? meanMetres / durationSeconds : 0 };
}

function NumberInput({ label, value, step, onChange }: { label: string; value: number; step: number; onChange: (value: number) => void }) {
  return <label className="mt-3 block text-[11px] text-[#9db1c2]">{label}<input className="scientific-input mt-1" type="number" step={step} value={value} onChange={(event) => onChange(Number(event.target.value))}/></label>;
}

function RangeInput({ label, value, suffix, min, max, step, onChange }: { label: string; value: number; suffix: string; min: number; max: number; step: number; onChange: (value: number) => void }) {
  return <label className="mt-4 block text-[11px] text-[#9db1c2]"><span className="flex justify-between"><span>{label}</span><span className="font-mono text-[#d7e3ea]">{value.toLocaleString()}{suffix ? ` ${suffix}` : ''}</span></span><input className="mt-2 w-full accent-[#36d9cc]" type="range" min={min} max={max} step={step} value={value} onChange={(event) => onChange(Number(event.target.value))}/></label>;
}

function InfoCard({ title, icon, rows }: { title: string; icon?: ReactNode; rows: Array<[string, string]> }) {
  return <div className="rounded-xl border border-[#24394a] bg-[#0d1d2b]/95 p-4 backdrop-blur-xl"><h3 className="flex items-center gap-2 text-sm font-semibold">{icon}{title}</h3><div className="mt-3 space-y-3">{rows.map(([label, value]) => <div key={label} className="flex justify-between gap-3 text-[11px]"><span className="capitalize text-[#7890a2]">{label}</span><span className="text-right font-mono text-[#d7e3ea]">{value}</span></div>)}</div></div>;
}
