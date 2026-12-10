import { HEATMAP_LOOKUPS } from './heatmapPalette';

export interface PlumeBudget {
  released_volume_m3: number;
  scheduled_volume_m3: number;
  water_in_grid_m3: number;
  coast_retained_volume_m3: number;
  exited_volume_m3: number;
  unresolved_volume_m3: number;
  balance_error_m3: number;
}

export interface PlumeFrame {
  elapsed_seconds: number;
  temperature_c: Array<number | null>;
  salinity_pss: Array<number | null>;
  temperature_anomaly_c: Array<number | null>;
  salinity_anomaly_pss: Array<number | null>;
  freshwater_fraction: Array<number | null>;
  current_speed_m_s?: Array<number | null>;
  current_speed_change_m_s?: null;
  current_vectors?: Array<{ latitude: number; longitude: number; u: number; v: number; speed: number; depth_m: number }>;
  depth_profile?: Array<{ depth_m: number; freshwater_volume_m3: number; peak_freshwater_fraction: number; peak_absolute_temperature_change_c: number; peak_absolute_salinity_change_pss: number }>;
  depth_maps?: Array<{ temperature_anomaly_base64: string; salinity_anomaly_base64: string }>;
  budget: PlumeBudget;
  counts: { active: number; coast_retained: number; exited: number };
}

export interface PlumeFields {
  width: number;
  height: number;
  bounds: { west: number; east: number; south: number; north: number };
  frames: PlumeFrame[];
  water_column_depths_m?: number[];
  depth_map_depths_m?: number[];
  vertical_diffusivity_m2_s?: number | null;
  background?: {
    width: number;
    height: number;
    bounds: { west: number; east: number; south: number; north: number };
    scales: Record<PlumeQuantity, { lower: number; scale: number; upper: number }>;
    frames: Array<{ elapsed_seconds: number; temperature_base64: string; salinity_base64: string; speed_base64: string }>;
  };
}

export type PlumeView = 'absolute' | 'anomaly' | 'baseline';
export type PlumeQuantity = 'temperature' | 'salinity' | 'speed';

export function selectPlumeFrame(fields: PlumeFields, hour: number): PlumeFrame {
  return fields.frames.reduce((nearest, frame) => Math.abs(frame.elapsed_seconds - hour * 3600) < Math.abs(nearest.elapsed_seconds - hour * 3600) ? frame : nearest);
}

export function plumeScale(variable: PlumeQuantity, view: PlumeView, fields?: PlumeFields): [number, number] {
  const sourceScale = fields?.background?.scales[variable];
  if (view !== 'anomaly' && sourceScale) return [sourceScale.lower, sourceScale.upper];
  if (variable === 'speed') return [0, 1.5];
  return view === 'anomaly' ? (variable === 'temperature' ? [-5, 5] : [-10, 10]) : (variable === 'temperature' ? [0, 35] : [0, 40]);
}

export function plumeValues(frame: PlumeFrame, variable: PlumeQuantity, view: PlumeView): Array<number | null> {
  if (variable === 'speed') return view === 'anomaly' ? [] : frame.current_speed_m_s ?? [];
  const values = variable === 'temperature' ? frame.temperature_c : frame.salinity_pss;
  const changes = variable === 'temperature' ? frame.temperature_anomaly_c : frame.salinity_anomaly_pss;
  return values.map((value, index) => value === null || changes[index] === null ? null : view === 'anomaly' ? changes[index] : view === 'baseline' ? value - changes[index]! : value);
}

export function strongestPlumeCell(fields: PlumeFields, hour: number) {
  const frame = selectPlumeFrame(fields, hour);
  let index = -1;
  frame.freshwater_fraction.forEach((fraction, candidate) => {
    if (fraction !== null && fraction > 0 && (index < 0 || fraction > frame.freshwater_fraction[index]!)) index = candidate;
  });
  if (index < 0) return null;
  const { west, east, south, north } = fields.bounds;
  const longitude = west + ((index % fields.width) + 0.5) / fields.width * (east - west);
  const latitude = south + (Math.floor(index / fields.width) + 0.5) / fields.height * (north - south);
  const rows = (['temperature', 'salinity'] as const).map((variable) => ({
    variable,
    baseline: plumeValues(frame, variable, 'baseline')[index],
    scenario: plumeValues(frame, variable, 'absolute')[index],
    change: plumeValues(frame, variable, 'anomaly')[index],
  }));
  return { latitude, longitude: ((longitude + 180) % 360 + 360) % 360 - 180, rows, speed: frame.current_speed_m_s?.[index], fraction: frame.freshwater_fraction[index]! };
}

export function createPlumeRaster(fields: PlumeFields, hour: number, variable: PlumeQuantity, view: PlumeView, opacity: number, depthMapIndex = -1): HTMLCanvasElement {
  const frame = selectPlumeFrame(fields, hour);
  const depthMap = depthMapIndex >= 0 ? frame.depth_maps?.[depthMapIndex] : undefined;
  const deepAnomaly = depthMap && variable !== 'speed';
  const encoded = deepAnomaly ? (variable === 'temperature' ? depthMap.temperature_anomaly_base64 : depthMap.salinity_anomaly_base64) : undefined;
  const depthBytes = encoded ? Uint8Array.from(atob(encoded), (character) => character.charCodeAt(0)) : undefined;
  const values = depthBytes ? Array.from(depthBytes, (byte) => byte === 0 ? null : ((byte - 1) / 254 * 2 - 1) * (variable === 'temperature' ? 2 : 10)) : plumeValues(frame, variable, view);
  const displayView = depthBytes ? 'anomaly' : view;
  const [minimum, maximum] = depthBytes && variable === 'temperature' ? [-2, 2] : plumeScale(variable, displayView, fields);
  const anomalyPalette = [[38, 104, 221], [110, 206, 232], [226, 237, 239], [255, 165, 93], [218, 55, 45]];
  const sourcePalette = HEATMAP_LOOKUPS[variable] ?? HEATMAP_LOOKUPS.temperature;
  const canvas = document.createElement('canvas');
  canvas.width = fields.width;
  canvas.height = fields.height;
  const context = canvas.getContext('2d');
  if (!context) return canvas;
  const image = context.createImageData(fields.width, fields.height);
  values.forEach((value, index) => {
    if (value === null || !Number.isFinite(value)) return;
    const quantity = value;
    const normalized = Math.max(0, Math.min(1, (quantity - minimum) / (maximum - minimum)));
    const row = Math.floor(index / fields.width);
    const column = index % fields.width;
    const target = ((fields.height - 1 - row) * fields.width + column) * 4;
    if (displayView === 'anomaly') {
      const scaled = normalized * (anomalyPalette.length - 1);
      const lower = Math.min(anomalyPalette.length - 2, Math.floor(scaled));
      const fraction = scaled - lower;
      for (let channel = 0; channel < 3; channel += 1) image.data[target + channel] = Math.round(anomalyPalette[lower][channel] * (1 - fraction) + anomalyPalette[lower + 1][channel] * fraction);
    } else {
      const colourIndex = Math.round(normalized * 255) * 3;
      for (let channel = 0; channel < 3; channel += 1) image.data[target + channel] = sourcePalette[colourIndex + channel];
    }
    const change = depthBytes ? value : variable === 'temperature' ? frame.temperature_anomaly_c[index] : frame.salinity_anomaly_pss[index];
    const signal = variable === 'speed' ? 0 : Math.abs(change ?? 0);
    const signalOpacity = displayView === 'baseline' ? 0 : displayView === 'anomaly'
      ? Math.min(1, signal / (variable === 'temperature' ? 0.1 : 0.2))
      : variable === 'speed' ? 0 : Math.min(1, signal / (variable === 'temperature' ? 0.5 : 1));
    image.data[target + 3] = Math.round(255 * Math.max(0, Math.min(1, opacity)) * signalOpacity);
  });
  context.putImageData(image, 0, 0);
  return canvas;
}

export function createBackgroundRaster(fields: PlumeFields, hour: number, variable: PlumeQuantity, opacity: number): HTMLCanvasElement | null {
  const background = fields.background;
  if (!background?.frames.length) return null;
  const elapsed = hour * 3_600;
  const foundUpper = background.frames.findIndex((frame) => frame.elapsed_seconds >= elapsed);
  const upperIndex = foundUpper < 0 ? background.frames.length - 1 : foundUpper;
  const lowerIndex = Math.max(0, upperIndex - 1);
  const lowerFrame = background.frames[lowerIndex];
  const upperFrame = background.frames[upperIndex];
  const interval = upperFrame.elapsed_seconds - lowerFrame.elapsed_seconds;
  const weight = interval > 0 ? Math.max(0, Math.min(1, (elapsed - lowerFrame.elapsed_seconds) / interval)) : 0;
  const decode = (frame: typeof lowerFrame) => {
    const encoded = variable === 'temperature' ? frame.temperature_base64 : variable === 'salinity' ? frame.salinity_base64 : frame.speed_base64;
    return Uint8Array.from(atob(encoded), (character) => character.charCodeAt(0));
  };
  const lowerValues = decode(lowerFrame);
  const upperValues = lowerIndex === upperIndex ? lowerValues : decode(upperFrame);
  const palette = HEATMAP_LOOKUPS[variable] ?? HEATMAP_LOOKUPS.temperature;
  const canvas = document.createElement('canvas');
  canvas.width = background.width;
  canvas.height = background.height;
  const context = canvas.getContext('2d');
  if (!context) return canvas;
  const image = context.createImageData(background.width, background.height);
  lowerValues.forEach((lowerValue, index) => {
    const upperValue = upperValues[index];
    if (lowerValue === 0 || upperValue === 0) return;
    const value = lowerValue * (1 - weight) + upperValue * weight;
    const colourIndex = Math.round((value - 1) / 254 * 255) * 3;
    const row = Math.floor(index / background.width);
    const column = index % background.width;
    const target = ((background.height - 1 - row) * background.width + column) * 4;
    for (let channel = 0; channel < 3; channel += 1) image.data[target + channel] = palette[colourIndex + channel];
    image.data[target + 3] = Math.round(255 * Math.max(0, Math.min(1, opacity)));
  });
  context.putImageData(image, 0, 0);
  return canvas;
}
