const HEATMAP_STOPS: Record<string, Array<{ at: number; rgb: [number, number, number] }>> = {
  temperature: [{ at: 0, rgb: [6, 23, 97] }, { at: 0.36, rgb: [5, 199, 220] }, { at: 0.68, rgb: [177, 238, 112] }, { at: 1, rgb: [255, 173, 56] }],
  salinity: [{ at: 0, rgb: [16, 47, 126] }, { at: 0.36, rgb: [32, 152, 197] }, { at: 0.68, rgb: [139, 220, 207] }, { at: 1, rgb: [244, 192, 105] }],
  speed: [{ at: 0, rgb: [8, 29, 90] }, { at: 0.36, rgb: [0, 109, 163] }, { at: 0.68, rgb: [19, 214, 212] }, { at: 1, rgb: [231, 236, 101] }],
};

export const HEATMAP_LOOKUPS = Object.fromEntries(Object.entries(HEATMAP_STOPS).map(([key, stops]) => {
  const lookup = new Uint8Array(256 * 3);
  for (let index = 0; index < 256; index += 1) {
    const position = index / 255;
    const upper = stops.findIndex((stop) => stop.at >= position);
    const right = stops[Math.max(1, upper)];
    const left = stops[Math.max(0, stops.indexOf(right) - 1)];
    const fraction = Math.max(0, Math.min(1, (position - left.at) / (right.at - left.at)));
    for (let channel = 0; channel < 3; channel += 1) lookup[index * 3 + channel] = Math.round(left.rgb[channel] + (right.rgb[channel] - left.rgb[channel]) * fraction);
  }
  return [key, lookup];
})) as Record<string, Uint8Array>;

export function heatmapGradient(variable: string): string {
  const stops = HEATMAP_STOPS[variable] ?? HEATMAP_STOPS.temperature;
  return `linear-gradient(90deg, ${stops.map((stop) => `rgb(${stop.rgb.join(',')}) ${stop.at * 100}%`).join(', ')})`;
}
