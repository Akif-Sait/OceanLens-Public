from __future__ import annotations

import json
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path

import numpy as np
import xarray as xr
from scipy.ndimage import distance_transform_edt


STATIC_FEATURE_NAMES = (
    "bathymetry_log_depth",
    "bathymetry_slope",
    "coast_distance_log",
    "bathymetry_ocean_mask",
)
PROJECT_ROOT = Path(__file__).resolve().parents[2]
DEFAULT_BATHYMETRY_PATH = PROJECT_ROOT / "data" / "bathymetry" / "gebco_2025_indian_ocean.nc"


@dataclass(frozen=True)
class BathymetryGrid:
    latitudes: np.ndarray
    longitudes: np.ndarray
    elevation_m: np.ndarray
    source_doi: str
    checksum: str | None

    def elevation_at(self, latitude: float, longitude: float) -> float | None:
        if latitude < self.latitudes[0] or latitude > self.latitudes[-1] or longitude < self.longitudes[0] or longitude > self.longitudes[-1]:
            return None
        latitude_index = int(np.clip(np.searchsorted(self.latitudes, latitude), 1, len(self.latitudes) - 1))
        longitude_index = int(np.clip(np.searchsorted(self.longitudes, longitude), 1, len(self.longitudes) - 1))
        south = latitude_index - 1
        west = longitude_index - 1
        latitude_weight = (latitude - self.latitudes[south]) / (self.latitudes[latitude_index] - self.latitudes[south])
        longitude_weight = (longitude - self.longitudes[west]) / (self.longitudes[longitude_index] - self.longitudes[west])
        southwest = float(self.elevation_m[south, west])
        southeast = float(self.elevation_m[south, longitude_index])
        northwest = float(self.elevation_m[latitude_index, west])
        northeast = float(self.elevation_m[latitude_index, longitude_index])
        south_value = southwest * (1 - longitude_weight) + southeast * longitude_weight
        north_value = northwest * (1 - longitude_weight) + northeast * longitude_weight
        return south_value * (1 - latitude_weight) + north_value * latitude_weight

    def supports_water_column(self, depth_m: float, latitude: float, longitude: float) -> bool | None:
        elevation = self.elevation_at(latitude, longitude)
        if elevation is None:
            return None
        return elevation < 0 and depth_m <= -elevation


@lru_cache(maxsize=1)
def get_bathymetry_grid(path: Path = DEFAULT_BATHYMETRY_PATH) -> BathymetryGrid | None:
    if not path.is_file():
        return None
    with xr.open_dataset(path, decode_cf=True, mask_and_scale=True) as dataset:
        latitudes = dataset["lat"].values.astype(np.float64)
        longitudes = dataset["lon"].values.astype(np.float64)
        elevation = dataset["elevation"].values.astype(np.float32)
        source_doi = str(dataset.attrs.get("source_doi", "https://doi.org/10.5285/37c52e96-24ea-67ce-e063-7086abc05f29"))
    manifest_path = path.with_suffix(".manifest.json")
    checksum = None
    if manifest_path.is_file():
        checksum = json.loads(manifest_path.read_text(encoding="utf-8")).get("sha256")
    return BathymetryGrid(latitudes, longitudes, elevation, source_doi, checksum)


def derive_bathymetry_features(
    source_path: Path,
    target_latitudes: np.ndarray,
    target_longitudes: np.ndarray,
) -> xr.Dataset:
    with xr.open_dataset(source_path, decode_cf=True, mask_and_scale=True) as source:
        elevation = source["elevation"].rename({"lat": "latitude", "lon": "longitude"})
        sampled = elevation.interp(
            latitude=xr.DataArray(target_latitudes, dims="latitude"),
            longitude=xr.DataArray(target_longitudes, dims="longitude"),
            method="linear",
        ).load()
        source_doi = source.attrs.get("source_doi")
    elevation_values = sampled.values.astype(np.float32)
    ocean_mask = np.isfinite(elevation_values) & (elevation_values < 0)
    depth_m = np.where(ocean_mask, -elevation_values, 0).astype(np.float32)
    latitude_step_m = abs(float(np.mean(np.diff(target_latitudes)))) * 111_320
    mean_latitude = float(np.mean(target_latitudes))
    longitude_step_m = abs(float(np.mean(np.diff(target_longitudes)))) * 111_320 * np.cos(np.deg2rad(mean_latitude))
    north_gradient, east_gradient = np.gradient(depth_m, latitude_step_m, longitude_step_m)
    slope = np.hypot(north_gradient, east_gradient).astype(np.float32)
    coast_distance_km = distance_transform_edt(
        ocean_mask,
        sampling=(latitude_step_m / 1_000, longitude_step_m / 1_000),
    ).astype(np.float32)
    maximum_depth = max(float(np.nanmax(depth_m)), 1.0)
    maximum_distance = max(float(np.nanmax(coast_distance_km)), 1.0)
    return xr.Dataset(
        data_vars={
            "bathymetry_elevation_m": (("latitude", "longitude"), elevation_values),
            "bathymetry_depth_m": (("latitude", "longitude"), depth_m),
            "bathymetry_log_depth": (("latitude", "longitude"), np.log1p(depth_m) / np.log1p(maximum_depth)),
            "bathymetry_slope": (("latitude", "longitude"), np.clip(slope, 0, 1)),
            "coast_distance_km": (("latitude", "longitude"), coast_distance_km),
            "coast_distance_log": (("latitude", "longitude"), np.log1p(coast_distance_km) / np.log1p(maximum_distance)),
            "bathymetry_ocean_mask": (("latitude", "longitude"), ocean_mask.astype(np.float32)),
        },
        coords={"latitude": target_latitudes, "longitude": target_longitudes},
        attrs={
            "bathymetry_source": "GEBCO_2025 Grid",
            "bathymetry_source_doi": source_doi or "https://doi.org/10.5285/37c52e96-24ea-67ce-e063-7086abc05f29",
            "bathymetry_constraint": "Elevation below zero is treated as ocean; reef habitat is not inferred",
        },
    )
