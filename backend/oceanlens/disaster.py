from __future__ import annotations

import base64
import time
from datetime import timedelta

import numpy as np
from scipy.ndimage import map_coordinates

from .bathymetry import get_bathymetry_grid
from .fixture import OceanDataset
from .models import DisasterSimulationRequest, SimulationRequest, SimulationResult
from .science import EARTH_RADIUS_M
from .simulation import _bathymetry_elevation_many, _horizontal_sample_many, _is_wet_many, _time_bracket, run_simulation
from .transport import advance_freshwater, advance_freshwater_column


def _encode_grid(values: np.ndarray, wet: np.ndarray) -> list[float | None]:
    return np.where(wet & np.isfinite(values), np.round(values, 5), None).ravel().tolist()


def _encode_anomaly_grid(values: np.ndarray, wet: np.ndarray, limit: float) -> str:
    encoded = np.zeros(values.shape, dtype=np.uint8)
    valid = wet & np.isfinite(values)
    encoded[valid] = np.rint((np.clip(values[valid], -limit, limit) + limit) * (254 / (2 * limit)) + 1).astype(np.uint8)
    return base64.b64encode(encoded.tobytes()).decode("ascii")


def _sample_column_salinity(
    ambient_salinity: np.ndarray,
    freshwater: np.ndarray,
    column_volumes: np.ndarray,
    column_wet: np.ndarray,
    depth_centres: np.ndarray,
    river_salinity_pss: float,
    row: float,
    column: float,
    depth_m: float,
) -> float | None:
    if depth_m < depth_centres[0] or depth_m > depth_centres[-1]:
        return None
    upper = int(np.clip(np.searchsorted(depth_centres, depth_m, side="right"), 1, len(depth_centres) - 1))
    lower = upper - 1
    weight = float((depth_m - depth_centres[lower]) / (depth_centres[upper] - depth_centres[lower]))
    indices = [lower] if weight <= 1e-12 else [upper] if weight >= 1 - 1e-12 else [lower, upper]
    sampled = []
    for position in indices:
        fraction = np.divide(
            freshwater[position], column_volumes[position] + freshwater[position],
            out=np.zeros_like(freshwater[position]),
            where=(column_volumes[position] + freshwater[position]) > 0,
        )
        salinity = ambient_salinity[position] * (1 - fraction) + river_salinity_pss * fraction
        supported = np.where(column_wet[position], salinity, np.nan)
        sampled.append(float(map_coordinates(supported, [[row], [column]], order=1, mode="constant", cval=np.nan, prefilter=False)[0]))
    if not all(np.isfinite(value) for value in sampled):
        return None
    return float(sampled[0] if len(sampled) == 1 else sampled[0] * (1 - weight) + sampled[1] * weight)


def _released_volume(request: DisasterSimulationRequest, elapsed_seconds: float) -> float:
    if request.discharge_schedule is None:
        return request.discharge_m3_s * max(0.0, min(elapsed_seconds, request.flood_duration_hours * 3_600))
    elapsed_hours = max(0.0, elapsed_seconds / 3_600)
    volume = 0.0
    for earlier, later in zip(request.discharge_schedule, request.discharge_schedule[1:]):
        interval_end = min(elapsed_hours, later.elapsed_hours)
        if interval_end > earlier.elapsed_hours:
            fraction = (interval_end - earlier.elapsed_hours) / (later.elapsed_hours - earlier.elapsed_hours)
            ending_discharge = earlier.discharge_m3_s + fraction * (later.discharge_m3_s - earlier.discharge_m3_s)
            volume += (earlier.discharge_m3_s + ending_discharge) * 0.5 * (interval_end - earlier.elapsed_hours) * 3_600
    return volume


def _hydrograph_particle_times(request: DisasterSimulationRequest, integration_step_seconds: int) -> np.ndarray:
    if request.discharge_schedule is None:
        raise ValueError("hydrograph particle timing requires a discharge schedule")
    elapsed_seconds = np.asarray([knot.elapsed_hours * 3_600 for knot in request.discharge_schedule], dtype=np.float64)
    discharge = np.asarray([knot.discharge_m3_s for knot in request.discharge_schedule], dtype=np.float64)
    intervals = np.diff(elapsed_seconds)
    interval_volumes = (discharge[:-1] + discharge[1:]) * intervals / 2
    cumulative = np.r_[0.0, np.cumsum(interval_volumes)]
    if cumulative[-1] <= 0:
        raise ValueError("discharge schedule releases no water")
    targets = (np.arange(request.particle_count) + 0.5) / request.particle_count * cumulative[-1]
    interval_indices = np.searchsorted(cumulative[1:], targets, side="right")
    within_interval = targets - cumulative[interval_indices]
    initial_discharge = discharge[interval_indices]
    slopes = (discharge[interval_indices + 1] - initial_discharge) / intervals[interval_indices]
    discriminant = np.maximum(0.0, initial_discharge**2 + 2 * slopes * within_interval)
    denominator = initial_discharge + np.sqrt(discriminant)
    offsets = np.divide(2 * within_interval, denominator, out=np.zeros_like(within_interval), where=denominator > 0)
    release_seconds = elapsed_seconds[interval_indices] + offsets
    return np.minimum(
        int(round(elapsed_seconds[-1])),
        np.ceil(release_seconds / integration_step_seconds) * integration_step_seconds,
    ).astype(np.int64)


def _sample_levels(
    dataset: OceanDataset, source_field: np.ndarray, depth_indices: np.ndarray,
    lower_time: int, upper_time: int, weight: float,
    latitudes: np.ndarray, longitudes: np.ndarray, height: int, width: int,
) -> np.ndarray:
    levels = []
    for depth_index in depth_indices:
        sampled = _horizontal_sample_many(source_field[lower_time, depth_index], dataset, latitudes, longitudes)
        if weight > 0:
            following = _horizontal_sample_many(source_field[upper_time, depth_index], dataset, latitudes, longitudes)
            sampled = sampled * (1 - weight) + following * weight
        levels.append(sampled.reshape(height, width))
    return np.stack(levels)


def _background_fields(dataset: OceanDataset, request: DisasterSimulationRequest, duration_seconds: int) -> dict[str, object]:
    if len(dataset.times) == 1:
        source_indices = [0]
    else:
        end_time = dataset.times[request.release_time_index] + timedelta(seconds=duration_seconds)
        source_indices = [index for index in range(request.release_time_index, len(dataset.times)) if dataset.times[index] <= end_time]
        next_index = min(len(dataset.times) - 1, (source_indices[-1] if source_indices else request.release_time_index) + 1)
        source_indices = sorted(set((source_indices or [request.release_time_index]) + [next_index]))
    sources = {
        "temperature": dataset.temperature[:, 0],
        "salinity": dataset.salinity[:, 0],
        "speed": np.hypot(dataset.eastward_velocity[:, 0], dataset.northward_velocity[:, 0]),
    }
    scales: dict[str, dict[str, float]] = {}
    encoded: dict[str, list[str]] = {}
    for variable, values in sources.items():
        selected = values[source_indices]
        finite = selected[np.isfinite(selected)]
        lower, upper = np.percentile(finite, [1, 99])
        scale = float((upper - lower) / 254) or 1.0
        frames = []
        for frame in selected:
            quantized = np.zeros(frame.shape, dtype=np.uint8)
            valid = np.isfinite(frame)
            quantized[valid] = np.clip(np.rint((frame[valid] - lower) / scale) + 1, 1, 255).astype(np.uint8)
            frames.append(base64.b64encode(quantized.tobytes()).decode("ascii"))
        scales[variable] = {"lower": float(lower), "scale": scale, "upper": float(lower + scale * 254)}
        encoded[variable] = frames
    origin = dataset.times[request.release_time_index]
    return {
        "width": len(dataset.longitudes), "height": len(dataset.latitudes),
        "bounds": {"west": float(dataset.longitudes[0]), "east": float(dataset.longitudes[-1]), "south": float(dataset.latitudes[0]), "north": float(dataset.latitudes[-1])},
        "row_order": "south-to-north", "depth_m": float(dataset.depths_m[0]), "scales": scales,
        "frames": [{"elapsed_seconds": max(0, int((dataset.times[index] - origin).total_seconds())), "temperature_base64": encoded["temperature"][position], "salinity_base64": encoded["salinity"][position], "speed_base64": encoded["speed"][position]} for position, index in enumerate(source_indices)],
        "method": "Native source surface fields; the client linearly interpolates display frames. Plume overlay is calculated separately.",
    }


def build_plume_fields(
    dataset: OceanDataset,
    request: DisasterSimulationRequest,
    simulation: SimulationResult,
    *,
    validation_points: dict[str, tuple[float, float, float]] | None = None,
    analysis_bounds: dict[str, float] | None = None,
) -> dict[str, object]:
    duration = int(simulation.manifest["effective_duration_seconds"])
    pulse_seconds = min(duration, (request.discharge_schedule[-1].elapsed_hours if request.discharge_schedule else request.flood_duration_hours) * 3_600)
    represented_volume = _released_volume(request, duration)
    parcel_volume = represented_volume / simulation.total_particles
    trajectories = simulation.trajectories
    column_mode = (
        dataset.summary.origin_kind.value != "synthetic" and len(dataset.depths_m) >= 3
        and float(dataset.depths_m[1] - dataset.depths_m[0]) <= 5
    )
    depth_indices = np.flatnonzero(dataset.depths_m <= max(50, 4 * request.mixing_depth_m)) if column_mode else np.array([0])
    column_mode = column_mode and len(depth_indices) >= 3
    depth_indices = depth_indices if column_mode else np.array([0])
    depth_centres = dataset.depths_m[depth_indices].astype(np.float64)
    depth_map_indices = sorted({int(np.argmin(abs(depth_centres - target))) for target in (5, 15, 40)} - {0}) if column_mode else []
    scout_positions = sorted(set((0, len(depth_centres) // 2, len(depth_centres) - 1))) if column_mode else [0]
    domain_points = []
    scout_depths_used = []
    scout_failures = []
    for position in scout_positions:
        scout_depth = float(depth_centres[position])
        try:
            domain_tracks = run_simulation(
                dataset,
                SimulationRequest(
                    dataset_id=request.dataset_id,
                    release_latitude=request.release_latitude,
                    release_longitude=request.release_longitude,
                    release_time_index=request.release_time_index,
                    depth_m=scout_depth,
                    release_radius_m=request.release_radius_m,
                    particle_count=64,
                    duration_seconds=duration,
                    integration_dt_seconds=900,
                    checkpoint_interval_seconds=3_600,
                    diffusivity_m2_s=0,
                    random_seed=0,
                    observation_corrected=False,
                    displayed_particle_limit=64,
                ),
                release_duration_seconds=round(pulse_seconds),
            )
        except ValueError as error:
            if position == 0:
                raise
            scout_failures.append({"depth_m": scout_depth, "reason": str(error)})
            continue
        scout_depths_used.append(scout_depth)
        domain_points.extend(point for trajectory in domain_tracks.trajectories for point in trajectory.points)
    all_latitudes = np.asarray([point.latitude for point in domain_points])
    all_longitudes = np.asarray([point.longitude for point in domain_points])
    longitude_origin = float(simulation.manifest["resolved_release"]["longitude"])
    unwrapped_longitudes = longitude_origin + (all_longitudes - longitude_origin + 180) % 360 - 180
    if validation_points:
        point_latitudes = np.asarray([point[0] for point in validation_points.values()])
        point_longitudes = np.asarray([point[1] for point in validation_points.values()])
        all_latitudes = np.r_[all_latitudes, point_latitudes]
        unwrapped_longitudes = np.r_[unwrapped_longitudes, longitude_origin + (point_longitudes - longitude_origin + 180) % 360 - 180]
    diffusion_margin_m = 4 * np.sqrt(2 * request.horizontal_diffusivity_m2_s * duration)
    latitude_margin = max(0.35, (request.release_radius_m + diffusion_margin_m) / 111_320)
    longitude_margin = max(0.35, latitude_margin / max(0.1, float(np.cos(np.deg2rad(request.release_latitude)))))
    south = max(-89.9, float(all_latitudes.min()) - latitude_margin)
    north = min(89.9, float(all_latitudes.max()) + latitude_margin)
    west = float(unwrapped_longitudes.min()) - longitude_margin
    east = float(unwrapped_longitudes.max()) + longitude_margin
    if analysis_bounds is not None:
        south, north, west, east = (float(analysis_bounds[key]) for key in ("south", "north", "west", "east"))
        if not np.isfinite([south, north, west, east]).all() or not (-90 < south < north < 90) or not (0 < east - west <= 360):
            raise ValueError("fixed analysis bounds must be finite and ordered")
    width = height = 96
    longitude_edges = np.linspace(west, east, width + 1)
    latitude_edges = np.linspace(south, north, height + 1)
    longitudes = (longitude_edges[:-1] + longitude_edges[1:]) / 2
    latitudes = (latitude_edges[:-1] + latitude_edges[1:]) / 2
    longitude_grid, latitude_grid = np.meshgrid(longitudes, latitudes)
    point_samples: dict[str, list[dict[str, float | int | None]]] = {name: [] for name in validation_points or {}}
    latitude_flat = latitude_grid.ravel()
    longitude_flat = longitude_grid.ravel()
    bathymetry = get_bathymetry_grid()
    source_wet = _is_wet_many(dataset, 0, float(dataset.depths_m[0]), latitude_flat, longitude_flat, bathymetry).reshape(height, width)
    release_time = dataset.times[request.release_time_index]
    source_end = max(
        index for index in range(request.release_time_index, len(dataset.times))
        if dataset.times[index] <= release_time + timedelta(seconds=duration)
    )
    source_end = min(source_end + 1, len(dataset.times) - 1)
    native_support = dataset.wet_mask[0].copy()
    for source_field in (dataset.temperature, dataset.salinity, dataset.eastward_velocity, dataset.northward_velocity):
        native_support &= np.isfinite(source_field[request.release_time_index:source_end + 1, 0]).all(axis=0)
    interpolation_support = _horizontal_sample_many(
        np.where(native_support, 1.0, np.nan), dataset, latitude_flat, longitude_flat,
    )
    source_wet &= np.isfinite(interpolation_support).reshape(height, width)
    if not source_wet.any():
        raise ValueError("No wet plume cells have complete temperature, salinity and current support for this scenario")
    cell_areas = EARTH_RADIUS_M**2 * np.deg2rad(longitude_edges[1] - longitude_edges[0]) * np.diff(np.sin(np.deg2rad(latitude_edges)))
    mixing_depth = np.full((height, width), request.mixing_depth_m)
    local_water_depth = np.full((height, width), np.inf)
    if bathymetry is not None:
        elevations, covered = _bathymetry_elevation_many(bathymetry, latitude_flat, longitude_flat)
        local_water_depth = np.where(covered, np.maximum(0, -elevations), np.inf).reshape(height, width)
        mixing_depth = np.minimum(mixing_depth, local_water_depth)
    ambient_volumes = cell_areas[:, None] * mixing_depth
    resolved_release = simulation.manifest["resolved_release"]
    release_latitude = float(resolved_release["latitude"])
    release_longitude = float(resolved_release["longitude"])
    release_longitude = longitude_origin + (release_longitude - longitude_origin + 180) % 360 - 180
    east_distance = EARTH_RADIUS_M * np.deg2rad(longitude_grid - release_longitude) * np.cos(np.deg2rad(release_latitude))
    north_distance = EARTH_RADIUS_M * np.deg2rad(latitude_grid - release_latitude)
    distance_squared = east_distance**2 + north_distance**2
    source_weights = np.where(source_wet, np.exp(-distance_squared / (2 * request.release_radius_m**2)), 0.0)
    if not source_weights.sum() and source_wet.any():
        nearest_wet = np.argmin(np.where(source_wet, distance_squared, np.inf))
        source_weights.flat[nearest_wet] = 1.0
    if source_weights.sum():
        source_weights /= source_weights.sum()
    if column_mode:
        depth_edges = np.r_[0.0, (depth_centres[:-1] + depth_centres[1:]) / 2, depth_centres[-1] + (depth_centres[-1] - depth_centres[-2]) / 2]
        layer_thickness = np.maximum(0, np.minimum(depth_edges[1:, None, None], local_water_depth[None]) - depth_edges[:-1, None, None])
        layer_thickness = np.minimum(layer_thickness, np.diff(depth_edges)[:, None, None])
        column_wet = np.zeros(layer_thickness.shape, dtype=bool)
        for position, depth_index in enumerate(depth_indices):
            valid = dataset.wet_mask[depth_index].copy()
            for source_field in (dataset.temperature, dataset.salinity, dataset.eastward_velocity, dataset.northward_velocity):
                valid &= np.isfinite(source_field[request.release_time_index:source_end + 1, depth_index]).all(axis=0)
            support = _horizontal_sample_many(np.where(valid, 1.0, np.nan), dataset, latitude_flat, longitude_flat)
            column_wet[position] = np.isfinite(support).reshape(height, width) & (layer_thickness[position] > 0)
        column_wet[0] &= source_wet
        release_thickness = np.maximum(0, np.minimum(depth_edges[1:], request.mixing_depth_m) - depth_edges[:-1])
        column_source_weights = np.where(column_wet, source_weights[None] * release_thickness[:, None, None], 0.0)
        if not column_source_weights.sum():
            raise ValueError("No wet water-column cells support this river release")
        column_source_weights /= column_source_weights.sum()
        water_column = np.zeros_like(layer_thickness)
        column_volumes = cell_areas[None, :, None] * layer_thickness
    water = np.zeros((height, width), dtype=np.float64)
    exited_volume = 0.0
    unresolved_volume = 0.0
    previous_elapsed = 0
    frames = []
    checkpoints = []
    elapsed_values = list(range(0, duration + 1, 3_600))
    if elapsed_values[-1] != duration:
        elapsed_values.append(duration)

    for elapsed in elapsed_values:
        lower_time, upper_time, weight = _time_bracket(dataset, request.release_time_index, elapsed)
        ambient_levels = [
            _sample_levels(dataset, source_field, depth_indices, lower_time, upper_time, weight, latitude_flat, longitude_flat, height, width)
            for source_field in (dataset.temperature, dataset.salinity, dataset.eastward_velocity, dataset.northward_velocity)
        ]
        ambient_temperature, ambient_salinity, eastward, northward = (levels[0] for levels in ambient_levels)
        current_speed = np.hypot(eastward, northward)
        wet = source_wet & np.isfinite(ambient_temperature) & np.isfinite(ambient_salinity)
        released_this_step = _released_volume(request, elapsed) - _released_volume(request, previous_elapsed)
        if released_this_step:
            if column_mode:
                water_column += column_source_weights * (released_this_step * 0.5)
            elif source_weights.sum():
                water += source_weights * (released_this_step * 0.5)
            else:
                unresolved_volume += released_this_step * 0.5
        if elapsed > previous_elapsed:
            midpoint_elapsed = (previous_elapsed + elapsed) / 2
            midpoint_lower, midpoint_upper, midpoint_weight = _time_bracket(dataset, request.release_time_index, midpoint_elapsed)
            transport_currents = [
                _sample_levels(dataset, source_field, depth_indices, midpoint_lower, midpoint_upper, midpoint_weight, latitude_flat, longitude_flat, height, width)
                for source_field in (dataset.eastward_velocity, dataset.northward_velocity)
            ]
            if column_mode:
                water_column, newly_exited = advance_freshwater_column(
                    water_column, column_wet, transport_currents[0], transport_currents[1], cell_areas[:, None],
                    layer_thickness, depth_centres, latitude_edges[1] - latitude_edges[0],
                    longitude_edges[1] - longitude_edges[0], latitudes,
                    request.horizontal_diffusivity_m2_s, request.vertical_diffusivity_m2_s, elapsed - previous_elapsed,
                )
            else:
                water, newly_exited = advance_freshwater(
                    water, source_wet, transport_currents[0][0], transport_currents[1][0], cell_areas[:, None], mixing_depth,
                    latitude_edges[1] - latitude_edges[0], longitude_edges[1] - longitude_edges[0],
                    latitudes, request.horizontal_diffusivity_m2_s, elapsed - previous_elapsed,
                )
            exited_volume += newly_exited
        if released_this_step:
            if column_mode:
                water_column += column_source_weights * (released_this_step * 0.5)
            elif source_weights.sum():
                water += source_weights * (released_this_step * 0.5)
            else:
                unresolved_volume += released_this_step * 0.5
        previous_elapsed = elapsed
        emitted_volume = _released_volume(request, elapsed)
        active_count = retained_count = exited_count = 0

        for trajectory in trajectories:
            if elapsed < trajectory.release_elapsed_seconds:
                continue
            terminal = trajectory.terminal_elapsed_seconds
            if terminal is not None and terminal <= elapsed:
                if trajectory.status == "beached":
                    retained_count += 1
                else:
                    exited_count += 1
                continue
            active_count += 1

        if column_mode:
            water = water_column[0]
            surface_volume = column_volumes[0]
            wet = wet & column_wet[0]
            for name, (point_latitude, point_longitude, point_depth) in (validation_points or {}).items():
                point_row = (point_latitude - south) / (north - south) * height - 0.5
                point_longitude = longitude_origin + (point_longitude - longitude_origin + 180) % 360 - 180
                point_column = (point_longitude - west) / (east - west) * width - 0.5
                point_samples[name].append({
                    "elapsed_seconds": elapsed,
                    "salinity_pss": _sample_column_salinity(
                        ambient_levels[1], water_column, column_volumes, column_wet,
                        depth_centres, request.river_salinity_pss, point_row, point_column, point_depth,
                    ),
                })
        else:
            surface_volume = ambient_volumes
        fraction = np.divide(water, surface_volume + water, out=np.zeros_like(water), where=(surface_volume + water) > 0)
        temperature = ambient_temperature * (1 - fraction) + request.river_temperature_c * fraction
        salinity = ambient_salinity * (1 - fraction) + request.river_salinity_pss * fraction
        temperature_anomaly = temperature - ambient_temperature
        salinity_anomaly = salinity - ambient_salinity
        temperature_signal = float(temperature_anomaly[wet][np.argmax(np.abs(temperature_anomaly[wet]))]) if wet.any() else 0.0
        salinity_signal = float(salinity_anomaly[wet][np.argmax(np.abs(salinity_anomaly[wet]))]) if wet.any() else 0.0
        resolved_volume = float(water_column.sum()) if column_mode else float(water.sum())
        depth_profile = []
        depth_maps = []
        if column_mode:
            for position, depth_m in enumerate(depth_centres):
                layer_water = water_column[position]
                layer_fraction = np.divide(
                    layer_water, column_volumes[position] + layer_water,
                    out=np.zeros_like(layer_water), where=(column_volumes[position] + layer_water) > 0,
                )
                layer_wet = column_wet[position] & np.isfinite(ambient_levels[0][position]) & np.isfinite(ambient_levels[1][position])
                temperature_change = (request.river_temperature_c - ambient_levels[0][position]) * layer_fraction
                salinity_change = (request.river_salinity_pss - ambient_levels[1][position]) * layer_fraction
                depth_profile.append({
                    "depth_m": float(depth_m),
                    "freshwater_volume_m3": float(layer_water.sum()),
                    "peak_freshwater_fraction": float(np.max(layer_fraction[layer_wet])) if layer_wet.any() else 0.0,
                    "peak_absolute_temperature_change_c": float(np.max(np.abs(temperature_change[layer_wet]))) if layer_wet.any() else 0.0,
                    "peak_absolute_salinity_change_pss": float(np.max(np.abs(salinity_change[layer_wet]))) if layer_wet.any() else 0.0,
                })
                if position in depth_map_indices:
                    depth_maps.append({
                        "temperature_anomaly_base64": _encode_anomaly_grid(temperature_change, layer_wet, 2),
                        "salinity_anomaly_base64": _encode_anomaly_grid(salinity_change, layer_wet, 10),
                    })
        budget = {
            "released_volume_m3": emitted_volume,
            "scheduled_volume_m3": emitted_volume,
            "water_in_grid_m3": resolved_volume,
            "coast_retained_volume_m3": 0.0,
            "exited_volume_m3": exited_volume,
            "unresolved_volume_m3": unresolved_volume,
            "balance_error_m3": emitted_volume - resolved_volume - exited_volume - unresolved_volume,
        }
        frames.append({
            "elapsed_seconds": elapsed,
            "temperature_c": _encode_grid(temperature, wet),
            "salinity_pss": _encode_grid(salinity, wet),
            "temperature_anomaly_c": _encode_grid(temperature_anomaly, wet),
            "salinity_anomaly_pss": _encode_grid(salinity_anomaly, wet),
            "freshwater_fraction": _encode_grid(fraction, wet),
            "current_speed_m_s": _encode_grid(current_speed, source_wet),
            "current_speed_change_m_s": None,
            "depth_profile": depth_profile,
            "depth_maps": depth_maps,
            "current_vectors": [
                {"latitude": float(latitude_grid[row, column]), "longitude": float((longitude_grid[row, column] + 180) % 360 - 180), "u": float(eastward[row, column]), "v": float(northward[row, column]), "speed": float(current_speed[row, column]), "depth_m": float(dataset.depths_m[0])}
                for row in range(3, height, 8) for column in range(3, width, 8)
                if source_wet[row, column] and np.isfinite(current_speed[row, column])
            ],
            "budget": budget,
            "counts": {"active": active_count, "coast_retained": retained_count, "exited": exited_count},
        })
        checkpoints.append({
            "elapsed_seconds": elapsed,
            **budget,
            "freshwater_signal_fraction": float(fraction.max()),
            "temperature_anomaly_c": temperature_signal,
            "salinity_anomaly_pss": salinity_signal,
        })

    return {
        "width": width,
        "height": height,
        "bounds": {"west": west, "east": east, "south": south, "north": north},
        "domain_method": "Fixed analysis rectangle supplied for paired scientific comparison" if analysis_bounds is not None else ("Fixed-seed, zero-diffusion source-current scouts at surface, middle and deepest represented layers with four standard deviations of diffusion padding; independent of displayed particle count and seed" if column_mode else "Fixed-seed, zero-diffusion source-current scouts with four standard deviations of diffusion padding; independent of displayed particle count and seed") + ("; expanded to contain withheld validation locations" if validation_points else ""),
        "domain_scout_depths_m": scout_depths_used,
        "domain_scout_failures": scout_failures,
        "row_order": "south-to-north",
        "mixing_depth_m": request.mixing_depth_m,
        "mixing_depth_constraint": "River release vertical envelope, capped by local GEBCO water depth where covered" if column_mode else "Capped by local GEBCO water depth where covered",
        "water_column_depths_m": [float(depth) for depth in depth_centres] if column_mode else [],
        "depth_map_depths_m": [float(depth_centres[index]) for index in depth_map_indices],
        "depth_map_encoding": "Unsigned byte: 0 invalid, 1–255 linearly map to ±2 °C or ±10 PSS anomaly; saturated values use end colours. Display only; precise extrema remain in depth_profile.",
        "vertical_diffusivity_m2_s": request.vertical_diffusivity_m2_s if column_mode else None,
        "transport_support": "Only wet cells with temperature, salinity and both current components at every source frame used by the run; four-corner interpolation support required",
        "current_response": "Prescribed source currents. Flood-induced speed changes are not calculated.",
        "parcel_volume_m3": parcel_volume,
        "represented_flood_volume_m3": represented_volume,
        "frames": frames,
        "validation_samples": point_samples,
        "background": _background_fields(dataset, request, duration),
        "checkpoints": checkpoints,
        "method": "Depth-resolved wet-face finite-volume lateral advection and diffusion with conservative vertical tracer exchange under prescribed 3D source currents; equal-density layer mixing" if column_mode else "Wet-face finite-volume advection-diffusion of a river-water tracer under midpoint-interpolated prescribed source currents; volume-weighted surface mixing",
    }


def run_flood_plume_screening(
    dataset: OceanDataset,
    request: DisasterSimulationRequest,
    *,
    validation_points: dict[str, tuple[float, float, float]] | None = None,
    analysis_bounds: dict[str, float] | None = None,
) -> SimulationResult:
    started = time.perf_counter()
    integration_step_seconds = 900
    particle_times = _hydrograph_particle_times(request, integration_step_seconds) if request.discharge_schedule else None
    simulation = run_simulation(
        dataset,
        SimulationRequest(
            dataset_id=request.dataset_id,
            release_latitude=request.release_latitude,
            release_longitude=request.release_longitude,
            release_time_index=request.release_time_index,
            depth_m=float(dataset.depths_m[0]),
            release_radius_m=request.release_radius_m,
            particle_count=request.particle_count,
            duration_seconds=round(request.scenario_duration_hours * 3_600),
            integration_dt_seconds=integration_step_seconds,
            checkpoint_interval_seconds=3_600,
            diffusivity_m2_s=request.horizontal_diffusivity_m2_s,
            random_seed=request.random_seed,
            observation_corrected=False,
            displayed_particle_limit=request.particle_count,
        ),
        release_duration_seconds=round((request.discharge_schedule[-1].elapsed_hours if request.discharge_schedule else request.flood_duration_hours) * 3_600),
        release_times_seconds=particle_times,
    )
    fields = build_plume_fields(dataset, request, simulation, validation_points=validation_points, analysis_bounds=analysis_bounds)
    checkpoints = fields.pop("checkpoints")
    column_mode = bool(fields["water_column_depths_m"])
    simulation.run_id = simulation.run_id.replace("sim-", "flood-")
    simulation.manifest.update({
        "scenario_type": "river-flood-plume-screening",
        "disaster_model_version": "finite-volume-column-v5" if column_mode else "finite-volume-tracer-v4",
        "discharge_m3_s": request.discharge_m3_s,
        "discharge_schedule": [knot.model_dump() for knot in request.discharge_schedule] if request.discharge_schedule else None,
        "flood_duration_hours": request.flood_duration_hours,
        "flood_volume_m3": _released_volume(request, request.scenario_duration_hours * 3_600),
        "river_temperature_c": request.river_temperature_c,
        "river_salinity_pss": request.river_salinity_pss,
        "mixing_depth_m": request.mixing_depth_m,
        "vertical_diffusivity_m2_s": request.vertical_diffusivity_m2_s if column_mode else None,
        "plume_checkpoints": checkpoints,
        "plume_fields": fields,
        "model_scope": "Prescribed-3D-current freshwater transport, conservative vertical tracer exchange and depth-specific temperature/salinity mixing." if column_mode else "Prescribed-current freshwater transport and volume-budgeted surface mixing.",
        "limitations": [
            "Screening scenario: no inundation, surge, tsunami, buoyancy-driven circulation or discharge feedback on currents.",
            "The vertical tracer diffusivity and initial mixing depth are user assumptions, not measured turbulence; temperature and practical salinity use equal-density, equal-heat-capacity volume-weighted mixing." if column_mode else "Mixing depth is a user assumption; temperature and practical salinity use equal-density, equal-heat-capacity volume-weighted mixing.",
            "The gridded freshwater tracer is independent of displayed particle paths; release is continuous at hourly checkpoints.",
            "Display parcels represent equal release volumes and their emission times follow the supplied piecewise-linear hydrograph, rounded to the integration step." if request.discharge_schedule else "Display particles are released uniformly over the configured pulse.",
            "Wet coast faces are impermeable and grid edges are open; no resolved vertical ocean velocity, density-driven overturning or sub-grid coastal circulation." if column_mode else "Wet coast faces are impermeable and grid edges are open; sub-grid coastal circulation and unresolved vertical exchange are not represented.",
        ],
    })
    display_count = min(request.displayed_particle_limit, request.particle_count)
    indices = np.linspace(0, request.particle_count - 1, display_count, dtype=int)
    simulation.trajectories = [simulation.trajectories[index] for index in indices]
    simulation.displayed_particles = display_count
    simulation.manifest["displayed_particle_limit"] = display_count
    simulation.runtime_ms = (time.perf_counter() - started) * 1_000
    return simulation
