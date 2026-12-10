from __future__ import annotations

import time
import uuid
from datetime import timedelta

import numpy as np

try:
    import gsw
except ImportError:
    gsw = None

from .bathymetry import BathymetryGrid, get_bathymetry_grid
from .body import describe_body, terminal_velocity_m_s, terminal_velocity_many_m_s
from .fixture import OceanDataset
from .models import ParticleTrajectory, SimulationRequest, SimulationResult, TrajectoryPoint
from .science import EARTH_RADIUS_M, _is_periodic_longitude, _normalize_longitude, haversine_km, sample_field


def _output_longitude(longitude: float) -> float:
    return float((longitude + 180.0) % 360.0 - 180.0)


def _nearest_index(values: np.ndarray, target: float) -> int:
    if len(values) == 1:
        return 0
    upper = int(np.clip(np.searchsorted(values, target), 1, len(values) - 1))
    lower = upper - 1
    return upper if abs(float(values[upper]) - target) < abs(float(values[lower]) - target) else lower


def _nearest_longitude_index(values: np.ndarray, longitude: float) -> int:
    normalized = _normalize_longitude(values, longitude)
    if _is_periodic_longitude(values) and normalized > float(values[-1]):
        distance_to_last = normalized - float(values[-1])
        distance_to_first = float(values[0]) + 360.0 - normalized
        return len(values) - 1 if distance_to_last < distance_to_first else 0
    return _nearest_index(values, normalized)


def _is_wet(dataset: OceanDataset, depth_m: float, latitude: float, longitude: float, bathymetry: BathymetryGrid | None) -> bool:
    periodic = _is_periodic_longitude(dataset.longitudes)
    if latitude < dataset.latitudes[0] or latitude > dataset.latitudes[-1] or (not periodic and (longitude < dataset.longitudes[0] or longitude > dataset.longitudes[-1])):
        return False
    longitude = _normalize_longitude(dataset.longitudes, longitude)
    depth_index = _nearest_index(dataset.depths_m, depth_m)
    lat_index = _nearest_index(dataset.latitudes, latitude)
    lon_index = _nearest_longitude_index(dataset.longitudes, longitude)
    if not bool(dataset.wet_mask[depth_index, lat_index, lon_index]):
        return False
    bathymetry_wet = bathymetry.supports_water_column(depth_m, latitude, longitude) if bathymetry else None
    return bathymetry_wet is not False


def _velocity(dataset: OceanDataset, time_index: int, depth_m: float, latitude: float, longitude: float) -> tuple[float, float]:
    return (
        sample_field(dataset.eastward_velocity, dataset, time_index, depth_m, latitude, longitude),
        sample_field(dataset.northward_velocity, dataset, time_index, depth_m, latitude, longitude),
    )


def _has_velocity_support(dataset: OceanDataset, time_index: int, depth_m: float, latitude: float, longitude: float) -> bool:
    try:
        eastward, northward = _velocity(dataset, time_index, depth_m, latitude, longitude)
    except ValueError:
        return False
    return bool(np.isfinite(eastward) and np.isfinite(northward))


def _move(latitude: float, longitude: float, east_m: float, north_m: float) -> tuple[float, float]:
    latitude_mid = latitude + np.rad2deg(north_m / EARTH_RADIUS_M) / 2
    cosine = max(0.05, float(np.cos(np.deg2rad(latitude_mid))))
    return (
        latitude + float(np.rad2deg(north_m / EARTH_RADIUS_M)),
        longitude + float(np.rad2deg(east_m / (EARTH_RADIUS_M * cosine))),
    )


def _move_many(
    latitudes: np.ndarray,
    longitudes: np.ndarray,
    east_m: np.ndarray,
    north_m: np.ndarray,
) -> tuple[np.ndarray, np.ndarray]:
    latitude_mid = latitudes + np.rad2deg(north_m / EARTH_RADIUS_M) / 2
    cosine = np.maximum(0.05, np.cos(np.deg2rad(latitude_mid)))
    return (
        latitudes + np.rad2deg(north_m / EARTH_RADIUS_M),
        longitudes + np.rad2deg(east_m / (EARTH_RADIUS_M * cosine)),
    )


def _nearest_indices(values: np.ndarray, targets: np.ndarray) -> np.ndarray:
    if len(values) == 1:
        return np.zeros(targets.shape, dtype=np.intp)
    upper = np.clip(np.searchsorted(values, targets), 1, len(values) - 1)
    lower = upper - 1
    choose_upper = np.abs(values[upper] - targets) < np.abs(values[lower] - targets)
    return np.where(choose_upper, upper, lower).astype(np.intp, copy=False)


def _nearest_longitude_indices_many(values: np.ndarray, targets: np.ndarray) -> np.ndarray:
    indices = _nearest_indices(values, targets)
    if not _is_periodic_longitude(values):
        return indices
    seam = targets > float(values[-1])
    if np.any(seam):
        distance_to_last = targets[seam] - float(values[-1])
        distance_to_first = float(values[0]) + 360.0 - targets[seam]
        indices[seam] = np.where(distance_to_last < distance_to_first, len(values) - 1, 0)
    return indices


def _horizontal_stencil(dataset: OceanDataset, latitudes: np.ndarray, longitudes: np.ndarray):
    periodic = _is_periodic_longitude(dataset.longitudes)
    inside = (latitudes >= dataset.latitudes[0]) & (latitudes <= dataset.latitudes[-1])
    normalized_longitudes = longitudes
    if periodic:
        normalized_longitudes = (longitudes - float(dataset.longitudes[0])) % 360.0 + float(dataset.longitudes[0])
    else:
        inside &= (longitudes >= dataset.longitudes[0]) & (longitudes <= dataset.longitudes[-1])
    if not np.any(inside):
        return (np.empty(0, dtype=np.intp),) * 5 + (np.empty(0), np.empty(0))

    indices = np.flatnonzero(inside)
    sample_latitudes = latitudes[indices]
    sample_longitudes = normalized_longitudes[indices]
    latitude_upper = np.clip(np.searchsorted(dataset.latitudes, sample_latitudes, side="right"), 1, len(dataset.latitudes) - 1)
    latitude_lower = latitude_upper - 1
    latitude_width = dataset.latitudes[latitude_upper] - dataset.latitudes[latitude_lower]
    latitude_weight = np.divide(
        sample_latitudes - dataset.latitudes[latitude_lower],
        latitude_width,
        out=np.zeros(sample_latitudes.shape, dtype=np.float64),
        where=latitude_width != 0,
    )

    longitude_upper = np.searchsorted(dataset.longitudes, sample_longitudes, side="right")
    seam = periodic & (longitude_upper >= len(dataset.longitudes))
    longitude_upper = np.clip(longitude_upper, 1, len(dataset.longitudes) - 1)
    longitude_lower = longitude_upper - 1
    longitude_width = dataset.longitudes[longitude_upper] - dataset.longitudes[longitude_lower]
    longitude_weight = np.divide(
        sample_longitudes - dataset.longitudes[longitude_lower],
        longitude_width,
        out=np.zeros(sample_longitudes.shape, dtype=np.float64),
        where=longitude_width != 0,
    )
    if np.any(seam):
        longitude_lower[seam] = len(dataset.longitudes) - 1
        longitude_upper[seam] = 0
        seam_upper = float(dataset.longitudes[0]) + 360.0
        seam_width = seam_upper - dataset.longitudes[longitude_lower[seam]]
        longitude_weight[seam] = (sample_longitudes[seam] - dataset.longitudes[longitude_lower[seam]]) / seam_width

    return indices, latitude_lower, latitude_upper, longitude_lower, longitude_upper, latitude_weight, longitude_weight


def _apply_horizontal_stencil(field: np.ndarray, point_count: int, stencil) -> np.ndarray:
    indices, latitude_lower, latitude_upper, longitude_lower, longitude_upper, latitude_weight, longitude_weight = stencil
    output = np.full((*field.shape[:-2], point_count), np.nan, dtype=np.float64)
    if not indices.size:
        return output
    southwest = field[..., latitude_lower, longitude_lower]
    southeast = field[..., latitude_lower, longitude_upper]
    northwest = field[..., latitude_upper, longitude_lower]
    northeast = field[..., latitude_upper, longitude_upper]
    finite = np.isfinite(southwest) & np.isfinite(southeast) & np.isfinite(northwest) & np.isfinite(northeast)
    south = southwest * (1 - longitude_weight) + southeast * longitude_weight
    north = northwest * (1 - longitude_weight) + northeast * longitude_weight
    values = south * (1 - latitude_weight) + north * latitude_weight
    output[..., indices] = np.where(finite, values, np.nan)
    return output


def _apply_horizontal_stencil_fields(fields: tuple[np.ndarray, ...], point_count: int, stencil) -> np.ndarray:
    indices, latitude_lower, latitude_upper, longitude_lower, longitude_upper, latitude_weight, longitude_weight = stencil
    leading_shape = fields[0].shape[:-2]
    output = np.full((len(fields), *leading_shape, point_count), np.nan, dtype=np.float64)
    if not indices.size:
        return output
    southwest = np.stack([field[..., latitude_lower, longitude_lower] for field in fields])
    southeast = np.stack([field[..., latitude_lower, longitude_upper] for field in fields])
    northwest = np.stack([field[..., latitude_upper, longitude_lower] for field in fields])
    northeast = np.stack([field[..., latitude_upper, longitude_upper] for field in fields])
    finite = np.isfinite(southwest) & np.isfinite(southeast) & np.isfinite(northwest) & np.isfinite(northeast)
    south = southwest * (1 - longitude_weight) + southeast * longitude_weight
    north = northwest * (1 - longitude_weight) + northeast * longitude_weight
    output[..., indices] = np.where(finite, south * (1 - latitude_weight) + north * latitude_weight, np.nan)
    return output


def _horizontal_sample_many(
    field: np.ndarray,
    dataset: OceanDataset,
    latitudes: np.ndarray,
    longitudes: np.ndarray,
) -> np.ndarray:
    stencil = _horizontal_stencil(dataset, latitudes, longitudes)
    return _apply_horizontal_stencil(field, len(latitudes), stencil)


def _sample_field_many(
    field: np.ndarray,
    dataset: OceanDataset,
    time_index: int,
    depth_indices: tuple[int, int],
    depth_weight: float,
    latitudes: np.ndarray,
    longitudes: np.ndarray,
) -> np.ndarray:
    depth_lower, depth_upper = depth_indices
    lower = _horizontal_sample_many(field[time_index, depth_lower], dataset, latitudes, longitudes)
    if depth_lower == depth_upper or depth_weight == 0:
        return lower
    upper = _horizontal_sample_many(field[time_index, depth_upper], dataset, latitudes, longitudes)
    output = lower * (1 - depth_weight) + upper * depth_weight
    output[~np.isfinite(lower) | ~np.isfinite(upper)] = np.nan
    return output


def _velocity_many(
    dataset: OceanDataset,
    time_index: int,
    depth_indices: tuple[int, int],
    depth_weight: float,
    latitudes: np.ndarray,
    longitudes: np.ndarray,
) -> tuple[np.ndarray, np.ndarray]:
    stencil = _horizontal_stencil(dataset, latitudes, longitudes)
    depth_lower, depth_upper = depth_indices
    selected_depths = [depth_lower] if depth_lower == depth_upper or depth_weight <= 1e-12 else [depth_upper] if depth_weight >= 1 - 1e-12 else [depth_lower, depth_upper]
    eastward, northward = _apply_horizontal_stencil_fields((dataset.eastward_velocity[time_index, selected_depths], dataset.northward_velocity[time_index, selected_depths]), len(latitudes), stencil)
    if len(selected_depths) == 1:
        return eastward[0], northward[0]
    east = eastward[0] * (1 - depth_weight) + eastward[1] * depth_weight
    north = northward[0] * (1 - depth_weight) + northward[1] * depth_weight
    east[~np.isfinite(eastward[0]) | ~np.isfinite(eastward[1])] = np.nan
    north[~np.isfinite(northward[0]) | ~np.isfinite(northward[1])] = np.nan
    return east, north


def _velocity_time_many(
    dataset: OceanDataset,
    time_index: int,
    next_time_index: int,
    time_weight: float,
    depth_indices: tuple[int, int],
    depth_weight: float,
    latitudes: np.ndarray,
    longitudes: np.ndarray,
) -> tuple[np.ndarray, np.ndarray]:
    stencil = _horizontal_stencil(dataset, latitudes, longitudes)
    depth_lower, depth_upper = depth_indices
    time_slice = slice(time_index, next_time_index + 1)
    depth_slice = slice(depth_lower, depth_upper + 1)

    levels = _apply_horizontal_stencil_fields((dataset.eastward_velocity[time_slice, depth_slice], dataset.northward_velocity[time_slice, depth_slice]), len(latitudes), stencil)

    def sample(levels: np.ndarray) -> np.ndarray:
        if depth_lower == depth_upper or depth_weight <= 1e-12:
            depth_values = levels[:, 0]
        elif depth_weight >= 1 - 1e-12:
            depth_values = levels[:, -1]
        else:
            depth_values = levels[:, 0] * (1 - depth_weight) + levels[:, -1] * depth_weight
        if time_index == next_time_index or time_weight <= 1e-12:
            return depth_values[0]
        if time_weight >= 1 - 1e-12:
            return depth_values[-1]
        output = depth_values[0] * (1 - time_weight) + depth_values[-1] * time_weight
        output[~np.isfinite(depth_values[0]) | ~np.isfinite(depth_values[-1])] = np.nan
        return output

    return sample(levels[0]), sample(levels[1])


def _velocity_at_depths_many(
    dataset: OceanDataset,
    time_index: int,
    depths_m: np.ndarray,
    latitudes: np.ndarray,
    longitudes: np.ndarray,
) -> tuple[np.ndarray, np.ndarray]:
    if len(dataset.depths_m) == 1:
        return _velocity_many(dataset, time_index, (0, 0), 0.0, latitudes, longitudes)
    clipped = np.clip(depths_m, dataset.depths_m[0], dataset.depths_m[-1])
    upper = np.clip(np.searchsorted(dataset.depths_m, clipped, side="right"), 1, len(dataset.depths_m) - 1)
    lower = upper - 1
    widths = dataset.depths_m[upper] - dataset.depths_m[lower]
    weights = np.divide(clipped - dataset.depths_m[lower], widths, out=np.zeros_like(clipped), where=widths != 0)

    stencil = _horizontal_stencil(dataset, latitudes, longitudes)

    sampled = _apply_horizontal_stencil_fields((dataset.eastward_velocity[time_index], dataset.northward_velocity[time_index]), len(latitudes), stencil)

    def sample(levels: np.ndarray) -> np.ndarray:
        columns = np.arange(len(depths_m))
        first = levels[lower, columns]
        second = levels[upper, columns]
        output = first * (1 - weights) + second * weights
        at_lower = weights <= 1e-12
        at_upper = weights >= 1 - 1e-12
        output[at_lower] = first[at_lower]
        output[at_upper] = second[at_upper]
        interior = ~at_lower & ~at_upper
        output[interior & (~np.isfinite(first) | ~np.isfinite(second))] = np.nan
        return output

    return sample(sampled[0]), sample(sampled[1])


def _velocity_at_depths_time_many(
    dataset: OceanDataset,
    time_index: int,
    next_time_index: int,
    time_weight: float,
    depths_m: np.ndarray,
    latitudes: np.ndarray,
    longitudes: np.ndarray,
) -> tuple[np.ndarray, np.ndarray]:
    first = _velocity_at_depths_many(dataset, time_index, depths_m, latitudes, longitudes)
    if time_index == next_time_index or time_weight <= 1e-12:
        return first
    second = _velocity_at_depths_many(dataset, next_time_index, depths_m, latitudes, longitudes)
    if time_weight >= 1 - 1e-12:
        return second
    return tuple(lower * (1 - time_weight) + upper * time_weight for lower, upper in zip(first, second))


def _source_density_many(
    dataset: OceanDataset,
    time_index: int,
    next_time_index: int,
    time_weight: float,
    depths_m: np.ndarray,
    latitudes: np.ndarray,
    longitudes: np.ndarray,
) -> np.ndarray:
    if gsw is None:
        raise ValueError("Source-water density requires the science dependencies (gsw)")
    clipped_depths = np.clip(depths_m, dataset.depths_m[0], dataset.depths_m[-1])
    if len(dataset.depths_m) == 1:
        lower = upper = np.zeros(len(clipped_depths), dtype=int)
        depth_weight = np.zeros(len(clipped_depths))
    else:
        upper = np.clip(np.searchsorted(dataset.depths_m, clipped_depths, side="right"), 1, len(dataset.depths_m) - 1)
        lower = upper - 1
        widths = dataset.depths_m[upper] - dataset.depths_m[lower]
        depth_weight = np.divide(clipped_depths - dataset.depths_m[lower], widths, out=np.zeros_like(clipped_depths), where=widths != 0)
    indices = [time_index] if time_index == next_time_index or time_weight == 0 else [time_index, next_time_index]
    stencil = _horizontal_stencil(dataset, latitudes, longitudes)
    sampled = _apply_horizontal_stencil_fields(
        (dataset.temperature[indices], dataset.salinity[indices]), len(latitudes), stencil,
    )
    columns = np.arange(len(clipped_depths))
    lower_values = sampled[:, :, lower, columns]
    upper_values = sampled[:, :, upper, columns]
    depth_values = lower_values * (1 - depth_weight) + upper_values * depth_weight
    at_lower = depth_weight <= 1e-12
    at_upper = depth_weight >= 1 - 1e-12
    depth_values[:, :, at_lower] = lower_values[:, :, at_lower]
    depth_values[:, :, at_upper] = upper_values[:, :, at_upper]
    scalars = depth_values[:, 0] if len(indices) == 1 else depth_values[:, -1] if time_weight >= 1 - 1e-12 else depth_values[:, 0] * (1 - time_weight) + depth_values[:, 1] * time_weight
    temperature, salinity = scalars
    pressure = gsw.p_from_z(-clipped_depths, latitudes)
    absolute_salinity = gsw.SA_from_SP(salinity, pressure, longitudes, latitudes)
    conservative_temperature = gsw.CT_from_pt(absolute_salinity, temperature)
    return np.asarray(gsw.rho(absolute_salinity, conservative_temperature, pressure), dtype=np.float64)


def _bathymetry_elevation_many(
    bathymetry: BathymetryGrid,
    latitudes: np.ndarray,
    longitudes: np.ndarray,
) -> tuple[np.ndarray, np.ndarray]:
    covered = (
        (latitudes >= bathymetry.latitudes[0])
        & (latitudes <= bathymetry.latitudes[-1])
        & (longitudes >= bathymetry.longitudes[0])
        & (longitudes <= bathymetry.longitudes[-1])
    )
    elevation = np.full(latitudes.shape, np.nan, dtype=np.float64)
    if not np.any(covered):
        return elevation, covered
    indices = np.flatnonzero(covered)
    sample_latitudes = latitudes[indices]
    sample_longitudes = longitudes[indices]
    latitude_upper = np.clip(np.searchsorted(bathymetry.latitudes, sample_latitudes), 1, len(bathymetry.latitudes) - 1)
    longitude_upper = np.clip(np.searchsorted(bathymetry.longitudes, sample_longitudes), 1, len(bathymetry.longitudes) - 1)
    latitude_lower = latitude_upper - 1
    longitude_lower = longitude_upper - 1
    latitude_weight = (sample_latitudes - bathymetry.latitudes[latitude_lower]) / (bathymetry.latitudes[latitude_upper] - bathymetry.latitudes[latitude_lower])
    longitude_weight = (sample_longitudes - bathymetry.longitudes[longitude_lower]) / (bathymetry.longitudes[longitude_upper] - bathymetry.longitudes[longitude_lower])
    southwest = bathymetry.elevation_m[latitude_lower, longitude_lower]
    southeast = bathymetry.elevation_m[latitude_lower, longitude_upper]
    northwest = bathymetry.elevation_m[latitude_upper, longitude_lower]
    northeast = bathymetry.elevation_m[latitude_upper, longitude_upper]
    south = southwest * (1 - longitude_weight) + southeast * longitude_weight
    north = northwest * (1 - longitude_weight) + northeast * longitude_weight
    elevation[indices] = south * (1 - latitude_weight) + north * latitude_weight
    return elevation, covered


def _is_wet_many(
    dataset: OceanDataset,
    depth_index: int,
    depth_m: float,
    latitudes: np.ndarray,
    longitudes: np.ndarray,
    bathymetry: BathymetryGrid | None,
) -> np.ndarray:
    periodic = _is_periodic_longitude(dataset.longitudes)
    inside = (latitudes >= dataset.latitudes[0]) & (latitudes <= dataset.latitudes[-1])
    normalized_longitudes = longitudes
    if periodic:
        normalized_longitudes = (longitudes - float(dataset.longitudes[0])) % 360.0 + float(dataset.longitudes[0])
    else:
        inside &= (longitudes >= dataset.longitudes[0]) & (longitudes <= dataset.longitudes[-1])
    wet = np.zeros(latitudes.shape, dtype=bool)
    if not np.any(inside):
        return wet
    indices = np.flatnonzero(inside)
    latitude_indices = _nearest_indices(dataset.latitudes, latitudes[indices])
    longitude_indices = _nearest_longitude_indices_many(dataset.longitudes, normalized_longitudes[indices])
    wet[indices] = dataset.wet_mask[depth_index, latitude_indices, longitude_indices]
    if bathymetry is not None and np.any(wet):
        wet_indices = np.flatnonzero(wet)
        elevation, covered = _bathymetry_elevation_many(bathymetry, latitudes[wet_indices], normalized_longitudes[wet_indices])
        supported = ~covered | ((elevation < 0) & (depth_m <= -elevation))
        wet[wet_indices] &= supported
    return wet


def _is_wet_at_depths_many(
    dataset: OceanDataset,
    depths_m: np.ndarray,
    latitudes: np.ndarray,
    longitudes: np.ndarray,
    bathymetry: BathymetryGrid | None,
) -> np.ndarray:
    periodic = _is_periodic_longitude(dataset.longitudes)
    normalized = (longitudes - float(dataset.longitudes[0])) % 360.0 + float(dataset.longitudes[0]) if periodic else longitudes
    inside = (latitudes >= dataset.latitudes[0]) & (latitudes <= dataset.latitudes[-1]) & (depths_m >= 0) & (depths_m <= dataset.depths_m[-1])
    if not periodic:
        inside &= (longitudes >= dataset.longitudes[0]) & (longitudes <= dataset.longitudes[-1])
    wet = np.zeros(depths_m.shape, dtype=bool)
    indices = np.flatnonzero(inside)
    if not len(indices):
        return wet
    depth_indices = _nearest_indices(dataset.depths_m, depths_m[indices])
    latitude_indices = _nearest_indices(dataset.latitudes, latitudes[indices])
    longitude_indices = _nearest_longitude_indices_many(dataset.longitudes, normalized[indices])
    wet[indices] = dataset.wet_mask[depth_indices, latitude_indices, longitude_indices]
    if bathymetry is not None and np.any(wet):
        candidates = np.flatnonzero(wet)
        elevation, covered = _bathymetry_elevation_many(bathymetry, latitudes[candidates], normalized[candidates])
        wet[candidates] &= ~covered | ((elevation < 0) & (depths_m[candidates] <= -elevation))
    return wet


def _resolve_release_point(
    dataset: OceanDataset,
    time_index: int,
    depth_m: float,
    latitude: float,
    longitude: float,
    bathymetry: BathymetryGrid | None,
    maximum_snap_km: float = 150.0,
) -> tuple[float, float, float]:
    if _is_wet(dataset, depth_m, latitude, longitude, bathymetry) and _has_velocity_support(dataset, time_index, depth_m, latitude, longitude):
        return latitude, longitude, 0.0

    cosine = max(0.05, float(np.cos(np.deg2rad(latitude))))
    maximum_latitude_delta = maximum_snap_km / 111.32
    maximum_longitude_delta = maximum_snap_km / (111.32 * cosine)
    latitude_indices = np.flatnonzero(np.abs(dataset.latitudes - latitude) <= maximum_latitude_delta)
    longitude_delta = np.abs(dataset.longitudes - _normalize_longitude(dataset.longitudes, longitude))
    if _is_periodic_longitude(dataset.longitudes):
        longitude_delta = np.minimum(longitude_delta, 360.0 - longitude_delta)
    longitude_indices = np.flatnonzero(longitude_delta <= maximum_longitude_delta)
    if not len(latitude_indices) or not len(longitude_indices):
        raise ValueError("no model grid exists within 150 km of the selected release")
    latitude_grid, longitude_grid = np.meshgrid(dataset.latitudes[latitude_indices], dataset.longitudes[longitude_indices], indexing="ij")
    longitude_difference = np.abs(longitude_grid - longitude)
    if _is_periodic_longitude(dataset.longitudes):
        longitude_difference = np.minimum(longitude_difference, 360.0 - longitude_difference)
    approximate_km2 = ((latitude_grid - latitude) * 111.32) ** 2 + (longitude_difference * 111.32 * cosine) ** 2
    for flat_index in np.argsort(approximate_km2, axis=None)[:5_000]:
        local_latitude_index, local_longitude_index = np.unravel_index(flat_index, approximate_km2.shape)
        latitude_index = int(latitude_indices[local_latitude_index])
        longitude_index = int(longitude_indices[local_longitude_index])
        candidate_latitude = float(dataset.latitudes[latitude_index])
        candidate_longitude = float(dataset.longitudes[longitude_index])
        distance_km = haversine_km(latitude, longitude, candidate_latitude, candidate_longitude)
        if distance_km > maximum_snap_km:
            break
        if _is_wet(dataset, depth_m, candidate_latitude, candidate_longitude, bathymetry) and _has_velocity_support(dataset, time_index, depth_m, candidate_latitude, candidate_longitude):
            return candidate_latitude, candidate_longitude, distance_km
    raise ValueError("no complete wet-cell current support within 150 km of the selected release")


def _current_preview(dataset: OceanDataset, request: SimulationRequest) -> list[dict[str, float]]:
    depth_index = int(np.argmin(np.abs(dataset.depths_m - request.depth_m)))
    eastward = dataset.eastward_velocity[request.release_time_index, depth_index]
    northward = dataset.northward_velocity[request.release_time_index, depth_index]
    latitude_stride = max(1, int(np.ceil(len(dataset.latitudes) / request.current_preview_density)))
    longitude_target = request.current_preview_density * (2 if _is_periodic_longitude(dataset.longitudes) else 1)
    longitude_stride = max(1, int(np.ceil(len(dataset.longitudes) / longitude_target)))
    vectors: list[dict[str, float]] = []
    for latitude_index in range(latitude_stride // 2, len(dataset.latitudes), latitude_stride):
        for longitude_index in range(longitude_stride // 2, len(dataset.longitudes), longitude_stride):
            u = float(eastward[latitude_index, longitude_index])
            v = float(northward[latitude_index, longitude_index])
            if np.isfinite(u) and np.isfinite(v):
                vectors.append({
                    "latitude": float(dataset.latitudes[latitude_index]),
                    "longitude": float(dataset.longitudes[longitude_index]),
                    "u": u,
                    "v": v,
                    "speed": float(np.hypot(u, v)),
                    "depth_m": float(dataset.depths_m[depth_index]),
                })
    return vectors


def _time_bracket(dataset: OceanDataset, release_time_index: int, elapsed_seconds: float) -> tuple[int, int, float]:
    if len(dataset.times) == 1:
        return 0, 0, 0.0
    target_time = dataset.times[release_time_index] + timedelta(seconds=elapsed_seconds)
    timestamps = np.asarray([value.timestamp() for value in dataset.times], dtype=np.float64)
    upper_index = int(np.searchsorted(timestamps, target_time.timestamp(), side="right"))
    upper_index = min(max(release_time_index + 1, upper_index), len(dataset.times) - 1)
    lower_index = max(release_time_index, upper_index - 1)
    interval_seconds = (dataset.times[upper_index] - dataset.times[lower_index]).total_seconds()
    weight = 0.0 if interval_seconds <= 0 else (target_time - dataset.times[lower_index]).total_seconds() / interval_seconds
    return lower_index, upper_index, float(np.clip(weight, 0.0, 1.0))


def run_simulation(dataset: OceanDataset, request: SimulationRequest, *, release_duration_seconds: int = 0, release_times_seconds: np.ndarray | None = None) -> SimulationResult:
    started = time.perf_counter()
    rng = np.random.default_rng(request.random_seed)
    bathymetry = get_bathymetry_grid()
    if request.release_time_index >= len(dataset.times):
        raise ValueError("release time is outside source support")
    if request.depth_m > float(dataset.depths_m[-1]) + 0.001:
        raise ValueError("requested depth exceeds the source water-column support")
    if request.vertical_motion_enabled and len(dataset.depths_m) < 2:
        raise ValueError("vertical body motion requires a source with at least two depth levels")
    source_density_enabled = request.vertical_motion_enabled and request.water_density_mode == "source"
    if source_density_enabled and gsw is None:
        raise ValueError("Source-water density requires the science dependencies (gsw)")
    resolved_depth_m = float(np.clip(request.depth_m, dataset.depths_m[0], dataset.depths_m[-1]))
    periodic_longitude = _is_periodic_longitude(dataset.longitudes)
    is_time_frozen = len(dataset.times) == 1
    available_seconds = request.duration_seconds if is_time_frozen else int((dataset.times[-1] - dataset.times[request.release_time_index]).total_seconds())
    duration_seconds = min(request.duration_seconds, available_seconds)
    if duration_seconds <= 0:
        raise ValueError("release time has no following source frame")
    release_window = min(max(0, release_duration_seconds), duration_seconds)
    if release_times_seconds is not None:
        scheduled_times = np.asarray(release_times_seconds)
        if scheduled_times.shape != (request.particle_count,) or not np.issubdtype(scheduled_times.dtype, np.number):
            raise ValueError("particle release schedule must contain one numeric time per particle")
        if not np.isfinite(scheduled_times).all() or np.any(scheduled_times != np.rint(scheduled_times)) or np.any(scheduled_times < 0) or np.any(scheduled_times > release_window):
            raise ValueError("particle release times must be finite whole seconds within the release window")
    release_latitude, release_longitude, release_snap_km = _resolve_release_point(
        dataset,
        request.release_time_index,
        resolved_depth_m,
        request.release_latitude,
        request.release_longitude,
        bathymetry,
    )

    if len(dataset.depths_m) == 1:
        depth_indices = (0, 0)
        depth_weight = 0.0
    else:
        clipped_depth = resolved_depth_m
        depth_upper = int(np.clip(np.searchsorted(dataset.depths_m, clipped_depth, side="right"), 1, len(dataset.depths_m) - 1))
        depth_lower = depth_upper - 1
        depth_width = float(dataset.depths_m[depth_upper] - dataset.depths_m[depth_lower])
        depth_indices = (depth_lower, depth_upper)
        depth_weight = 0.0 if depth_width == 0 else float((clipped_depth - dataset.depths_m[depth_lower]) / depth_width)
    wet_depth_index = _nearest_index(dataset.depths_m, resolved_depth_m)

    # Draw a uniform disk, rejecting dry or incomplete model cells instead of creating invalid particles.
    release_latitudes: list[float] = []
    release_longitudes: list[float] = []
    release_attempts = 0
    maximum_release_attempts = max(500, request.particle_count * 50)
    while len(release_latitudes) < request.particle_count and release_attempts < maximum_release_attempts:
        remaining = request.particle_count - len(release_latitudes)
        batch_size = min(maximum_release_attempts - release_attempts, max(64, remaining * 2))
        release_attempts += batch_size
        angles = rng.uniform(0, 2 * np.pi, batch_size)
        radii = request.release_radius_m * np.sqrt(rng.uniform(0, 1, batch_size))
        candidate_latitudes, candidate_longitudes = _move_many(
            np.full(batch_size, release_latitude, dtype=np.float64),
            np.full(batch_size, release_longitude, dtype=np.float64),
            np.cos(angles) * radii,
            np.sin(angles) * radii,
        )
        wet = _is_wet_many(dataset, wet_depth_index, resolved_depth_m, candidate_latitudes, candidate_longitudes, bathymetry)
        eastward, northward = _velocity_many(
            dataset,
            request.release_time_index,
            depth_indices,
            depth_weight,
            candidate_latitudes,
            candidate_longitudes,
        )
        if source_density_enabled:
            candidate_density = _source_density_many(
                dataset, request.release_time_index, request.release_time_index, 0,
                np.full(batch_size, resolved_depth_m), candidate_latitudes, candidate_longitudes,
            )
            wet &= np.isfinite(candidate_density)
        accepted = np.flatnonzero(wet & np.isfinite(eastward) & np.isfinite(northward))[:remaining]
        release_latitudes.extend(candidate_latitudes[accepted].tolist())
        release_longitudes.extend(candidate_longitudes[accepted].tolist())
    if len(release_latitudes) != request.particle_count:
        raise ValueError("release footprint overlaps too little supported water or source density; reduce its radius or move offshore")
    latitudes = np.asarray(release_latitudes, dtype=np.float64)
    longitudes = np.asarray(release_longitudes, dtype=np.float64)
    depths = np.full(request.particle_count, resolved_depth_m, dtype=np.float64)
    reference_vertical_velocity = terminal_velocity_m_s(
        request.body_diameter_cm,
        request.body_density_kg_m3,
        request.water_density_kg_m3,
        maximum_speed_m_s=request.maximum_vertical_speed_m_s,
    ) if request.vertical_motion_enabled else 0.0
    statuses = np.zeros(request.particle_count, dtype=np.uint8)
    release_times = np.zeros(request.particle_count, dtype=np.int64)
    if release_times_seconds is not None:
        release_times = scheduled_times.astype(np.int64)
        statuses[release_times > 0] = 4
    elif release_window:
        release_times = np.minimum(
            release_window,
            np.ceil((np.arange(request.particle_count) + 0.5) / request.particle_count * release_window / request.integration_dt_seconds) * request.integration_dt_seconds,
        ).astype(np.int64)
        statuses[:] = 4
    terminal_times = np.full(request.particle_count, -1, dtype=np.int64)
    display_count = min(request.displayed_particle_limit, request.particle_count)
    display_indices = np.linspace(0, request.particle_count - 1, display_count, dtype=int)
    checkpoints: dict[int, list[TrajectoryPoint]] = {
        int(index): []
        for index in display_indices
    }

    def activate_releases(at_seconds: int) -> None:
        newly_released = (statuses == 4) & (release_times <= at_seconds)
        if at_seconds > 0 and not np.any(newly_released):
            return
        statuses[newly_released] = 0
        for index in display_indices:
            if statuses[index] == 0 and not checkpoints[int(index)]:
                checkpoints[int(index)].append(TrajectoryPoint.model_construct(elapsed_seconds=at_seconds, latitude=float(latitudes[index]), longitude=_output_longitude(float(longitudes[index])), depth_m=float(depths[index])))

    elapsed = 0
    next_checkpoint = request.checkpoint_interval_seconds
    activate_releases(0)
    while elapsed < duration_seconds:
        dt = min(request.integration_dt_seconds, duration_seconds - elapsed, next_checkpoint - elapsed)
        pending_times = release_times[statuses == 4]
        if pending_times.size:
            dt = min(dt, int(pending_times.min()) - elapsed)
        time_index, next_time_index, time_weight = _time_bracket(dataset, request.release_time_index, elapsed)
        midpoint_time_index, midpoint_next_time_index, midpoint_time_weight = _time_bracket(dataset, request.release_time_index, elapsed + dt / 2)
        active_indices = np.flatnonzero(statuses == 0)
        if active_indices.size:
            active_latitudes = latitudes[active_indices]
            active_longitudes = longitudes[active_indices]
            active_depths = depths[active_indices]
            if request.vertical_motion_enabled:
                u, v = _velocity_at_depths_time_many(dataset, time_index, next_time_index, time_weight, active_depths, active_latitudes, active_longitudes)
                start_density = _source_density_many(dataset, time_index, next_time_index, time_weight, active_depths, active_latitudes, active_longitudes) if source_density_enabled else np.full(active_indices.size, request.water_density_kg_m3)
                start_vertical_velocity = terminal_velocity_many_m_s(request.body_diameter_cm, request.body_density_kg_m3, start_density, request.maximum_vertical_speed_m_s)
            else:
                u, v = _velocity_time_many(dataset, time_index, next_time_index, time_weight, depth_indices, depth_weight, active_latitudes, active_longitudes)
                start_vertical_velocity = np.zeros(active_indices.size)
            supported = np.isfinite(u) & np.isfinite(v) & np.isfinite(start_vertical_velocity)
            statuses[active_indices[~np.isfinite(start_vertical_velocity)]] = 3
            statuses[active_indices[~np.isfinite(u) | ~np.isfinite(v)]] = 1

            supported_indices = active_indices[supported]
            if supported_indices.size:
                supported_latitudes = latitudes[supported_indices]
                supported_longitudes = longitudes[supported_indices]
                midpoint_depths = np.maximum(0, depths[supported_indices] + start_vertical_velocity[supported] * dt / 2)
                midpoint_latitudes, midpoint_longitudes = _move_many(
                    supported_latitudes,
                    supported_longitudes,
                    u[supported] * dt / 2,
                    v[supported] * dt / 2,
                )
                midpoint_inside = (
                    (midpoint_latitudes >= dataset.latitudes[0])
                    & (midpoint_latitudes <= dataset.latitudes[-1])
                    & (periodic_longitude | ((midpoint_longitudes >= dataset.longitudes[0]) & (midpoint_longitudes <= dataset.longitudes[-1])))
                )
                statuses[supported_indices[~midpoint_inside]] = 2

                midpoint_indices = supported_indices[midpoint_inside]
                if midpoint_indices.size:
                    midpoint_latitudes = midpoint_latitudes[midpoint_inside]
                    midpoint_longitudes = midpoint_longitudes[midpoint_inside]
                    midpoint_depths = midpoint_depths[midpoint_inside]
                    if request.vertical_motion_enabled:
                        midpoint_u, midpoint_v = _velocity_at_depths_time_many(dataset, midpoint_time_index, midpoint_next_time_index, midpoint_time_weight, midpoint_depths, midpoint_latitudes, midpoint_longitudes)
                        midpoint_density = _source_density_many(dataset, midpoint_time_index, midpoint_next_time_index, midpoint_time_weight, midpoint_depths, midpoint_latitudes, midpoint_longitudes) if source_density_enabled else np.full(midpoint_indices.size, request.water_density_kg_m3)
                        midpoint_vertical_velocity = terminal_velocity_many_m_s(request.body_diameter_cm, request.body_density_kg_m3, midpoint_density, request.maximum_vertical_speed_m_s)
                    else:
                        midpoint_u, midpoint_v = _velocity_time_many(dataset, midpoint_time_index, midpoint_next_time_index, midpoint_time_weight, depth_indices, depth_weight, midpoint_latitudes, midpoint_longitudes)
                        midpoint_vertical_velocity = np.zeros(midpoint_indices.size)
                    midpoint_supported = np.isfinite(midpoint_u) & np.isfinite(midpoint_v) & np.isfinite(midpoint_vertical_velocity)
                    statuses[midpoint_indices[~np.isfinite(midpoint_vertical_velocity)]] = 3
                    statuses[midpoint_indices[~np.isfinite(midpoint_u) | ~np.isfinite(midpoint_v)]] = 1

                    moving_indices = midpoint_indices[midpoint_supported]
                    if moving_indices.size:
                        moving_latitudes = latitudes[moving_indices]
                        moving_longitudes = longitudes[moving_indices]
                        next_depths = np.maximum(0, depths[moving_indices] + midpoint_vertical_velocity[midpoint_supported] * dt)
                        if request.vertical_motion_enabled and request.vertical_diffusivity_m2_s:
                            next_depths = np.maximum(0, next_depths + rng.normal(0, np.sqrt(2 * request.vertical_diffusivity_m2_s * dt), moving_indices.size))
                        next_latitudes, next_longitudes = _move_many(
                            moving_latitudes,
                            moving_longitudes,
                            midpoint_u[midpoint_supported] * dt,
                            midpoint_v[midpoint_supported] * dt,
                        )
                        if request.diffusivity_m2_s:
                            standard_deviation = np.sqrt(2 * request.diffusivity_m2_s * dt)
                            diffusion = rng.normal(0, standard_deviation, (moving_indices.size, 2))
                            next_latitudes, next_longitudes = _move_many(
                                next_latitudes,
                                next_longitudes,
                                diffusion[:, 0],
                                diffusion[:, 1],
                            )
                        inside = (
                            (next_latitudes >= dataset.latitudes[0])
                            & (next_latitudes <= dataset.latitudes[-1])
                            & (periodic_longitude | ((next_longitudes >= dataset.longitudes[0]) & (next_longitudes <= dataset.longitudes[-1])))
                        )
                        statuses[moving_indices[~inside]] = 2

                        candidate_indices = moving_indices[inside]
                        if candidate_indices.size:
                            candidate_latitudes = next_latitudes[inside]
                            candidate_longitudes = next_longitudes[inside]
                            source_latitudes = latitudes[candidate_indices]
                            source_longitudes = longitudes[candidate_indices]
                            east_span_m = (candidate_longitudes - source_longitudes) * 111_320 * np.cos(np.deg2rad((source_latitudes + candidate_latitudes) / 2))
                            north_span_m = (candidate_latitudes - source_latitudes) * 111_320
                            segment_sample_count = max(1, int(np.ceil(float(np.max(np.hypot(east_span_m, north_span_m))) / 1_000)))
                            candidate_depths = next_depths[inside]
                            vertical_supported = candidate_depths <= dataset.depths_m[-1]
                            statuses[candidate_indices[~vertical_supported]] = 3
                            fractions = np.linspace(1 / segment_sample_count, 1, segment_sample_count)
                            segment_latitudes = (source_latitudes[:, None] + fractions * (candidate_latitudes - source_latitudes)[:, None]).ravel()
                            segment_longitudes = (source_longitudes[:, None] + fractions * (candidate_longitudes - source_longitudes)[:, None]).ravel()
                            if request.vertical_motion_enabled:
                                segment_depths = (depths[candidate_indices, None] + fractions * (candidate_depths - depths[candidate_indices])[:, None]).ravel()
                                sampled_wet = _is_wet_at_depths_many(dataset, segment_depths, segment_latitudes, segment_longitudes, bathymetry)
                            else:
                                sampled_wet = _is_wet_many(dataset, wet_depth_index, resolved_depth_m, segment_latitudes, segment_longitudes, bathymetry)
                            segment_wet = vertical_supported & sampled_wet.reshape(candidate_indices.size, segment_sample_count).all(axis=1)
                            statuses[candidate_indices[vertical_supported & ~segment_wet]] = 1
                            accepted_indices = candidate_indices[segment_wet]
                            latitudes[accepted_indices] = candidate_latitudes[segment_wet]
                            longitudes[accepted_indices] = candidate_longitudes[segment_wet]
                            depths[accepted_indices] = candidate_depths[segment_wet]
        elapsed += dt
        terminal_times[(terminal_times < 0) & (statuses > 0) & (statuses < 4)] = elapsed
        activate_releases(elapsed)
        if elapsed >= next_checkpoint or elapsed == duration_seconds:
            for index in display_indices:
                points = checkpoints[int(index)]
                if points and points[-1].elapsed_seconds < elapsed:
                    points.append(TrajectoryPoint.model_construct(elapsed_seconds=elapsed, latitude=float(latitudes[index]), longitude=_output_longitude(float(longitudes[index])), depth_m=float(depths[index])))
            next_checkpoint += request.checkpoint_interval_seconds

    solver_runtime_ms = (time.perf_counter() - started) * 1000
    status_names = np.asarray(("active", "beached", "exited", "invalid"), dtype=object)
    counts = {status: int(np.count_nonzero(statuses == code)) for code, status in enumerate(status_names)}
    trajectories = [
        ParticleTrajectory(particle_id=int(index), status=str(status_names[statuses[index]]), points=checkpoints[int(index)], release_elapsed_seconds=int(release_times[index]), terminal_elapsed_seconds=int(terminal_times[index]) if terminal_times[index] >= 0 else None)
        for index in display_indices
    ]
    body_assessment = describe_body(request.body_diameter_cm, request.body_density_kg_m3, request.water_density_kg_m3, request.vertical_motion_enabled, request.maximum_vertical_speed_m_s)
    body_assessment["water_density_mode"] = request.water_density_mode
    if source_density_enabled:
        body_assessment["limitations"] = "Mass and displaced volume use the equivalent-sphere assumption. Reference buoyancy and terminal speed use the entered density only for comparison; actual trajectory stages use TEOS-10 source-water density. No body compressibility, shape, windage or wave forcing."
    return SimulationResult(
        run_id=f"sim-{uuid.uuid4().hex[:12]}", status="completed", dataset_id=dataset.summary.id,
        runtime_ms=solver_runtime_ms, total_particles=request.particle_count,
        displayed_particles=display_count, counts=counts, trajectories=trajectories,
        manifest={
            **request.model_dump(),
            "body_assessment": body_assessment,
            "vertical_motion": {"enabled": request.vertical_motion_enabled, "water_density_mode": request.water_density_mode, "reference_terminal_velocity_m_s_downward": reference_vertical_velocity, "vertical_diffusivity_m2_s": request.vertical_diffusivity_m2_s, "method": "TEOS-10 source T/S and pressure at each RK2 stage with equivalent-sphere Schiller-Naumann drag" if source_density_enabled else "assumed constant water density and equivalent-sphere Schiller-Naumann drag", "limitations": "No vertical ocean velocity, windage, wave forcing, body shape or compressibility; source T/S and currents may be sparse in depth and time."},
            "effective_duration_seconds": duration_seconds,
            "resolved_depth_m": resolved_depth_m,
            "release_duration_seconds": release_window,
            "release_schedule": "supplied per-particle release times" if release_times_seconds is not None else "uniformly staggered parcels over release window" if release_window else "instantaneous",
            "time_frozen_velocity": is_time_frozen,
            "release_time": dataset.times[request.release_time_index].isoformat(),
            "source_end_time": dataset.times[-1].isoformat(),
            "source_frame_count": len(dataset.times),
            "global_longitude_wrap": periodic_longitude,
            "current_vectors": _current_preview(dataset, request),
            "release_sampling_attempts": release_attempts,
            "requested_release": {"latitude": request.release_latitude, "longitude": request.release_longitude},
            "resolved_release": {"latitude": release_latitude, "longitude": release_longitude},
            "release_snap_distance_km": release_snap_km,
            "release_distribution": "uniform disk conditioned on wet bathymetry and complete velocity support",
            "source_checksum": dataset.summary.checksum,
            "bathymetry_source": bathymetry.source_doi if bathymetry else None,
            "bathymetry_checksum": bathymetry.checksum if bathymetry else None,
            "shoreline_constraint": "GEBCO elevation and requested-depth seafloor clearance" if bathymetry else "source-grid wet mask only",
            "precision": "float64 CPU reference",
        },
    )
