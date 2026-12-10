import type { FlowGrid } from './flowField';

const API_BASE = import.meta.env.VITE_OCEANLENS_API ?? '/api/v1';
const fieldCache = new Map<string, Promise<VolumeField>>();
const flowGridCache = new Map<string, Promise<FlowGrid>>();

export interface ScientificVariable {
  id: 'temperature' | 'salinity' | 'speed';
  label: string;
  quantity: string;
  units: string;
  valid_min: number;
  valid_max: number;
  palette: string;
}

export interface ScientificDataset {
  id: string;
  title: string;
  origin_kind: 'synthetic' | 'reanalysis' | 'analysis' | 'forecast' | 'upload';
  source_name: string;
  source_url?: string;
  license: string;
  checksum: string;
  retrieved_at: string;
  longitude_range: [number, number];
  latitude_range: [number, number];
  depth_range_m: [number, number];
  times: string[];
  variables: ScientificVariable[];
  synthetic_warning?: string;
}

export interface VolumeField {
  dataset_id: string;
  origin_kind: string;
  synthetic_warning?: string;
  variable: ScientificVariable;
  time: string;
  shape: [number, number, number];
  lower: number;
  scale: number;
  invalid_value: number;
  values: Uint8Array;
  longitudes: number[];
  latitudes: number[];
  depths_m: number[];
  checksum: string;
  observation_correction?: ObservationCorrectionSummary;
}

export interface DisplayRange { minimum: number; maximum: number; depth_m: number; method: string }

export interface SourceWindowStatus { id: string; status: 'running' | 'ready' | 'failed' | 'missing'; dataset_id?: string; detail?: string; progress?: string }

export interface ReleaseSupport {
  supported: boolean;
  reason?: string;
  requested_release: { latitude: number; longitude: number };
  resolved_release?: { latitude: number; longitude: number };
  snap_distance_km?: number;
  source_depth_m?: number;
  source_time?: string;
  source_checksum: string;
  warning?: string;
}

export interface HourlyForecastSummary {
  dataset_id: string;
  source_checksum: string;
  origin_index: number;
  origin_time: string;
  trained_through: string;
  method: string;
  validation_method: string;
  validation_origins: string[];
  validation: Record<string, Record<string, { cells: number; rmse: number | null; persistence_rmse: number | null; mse_skill_vs_persistence: number | null }>>;
  hourly: Array<{ lead_hours: number; valid_time: string; mean_temperature_c: number; mean_salinity_pss: number; mean_speed_m_s: number }>;
  limitations: string[];
}

export interface ObservationCorrectionSummary {
  requested: boolean;
  applied: boolean;
  source_name: string;
  source_url?: string;
  used_observations: number;
  rejected_observations?: number;
  radius_km?: number;
  maximum_confidence?: number;
  method?: string;
  warning: string;
}

export interface ObservationSummary {
  id: string;
  platform_type: string;
  latitude: number;
  longitude: number;
  observed_at: string;
  max_depth_m: number;
  data_mode: string;
  qc_status: string;
  source_name: string;
  source_url?: string;
}

export interface CurrentVector { latitude: number; longitude: number; u: number; v: number; speed: number; observation_confidence?: number }

export interface OceanInstrument {
  id: string;
  network_id: string;
  name: string;
  platform_type: string;
  latitude: number;
  longitude: number;
  status: string;
  latest_observation_at?: string;
  metadata_updated_at?: string;
  elevation_m?: number;
  water_depth_m?: number;
  measurements: string[];
  owner?: string;
  program?: string;
  country?: string;
  model?: string;
  source_name: string;
  source_url: string;
  history_available: boolean;
}

export interface InstrumentCatalog {
  generated_at: string;
  total: number;
  by_type: Record<string, number>;
  sources: Array<{ id: string; label: string; source_url: string; status: 'live' | 'cached' | 'unavailable'; count: number; updated_at?: string; note: string }>;
  instruments: OceanInstrument[];
}

export interface InstrumentHistory {
  instrument_id: string;
  source_name: string;
  units: Record<string, string>;
  points: Array<{ observed_at: string; measurements: Record<string, number | null> }>;
  source_urls: string[];
  source_errors: Record<string, string>;
}

export interface ProfileSeries {
  depth_m: number[];
  values: Array<number | null>;
  units: string;
  quantity: string;
}

export interface ProfileComparison {
  observation: ObservationSummary;
  model_time: string;
  distance_km: number;
  time_offset_hours: number;
  accepted_samples: number;
  rejected_samples: number;
  independence_status: string;
  observed_temperature: ProfileSeries;
  model_temperature: ProfileSeries;
  temperature_residual: ProfileSeries;
  observed_salinity: ProfileSeries;
  model_salinity: ProfileSeries;
  salinity_residual: ProfileSeries;
}

export interface SimulationPayload {
  body_diameter_cm?: number;
  body_density_kg_m3?: number;
  water_density_kg_m3?: number;
  water_density_mode?: 'assumed' | 'source';
  vertical_motion_enabled?: boolean;
  vertical_diffusivity_m2_s?: number;
  maximum_vertical_speed_m_s?: number;
  dataset_id: string;
  release_time_index: number;
  release_latitude: number;
  release_longitude: number;
  depth_m: number;
  release_radius_m: number;
  particle_count: number;
  duration_seconds: number;
  integration_dt_seconds: number;
  checkpoint_interval_seconds: number;
  diffusivity_m2_s: number;
  random_seed: number;
  device_request: 'auto' | 'cpu' | 'cuda';
  observation_corrected: boolean;
  displayed_particle_limit: number;
  current_preview_density: number;
}

export interface DisasterSimulationPayload {
  dataset_id: string;
  release_latitude: number;
  release_longitude: number;
  release_time_index: number;
  discharge_m3_s: number;
  flood_duration_hours: number;
  scenario_duration_hours: number;
  river_temperature_c: number;
  river_salinity_pss: number;
  release_radius_m: number;
  horizontal_diffusivity_m2_s: number;
  vertical_diffusivity_m2_s?: number;
  mixing_depth_m?: number;
  particle_count: number;
  random_seed: number;
  displayed_particle_limit: number;
}

export interface ScientificSimulationResult {
  run_id: string;
  status: string;
  solver: string;
  resolved_device: string;
  runtime_ms: number;
  total_particles: number;
  displayed_particles: number;
  counts: Record<string, number>;
  trajectories: Array<{ particle_id: number; status: string; release_elapsed_seconds?: number; terminal_elapsed_seconds?: number | null; points: Array<{ elapsed_seconds: number; latitude: number; longitude: number; depth_m?: number | null }> }>;
  manifest: Record<string, unknown>;
}

export interface ScientificHealth {
  status: string;
  api_version: string;
  compute: { cpu: boolean; cuda: boolean; resolved_device: string; gpu_name?: string; torch_version?: string; cuda_runtime?: string };
}

export interface ValidationEvidence {
  profiles: null | { model_time: string; profiles: number; source_checksum: string; independence_warning: string; metrics: Record<string, Record<string, { samples: number; mae: number; rmse: number; bias: number }>> };
  forecast: null | { source_last_time: string; cadence_hours: number; status: string; unsupported_hours: number[]; cases: Array<{ model: string; origin: string; lead_hours: number; channels: Record<string, { samples: number; rmse?: number; persistence_rmse?: number; mse_skill_vs_persistence?: number | null }> }> };
  drifters: Record<string, { observed_window: string[]; observation_source: string; source_dataset: string; source_checksum: string; track_eligibility: string; metrics_by_lead_hours: Record<string, DrifterMetric>; prior_mobile_metrics_by_lead_hours: Record<string, DrifterMetric>; cross_fitted_error_radius?: { method: string; by_lead_hours: Record<string, { holdout_pairs: number; holdout_platforms: number; empirical_coverage_fraction: number | null; median_radius_km: number | null }> }; excluded: Record<string, number>; limitations: string[] }>;
  historical_cases: Record<string, { case: string; selection_rule: string; method: string; platforms: string[]; source_depth_m: number; source_cadence_hours: number; metrics_by_lead_hours: Record<string, { platforms: number; mean_endpoint_error_km: number; error_range_km: number[]; stationary_mean_endpoint_error_km: number }>; uncertainty_and_limits: string[]; copernicus_source: string; observation_source: string; copernicus_file_checksum_sha256: string; observation_file_checksum_sha256: string }>;
  satellite_salinity: null | { case: string; source_time_window: string[]; method: string; limitations: string[]; observation_url: string; days: Array<{ date: string; all_collocated: SatelliteSalinityMetric; offshore_at_least_50_km: SatelliteSalinityMetric }>; pooled_all_collocated: SatelliteSalinityMetric; pooled_offshore_at_least_50_km: SatelliteSalinityMetric };
  harvey_plume: null | { case: string; pooled: { pixels: number; model_mae_pss: number | null; control_mae_pss: number | null; mae_improvement_pss: number | null }; sampling_uncertainty?: { observed_days: number; mae_improvement_95_interval_pss: number[] | null; interpretation: string }; in_situ_buoys?: { source_url: string; stations: Record<string, { location?: number[]; sensor_depth_m: number; paired_hours: number; rejected_rows: number; pre_event_median_pss?: number; observed_minimum_change_pss?: number; predicted_minimum_change_pss?: number; event_change?: { model_mae_pss: number; control_mae_pss: number; mae_improvement_pss: number } }>; surface_reference_stations?: Record<string, unknown> }; limitations: string[] };
  harvey_input_sensitivity: null | { interpretation: string; summary: Record<string, { paired_hours: number; observed_largest_drop_pss: number; baseline_model_largest_drop_pss: number; tested_model_largest_drop_range_pss: number[]; baseline_mae_improvement_pss: number; tested_mae_improvement_range_pss: number[] }> };
  harvey_river_inputs: null | { case: string; gauges: Array<{ site: string; role: string; daily_mean_count: number; expected_day_count: number; peak_daily_mean_ft3_s: number | null; missing_days: string[]; usable_as_complete_unrouted_mouth_hydrograph: boolean }>; limitations: string[] };
  harvey_currents: null | { case: string; stations: Record<string, { sensor_depth_m: number | null; raw_records: number; hourly: { pairs: number; vector_rmse_m_s: number | null; zero_current_rmse_m_s: number | null; skill_vs_zero_current: number | null; speed_mae_m_s: number | null }; daily: { pairs: number; vector_rmse_m_s: number | null; zero_current_rmse_m_s: number | null; skill_vs_zero_current: number | null; speed_mae_m_s: number | null }; observed_mean_speed_m_s?: number; model_mean_speed_m_s?: number }>; limitations: string[] };
  harvey_hycom: null | { case: string; stations: Record<string, { common_hourly_pairs: number; hycom_2m: { vector_rmse_m_s: number; skill_vs_zero_current: number }; copernicus_2m: { vector_rmse_m_s: number; skill_vs_zero_current: number } }>; limitations: string[] };
  harvey_current_swap: null | { case: string; common_grid: { depth_m: number; common_wet_cells: number; plume_bounds: { south: number; north: number; west: number; east: number } }; results: Record<string, { buoys: Record<string, { paired_hours: number; change_mae_pss: number | null }> }>; limitations: string[] };
  harvey_source_salinity: null | { case: string; method: string; limitations: string[]; source_lineage: { product_manual_url: string; product_sheet_url: string; netcdf_time_coordinate: string; manual_daily_mean_center: string; river_forcing: string; assimilation: string }; stations: Record<string, { reanalysis: { paired_hours: number; event_change_mae_pss: number; observed_peak_drop_pss: number; modeled_peak_drop_pss: number }; frozen_source: { paired_hours: number; event_change_mae_pss: number }; time_centering_sensitivity: Record<string, { event_change_mae_pss: number | null; modeled_peak_drop_pss: number | null }> }> };
  harvey_dynamic_ambient: null | { case: string; method: string; limitations: string[]; stations: Record<string, { scores: { paired_hours: number; ambient_mae_pss: number; plume_mae_pss: number; mae_improvement_pss: number; observed_peak_drop_pss: number; ambient_peak_drop_pss: number; plume_peak_drop_pss: number }; sampling_uncertainty: { observed_days: number; mae_improvement_95_interval_pss: number[] | null } }> };
  unvalidated: string[];
  scope: string;
}

export interface SatelliteSalinityMetric {
  cells: number;
  mean_bias_pss: number | null;
  mean_absolute_error_pss: number | null;
  rmse_pss: number | null;
}

export interface DrifterMetric {
  pairs: number;
  platforms: number;
  mean_error_km: number;
  median_error_km: number;
  stationary_mean_error_km: number;
  platform_equal_mean_improvement_km: number;
  platform_bootstrap_95_ci_km: [number, number] | null;
}

export interface ModelRunManifest {
  created_at: string;
  status: string;
  model: string;
  resolved_device: string;
  gpu_name?: string;
  data_sha256: string;
  metadata: { channel_names: string[]; times: string[]; depths_m: number[]; source: string; source_url: string };
  config: { epochs: number; batch_size: number; patch_size: number; width: number };
  samples: { train_patches: number; validation_patches: number };
  history: Array<{ epoch: number; train_loss: number; validation_loss: number }>;
  limitations: string[];
}

async function request<T>(path: string, options?: RequestInit): Promise<T> {
  const response = await fetch(`${API_BASE}${path}`, options);
  if (!response.ok) {
    const body = await response.text();
    let detail = body;
    try {
      const payload = JSON.parse(body) as { detail?: string };
      detail = payload.detail ?? body;
    } catch {
      // Preserve non-JSON API errors verbatim.
    }
    throw new Error(detail || `Request failed (${response.status})`);
  }
  return response.json() as Promise<T>;
}

export const scientificApi = {
  flowGrid: async (datasetId: string, timeIndex: number, depthM: number, observationCorrected: boolean, timeOffsetHours?: number): Promise<FlowGrid> => {
    const key = `${datasetId}:${timeIndex}:${depthM}:${observationCorrected}:${timeOffsetHours ?? ''}`;
    const cached = flowGridCache.get(key);
    if (cached) return cached;
    const pending = (async () => {
      const payload = await request<Omit<FlowGrid, 'eastward' | 'northward' | 'wetCells'> & { eastward_base64: string; northward_base64: string; wet_cells_base64: string }>(`/datasets/${encodeURIComponent(datasetId)}/flow-grid?time_index=${timeIndex}&depth_m=${depthM}&observation_corrected=${observationCorrected}${timeOffsetHours == null ? '' : `&time_offset_hours=${timeOffsetHours}`}`);
      const decode = (encoded: string) => {
        const binary = atob(encoded);
        const bytes = new Uint8Array(binary.length);
        for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
        return bytes;
      };
      const floats = (encoded: string) => {
        const bytes = decode(encoded);
        const view = new DataView(bytes.buffer);
        return Float32Array.from({ length: bytes.length / 4 }, (_, index) => view.getFloat32(index * 4, true));
      };
      return { ...payload, eastward: floats(payload.eastward_base64), northward: floats(payload.northward_base64), wetCells: decode(payload.wet_cells_base64) };
    })();
    flowGridCache.set(key, pending);
    if (flowGridCache.size > 48) flowGridCache.delete(flowGridCache.keys().next().value!);
    void pending.catch(() => { if (flowGridCache.get(key) === pending) flowGridCache.delete(key); });
    return pending;
  },
  validationEvidence: () => request<ValidationEvidence>('/validation-evidence'),
  health: () => request<ScientificHealth>('/health'),
  latestModelRun: () => request<ModelRunManifest>('/model-runs/latest'),
  datasets: () => request<ScientificDataset[]>('/datasets'),
  releaseSupport: (datasetId: string, latitude: number, longitude: number, timeIndex: number, depthM?: number) => request<ReleaseSupport>(`/datasets/${encodeURIComponent(datasetId)}/release-support?latitude=${latitude}&longitude=${longitude}&time_index=${timeIndex}${depthM == null ? '' : `&depth_m=${depthM}`}`),
  requestSourceWindow: (region: 'indian' | 'global', start: string, end: string) => request<SourceWindowStatus>('/source-windows', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ region, start, end }) }),
  sourceWindowStatus: (id: string) => request<SourceWindowStatus>(`/source-windows/${encodeURIComponent(id)}`),
  displayRange: (datasetId: string, variable: string, depthIndex: number) => request<DisplayRange>(`/datasets/${encodeURIComponent(datasetId)}/display-range?variable=${variable}&depth_index=${depthIndex}`),
  nextDayForecast: () => request<HourlyForecastSummary>('/forecast/next-day'),
  async nextDayField(originIndex: number, leadHours: number, variable: string): Promise<VolumeField> {
    const payload = await request<Omit<VolumeField, 'values'> & { values_base64: string }>(`/forecast/next-day/field?origin_index=${originIndex}&lead_hours=${leadHours}&variable=${variable}`);
    const binary = atob(payload.values_base64);
    const values = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index += 1) values[index] = binary.charCodeAt(index);
    const { values_base64: _encoded, ...metadata } = payload;
    return { ...metadata, values };
  },
  async nextDayFlowGrid(originIndex: number, leadHours: number): Promise<FlowGrid> {
    const payload = await request<Omit<FlowGrid, 'eastward' | 'northward' | 'wetCells'> & { eastward_base64: string; northward_base64: string; wet_cells_base64: string }>(`/forecast/next-day/flow-grid?origin_index=${originIndex}&lead_hours=${leadHours}`);
    const decode = (encoded: string) => Uint8Array.from(atob(encoded), (character) => character.charCodeAt(0));
    const floats = (encoded: string) => {
      const bytes = decode(encoded);
      const view = new DataView(bytes.buffer);
      return Float32Array.from({ length: bytes.length / 4 }, (_, index) => view.getFloat32(index * 4, true));
    };
    return { ...payload, eastward: floats(payload.eastward_base64), northward: floats(payload.northward_base64), wetCells: decode(payload.wet_cells_base64) };
  },
  observations: (datasetId: string) => request<ObservationSummary[]>(`/observations?dataset_id=${encodeURIComponent(datasetId)}`),
  vectors: (datasetId: string, timeIndex: number, depthM: number, density = 72, observationCorrected = false, timeOffsetHours?: number) => request<CurrentVector[]>(`/datasets/${encodeURIComponent(datasetId)}/vectors?time_index=${timeIndex}&depth_m=${depthM}&density=${density}&observation_corrected=${observationCorrected}${timeOffsetHours == null ? '' : `&time_offset_hours=${timeOffsetHours}`}`),
  instruments: () => request<InstrumentCatalog>('/instruments'),
  instrumentHistory: (instrumentId: string, hours = 24) => request<InstrumentHistory>(`/instruments/${encodeURIComponent(instrumentId)}/history?hours=${hours}`),
  comparison: (datasetId: string, observationId: string) => request<ProfileComparison>(`/observations/${encodeURIComponent(observationId)}/comparison?dataset_id=${encodeURIComponent(datasetId)}`),
  field(datasetId: string, variable: string, timeIndex: number, observationCorrected = false, timeOffsetHours?: number): Promise<VolumeField> {
    const key = `${datasetId}:${variable}:${timeIndex}:${observationCorrected}:${timeOffsetHours ?? ''}`;
    const cached = fieldCache.get(key);
    if (cached) return cached;
    const pending = (async () => {
      const payload = await request<Omit<VolumeField, 'values'> & { values_base64: string }>(`/datasets/${encodeURIComponent(datasetId)}/field-json?variable=${variable}&time_index=${timeIndex}&observation_corrected=${observationCorrected}${timeOffsetHours == null ? '' : `&time_offset_hours=${timeOffsetHours}`}`);
      const binary = atob(payload.values_base64);
      const values = new Uint8Array(binary.length);
      for (let index = 0; index < binary.length; index += 1) values[index] = binary.charCodeAt(index);
      const { values_base64: _encoded, ...metadata } = payload;
      return { ...metadata, values };
    })();
    fieldCache.set(key, pending);
    if (fieldCache.size > 96) fieldCache.delete(fieldCache.keys().next().value!);
    void pending.catch(() => { if (fieldCache.get(key) === pending) fieldCache.delete(key); });
    return pending;
  },
  simulate: (payload: SimulationPayload) => request<ScientificSimulationResult>('/simulations', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload),
  }),
  disasterSimulation: (payload: DisasterSimulationPayload) => request<ScientificSimulationResult>('/disaster-simulations', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload),
  }),
};
