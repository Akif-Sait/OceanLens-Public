from __future__ import annotations

from datetime import datetime

import numpy as np

from .fixture import OceanDataset
from .models import ProfileComparison, ProfileSeries


EARTH_RADIUS_M = 6_371_008.8


def haversine_km(latitude_a: float, longitude_a: float, latitude_b: float, longitude_b: float) -> float:
    lat_a, lat_b = np.deg2rad([latitude_a, latitude_b])
    delta_lat = lat_b - lat_a
    delta_lon = np.deg2rad(longitude_b - longitude_a)
    value = np.sin(delta_lat / 2) ** 2 + np.cos(lat_a) * np.cos(lat_b) * np.sin(delta_lon / 2) ** 2
    return float(2 * EARTH_RADIUS_M * np.arcsin(np.sqrt(value)) / 1000)


def _bounds(values: np.ndarray, target: float) -> tuple[int, int, float]:
    tolerance = max(1e-6, abs(float(values[0])) * 1e-4, abs(float(values[-1])) * 1e-7)
    if target < values[0] - tolerance or target > values[-1] + tolerance:
        raise ValueError(f"coordinate {target} outside [{values[0]}, {values[-1]}]")
    if len(values) == 1:
        return 0, 0, 0.0
    target = float(np.clip(target, values[0], values[-1]))
    upper = int(np.searchsorted(values, target, side="right"))
    upper = min(max(upper, 1), len(values) - 1)
    lower = upper - 1
    width = float(values[upper] - values[lower])
    weight = 0.0 if width == 0 else float((target - values[lower]) / width)
    return lower, upper, weight


def _is_periodic_longitude(values: np.ndarray) -> bool:
    if len(values) < 2:
        return False
    step = float(values[-1] - values[0]) / (len(values) - 1)
    return float(values[-1] - values[0] + step) >= 359.0


def _normalize_longitude(values: np.ndarray, longitude: float) -> float:
    if not _is_periodic_longitude(values):
        return longitude
    return float((longitude - float(values[0])) % 360.0 + float(values[0]))


def _longitude_bounds(values: np.ndarray, longitude: float) -> tuple[int, int, float]:
    longitude = _normalize_longitude(values, longitude)
    if not _is_periodic_longitude(values) or longitude <= float(values[-1]):
        return _bounds(values, longitude)
    lower = len(values) - 1
    upper = 0
    seam_upper = float(values[0]) + 360.0
    weight = (longitude - float(values[lower])) / (seam_upper - float(values[lower]))
    return lower, upper, float(np.clip(weight, 0.0, 1.0))


def sample_horizontal(field: np.ndarray, dataset: OceanDataset, time_index: int, depth_index: int, latitude: float, longitude: float) -> float:
    lat0, lat1, lat_weight = _bounds(dataset.latitudes, latitude)
    lon0, lon1, lon_weight = _longitude_bounds(dataset.longitudes, longitude)
    corners = np.array([
        field[time_index, depth_index, lat0, lon0], field[time_index, depth_index, lat0, lon1],
        field[time_index, depth_index, lat1, lon0], field[time_index, depth_index, lat1, lon1],
    ])
    if not np.all(np.isfinite(corners)):
        return float("nan")
    south = corners[0] * (1 - lon_weight) + corners[1] * lon_weight
    north = corners[2] * (1 - lon_weight) + corners[3] * lon_weight
    return float(south * (1 - lat_weight) + north * lat_weight)


def sample_field(field: np.ndarray, dataset: OceanDataset, time_index: int, depth_m: float, latitude: float, longitude: float) -> float:
    depth0, depth1, depth_weight = _bounds(dataset.depths_m, depth_m)
    if depth_weight <= 1e-12:
        return sample_horizontal(field, dataset, time_index, depth0, latitude, longitude)
    if depth_weight >= 1 - 1e-12:
        return sample_horizontal(field, dataset, time_index, depth1, latitude, longitude)
    lower = sample_horizontal(field, dataset, time_index, depth0, latitude, longitude)
    upper = sample_horizontal(field, dataset, time_index, depth1, latitude, longitude)
    if not np.isfinite(lower) or not np.isfinite(upper):
        return float("nan")
    return lower * (1 - depth_weight) + upper * depth_weight


def compare_profile(dataset: OceanDataset, observation_id: str, observation_pool: list[dict[str, object]] | None = None) -> ProfileComparison:
    observations = dataset.observations if observation_pool is None else observation_pool
    observation = next((item for item in observations if item["summary"].id == observation_id), None)
    if observation is None:
        raise KeyError(observation_id)
    summary = observation["summary"]
    time_offsets = [abs((value - summary.observed_at).total_seconds()) for value in dataset.times]
    time_index = int(np.argmin(time_offsets))
    depths = np.asarray(observation["depth_m"], dtype=np.float64)
    observed_temperature = np.asarray(observation["temperature"], dtype=np.float64)
    observed_salinity = np.asarray(observation["salinity"], dtype=np.float64)
    if len(dataset.depths_m) <= 4:
        evaluation_depths = dataset.depths_m[(dataset.depths_m >= depths.min()) & (dataset.depths_m <= depths.max())]
    else:
        evaluation_depths = depths[(depths >= dataset.depths_m[0]) & (depths <= dataset.depths_m[-1])]
    observed_temperature_at_model = np.interp(evaluation_depths, depths, observed_temperature)
    observed_salinity_at_model = np.interp(evaluation_depths, depths, observed_salinity)
    model_temperature = np.array([
        sample_field(dataset.temperature, dataset, time_index, float(depth), summary.latitude, summary.longitude)
        for depth in evaluation_depths
    ])
    model_salinity = np.array([
        sample_field(dataset.salinity, dataset, time_index, float(depth), summary.latitude, summary.longitude)
        for depth in evaluation_depths
    ])
    accepted_mask = np.isfinite(model_temperature) & np.isfinite(model_salinity) & np.isfinite(observed_temperature_at_model) & np.isfinite(observed_salinity_at_model)
    accepted = int(np.count_nonzero(accepted_mask))

    def series(series_depths: np.ndarray, values: np.ndarray, units: str, quantity: str) -> ProfileSeries:
        return ProfileSeries(depth_m=series_depths.tolist(), values=[float(value) if np.isfinite(value) else None for value in values], units=units, quantity=quantity)

    nearest_latitude = float(dataset.latitudes[np.argmin(np.abs(dataset.latitudes - summary.latitude))])
    nearest_longitude = float(dataset.longitudes[np.argmin(np.abs(dataset.longitudes - summary.longitude))])
    independence_status = (
        "synthetic known-answer comparison; not independent validation"
        if dataset.summary.origin_kind.value == "synthetic"
        else "Copernicus GLO12 may assimilate this or related in-situ data; agreement is not independent validation"
    )

    return ProfileComparison(
        observation=summary, model_time=dataset.times[time_index], distance_km=haversine_km(summary.latitude, summary.longitude, nearest_latitude, nearest_longitude),
        time_offset_hours=time_offsets[time_index] / 3600, accepted_samples=accepted,
        rejected_samples=len(evaluation_depths) - accepted,
        independence_status=independence_status,
        observed_temperature=series(depths, observed_temperature, "°C", "potential temperature"),
        model_temperature=series(evaluation_depths, model_temperature, "°C", "potential temperature"),
        temperature_residual=series(evaluation_depths, model_temperature - observed_temperature_at_model, "°C", "model minus observation"),
        observed_salinity=series(depths, observed_salinity, "PSS-78", "practical salinity"),
        model_salinity=series(evaluation_depths, model_salinity, "PSS-78", "practical salinity"),
        salinity_residual=series(evaluation_depths, model_salinity - observed_salinity_at_model, "PSS-78", "model minus observation"),
    )


def nearest_time_index(times: list[datetime], value: datetime) -> int:
    return int(np.argmin([abs((candidate - value).total_seconds()) for candidate in times]))
