export interface FlowGrid {
  longitudes: number[];
  latitudes: number[];
  eastward: Float32Array;
  northward: Float32Array;
  wetCells: Uint8Array;
  dataset_id: string;
  time: string;
  depth_m: number;
  source_stride: number[];
  periodic_longitude?: boolean;
  correction_status: string;
}

function interval(axis: number[], value: number) {
  if (value < axis[0] || value > axis[axis.length - 1]) return -1;
  const estimated = Math.max(0, Math.min(axis.length - 2, Math.floor((value - axis[0]) / (axis[1] - axis[0]))));
  if (axis[estimated] <= value && value <= axis[estimated + 1]) return estimated;
  let lower = 0;
  let upper = axis.length - 1;
  while (upper - lower > 1) {
    const middle = (lower + upper) >> 1;
    if (axis[middle] <= value) lower = middle; else upper = middle;
  }
  return lower;
}

export function sampleFlow(grid: FlowGrid, longitude: number, latitude: number): [number, number] | null {
  const sampledLongitude = grid.periodic_longitude ? ((longitude - grid.longitudes[0]) % 360 + 360) % 360 + grid.longitudes[0] : longitude;
  const column = interval(grid.longitudes, sampledLongitude);
  const row = interval(grid.latitudes, latitude);
  const width = grid.longitudes.length;
  if (column < 0 || row < 0 || !grid.wetCells[row * (width - 1) + column]) return null;
  const horizontal = (sampledLongitude - grid.longitudes[column]) / (grid.longitudes[column + 1] - grid.longitudes[column]);
  const vertical = (latitude - grid.latitudes[row]) / (grid.latitudes[row + 1] - grid.latitudes[row]);
  const base = row * width + column;
  const lowerLeft = (1 - vertical) * (1 - horizontal);
  const lowerRight = (1 - vertical) * horizontal;
  const upperLeft = vertical * (1 - horizontal);
  const upperRight = vertical * horizontal;
  const east = lowerLeft * grid.eastward[base] + lowerRight * grid.eastward[base + 1] + upperLeft * grid.eastward[base + width] + upperRight * grid.eastward[base + width + 1];
  const north = lowerLeft * grid.northward[base] + lowerRight * grid.northward[base + 1] + upperLeft * grid.northward[base + width] + upperRight * grid.northward[base + width + 1];
  return Number.isFinite(east) && Number.isFinite(north) ? [east, north] : null;
}

export function advanceFlow(grid: FlowGrid, longitude: number, latitude: number, seconds: number): [number, number] | null {
  const initial = sampleFlow(grid, longitude, latitude);
  if (!initial || Math.abs(latitude) > 85 || seconds < 0) return null;
  const metresPerDegree = 6371000 * Math.PI / 180;
  const cellMetres = metresPerDegree * Math.min(grid.latitudes[1] - grid.latitudes[0], (grid.longitudes[1] - grid.longitudes[0]) * Math.cos(latitude * Math.PI / 180));
  const substeps = Math.max(1, Math.ceil(Math.hypot(...initial) * seconds / (cellMetres * 0.25)));
  if (substeps > 32) return null;
  const step = seconds / substeps;
  let nextLongitude = longitude;
  let nextLatitude = latitude;
  let velocity = initial;
  for (let index = 0; index < substeps; index += 1) {
    const middleLatitude = nextLatitude + velocity[1] * step / (2 * metresPerDegree);
    const middleLongitude = nextLongitude + velocity[0] * step / (2 * metresPerDegree * Math.cos(nextLatitude * Math.PI / 180));
    const middle = sampleFlow(grid, middleLongitude, middleLatitude);
    if (!middle) return null;
    nextLongitude += middle[0] * step / (metresPerDegree * Math.cos(middleLatitude * Math.PI / 180));
    nextLatitude += middle[1] * step / metresPerDegree;
    const nextVelocity = sampleFlow(grid, nextLongitude, nextLatitude);
    if (!nextVelocity) return null;
    velocity = nextVelocity;
  }
  return [nextLongitude, nextLatitude];
}
