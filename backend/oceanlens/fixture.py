from __future__ import annotations

import hashlib
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone

import numpy as np

from .models import DatasetSummary, ObservationSummary, OriginKind, VariableMetadata


@dataclass(frozen=True)
class OceanDataset:
    summary: DatasetSummary
    longitudes: np.ndarray
    latitudes: np.ndarray
    depths_m: np.ndarray
    times: list[datetime]
    temperature: np.ndarray
    salinity: np.ndarray
    eastward_velocity: np.ndarray
    northward_velocity: np.ndarray
    wet_mask: np.ndarray
    observations: list[dict[str, object]]


def _checksum(*arrays: np.ndarray) -> str:
    digest = hashlib.sha256()
    for array in arrays:
        digest.update(np.ascontiguousarray(array).tobytes())
    return digest.hexdigest()


def build_fixture() -> OceanDataset:
    longitudes = np.linspace(65.0, 90.0, 64, dtype=np.float32)
    latitudes = np.linspace(-5.0, 20.0, 48, dtype=np.float32)
    depths = np.geomspace(1.0, 4500.0, 24, dtype=np.float32)
    times = [datetime(2024, 6, 1, tzinfo=timezone.utc) + timedelta(days=index) for index in range(8)]

    time_grid, depth_grid, lat_grid, lon_grid = np.meshgrid(
        np.arange(len(times), dtype=np.float32), depths, latitudes, longitudes, indexing="ij"
    )
    x = (lon_grid - 77.5) / 12.5
    y = (lat_grid - 7.5) / 12.5
    radius2 = x * x + y * y
    phase = time_grid * (2 * np.pi / len(times))

    temperature = (
        28.5 - 24.5 * (1 - np.exp(-depth_grid / 650.0))
        + 2.8 * np.exp(-3.5 * radius2) * np.cos(phase)
        - 1.1 * y
    ).astype(np.float32)
    salinity = (
        34.5 + 0.75 * (77.5 - lon_grid) / 12.5
        + 0.35 * (1 - np.exp(-depth_grid / 900.0))
        + 0.22 * np.exp(-4 * radius2) * np.sin(phase)
    ).astype(np.float32)

    angular_speed = 1.8e-6 * np.exp(-2.8 * radius2) * np.exp(-depth_grid / 1200.0)
    metres_per_lon_degree = 111_320.0 * np.cos(np.deg2rad(lat_grid))
    eastward = (-angular_speed * (lat_grid - 7.5) * 111_320.0 + 0.18 * np.cos(phase)).astype(np.float32)
    northward = (angular_speed * (lon_grid - 77.5) * metres_per_lon_degree + 0.04 * np.sin(phase)).astype(np.float32)

    lon2, lat2 = np.meshgrid(longitudes, latitudes)
    india = (lat2 >= 8) & (lat2 <= 20) & (lon2 >= 74 + 0.20 * (20 - lat2)) & (lon2 <= 82 + 0.34 * (lat2 - 8))
    sri_lanka = (((lon2 - 80.7) / 0.9) ** 2 + ((lat2 - 7.6) / 1.8) ** 2) <= 1
    land = india | sri_lanka
    wet_mask = np.broadcast_to(~land, (len(depths), len(latitudes), len(longitudes))).copy()
    deep_limit = 4600 - 1300 * np.exp(-((lon2 - 76) ** 2 + (lat2 - 9) ** 2) / 18)
    wet_mask &= depths[:, None, None] <= deep_limit[None, :, :]

    for field in (temperature, salinity, eastward, northward):
        field[:, ~wet_mask] = np.nan

    observation_depths = np.array([10, 50, 100, 200, 350, 500, 750, 1000, 1500, 2000], dtype=np.float32)
    observations: list[dict[str, object]] = []
    for index, (latitude, longitude) in enumerate(((6.2, 86.5), (8.2, 72.2), (2.5, 82.0))):
        temp = 28.2 - 24 * (1 - np.exp(-observation_depths / 640)) + 0.15 * np.sin(index + observation_depths / 170)
        sal = 34.55 + 0.35 * (1 - np.exp(-observation_depths / 850)) + 0.04 * np.cos(index + observation_depths / 210)
        observations.append({
            "summary": ObservationSummary(
                id=f"demo-argo-{index + 1:02d}", platform_type="argo", latitude=latitude,
                longitude=longitude, observed_at=times[3] + timedelta(hours=index * 3),
                max_depth_m=float(observation_depths[-1]), data_mode="synthetic",
                qc_status="known-answer fixture", source_name="OceanLens deterministic fixture",
            ),
            "depth_m": observation_depths,
            "temperature": temp.astype(np.float32),
            "salinity": sal.astype(np.float32),
        })

    checksum = _checksum(temperature, salinity, eastward, northward, wet_mask)
    summary = DatasetSummary(
        id="fixture-indian-ocean-v1", title="Indian Ocean analytical fixture",
        origin_kind=OriginKind.SYNTHETIC, source_name="OceanLens deterministic fixture",
        license="Project test fixture", checksum=checksum,
        retrieved_at=datetime(2024, 6, 1, tzinfo=timezone.utc),
        longitude_range=(65, 90), latitude_range=(-5, 20), depth_range_m=(1, 4500), times=times,
        variables=[
            VariableMetadata(id="temperature", label="Potential temperature", quantity="sea_water_potential_temperature", units="°C", valid_min=-2, valid_max=35, palette="thermal"),
            VariableMetadata(id="salinity", label="Practical salinity", quantity="sea_water_practical_salinity", units="PSS-78", valid_min=0, valid_max=42, palette="haline"),
            VariableMetadata(id="speed", label="Current speed", quantity="sea_water_speed", units="m s-1", valid_min=0, valid_max=3, palette="viridis"),
        ],
        synthetic_warning="Generated analytical data for software verification; not an ocean observation or forecast.",
    )
    return OceanDataset(summary, longitudes, latitudes, depths, times, temperature, salinity, eastward, northward, wet_mask, observations)

