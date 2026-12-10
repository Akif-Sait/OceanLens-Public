from __future__ import annotations

import asyncio
import csv
import io
import json
import math
from dataclasses import asdict, dataclass
from datetime import datetime, timedelta, timezone
from pathlib import Path

import httpx
import numpy as np

from .fixture import OceanDataset
from .models import ObservationSummary
from .science import sample_horizontal


OSMC_DATASET_URL = "https://osmc.noaa.gov/erddap/tabledap/OSMC_30day"
PROJECT_ROOT = Path(__file__).resolve().parents[2]
CACHE_DIRECTORY = PROJECT_ROOT / "data" / "cache" / "osmc"
SCALAR_RADIUS_KM = 220.0
CURRENT_RADIUS_KM = 280.0


@dataclass(frozen=True)
class ObservationRecord:
    platform_code: str
    platform_type: str
    observed_at: datetime
    latitude: float
    longitude: float
    depth_m: float
    sst: float | None = None
    sss: float | None = None
    temperature: float | None = None
    salinity: float | None = None
    eastward_velocity: float | None = None
    northward_velocity: float | None = None


@dataclass(frozen=True)
class CorrectionResult:
    values: np.ndarray
    confidence: np.ndarray
    used_observations: int
    rejected_observations: int
    radius_km: float
    measurement_method: str


_memory_cache: dict[str, list[ObservationRecord]] = {}
_cache_lock = asyncio.Lock()


def _safe_float(value: str | None) -> float | None:
    try:
        number = float(value or "")
    except ValueError:
        return None
    return number if math.isfinite(number) else None


def _cache_key(dataset: OceanDataset, valid_time: datetime) -> str:
    west, east = dataset.summary.longitude_range
    south, north = dataset.summary.latitude_range
    return f"{valid_time:%Y%m%dT%H}_{west:.2f}_{east:.2f}_{south:.2f}_{north:.2f}".replace("-", "m").replace(".", "p")


def _serialize(records: list[ObservationRecord]) -> list[dict[str, object]]:
    payload = []
    for record in records:
        item = asdict(record)
        item["observed_at"] = record.observed_at.isoformat()
        payload.append(item)
    return payload


def _deserialize(payload: list[dict[str, object]]) -> list[ObservationRecord]:
    records = []
    for item in payload:
        values = dict(item)
        values["observed_at"] = datetime.fromisoformat(str(values["observed_at"]))
        records.append(ObservationRecord(**values))
    return records


def _parse_records(csv_text: str) -> list[ObservationRecord]:
    records = []
    for row in csv.DictReader(io.StringIO(csv_text)):
        try:
            observed_at = datetime.fromisoformat(row["time"].replace("Z", "+00:00")).astimezone(timezone.utc)
        except (KeyError, ValueError):
            continue
        latitude = _safe_float(row.get("latitude"))
        longitude = _safe_float(row.get("longitude"))
        if latitude is None or longitude is None:
            continue
        records.append(ObservationRecord(
            platform_code=(row.get("platform_code") or "unknown").strip(),
            platform_type=(row.get("platform_type") or "unknown").strip(),
            observed_at=observed_at,
            latitude=latitude,
            longitude=longitude,
            depth_m=_safe_float(row.get("observation_depth")) or 0.0,
            sst=_safe_float(row.get("sst")),
            sss=_safe_float(row.get("sss")),
            temperature=_safe_float(row.get("ztmp")),
            salinity=_safe_float(row.get("zsal")),
            eastward_velocity=_safe_float(row.get("uo")),
            northward_velocity=_safe_float(row.get("vo")),
        ))
    return records


async def get_observation_records(dataset: OceanDataset, valid_time: datetime) -> list[ObservationRecord]:
    valid_time = valid_time.astimezone(timezone.utc)
    key = _cache_key(dataset, valid_time)
    if key in _memory_cache:
        return _memory_cache[key]
    async with _cache_lock:
        if key in _memory_cache:
            return _memory_cache[key]
        cache_path = CACHE_DIRECTORY / f"{key}.json"
        if cache_path.is_file():
            records = _deserialize(json.loads(cache_path.read_text(encoding="utf-8")))
            _memory_cache[key] = records
            return records
        start = valid_time - timedelta(hours=18)
        end = valid_time + timedelta(hours=18)
        west, east = dataset.summary.longitude_range
        south, north = dataset.summary.latitude_range
        variables = "platform_code,platform_type,time,latitude,longitude,observation_depth,sst,sss,ztmp,zsal,uo,vo"
        constraints = (
            f"&time>={start.isoformat().replace('+00:00', 'Z')}"
            f"&time<={end.isoformat().replace('+00:00', 'Z')}"
            f"&latitude>={south}&latitude<={north}&longitude>={west}&longitude<={east}"
        )
        async with httpx.AsyncClient(timeout=httpx.Timeout(120.0), headers={"User-Agent": "OceanLens/0.1"}) as client:
            response = await client.get(f"{OSMC_DATASET_URL}.csv?{variables}{constraints}")
            response.raise_for_status()
        records = _parse_records(response.text)
        CACHE_DIRECTORY.mkdir(parents=True, exist_ok=True)
        cache_path.write_text(json.dumps(_serialize(records), separators=(",", ":")), encoding="utf-8")
        _memory_cache[key] = records
        return records


def _closest_platform_values(
    dataset: OceanDataset,
    records: list[ObservationRecord],
    valid_time: datetime,
    depth_index: int,
    variable: str,
) -> tuple[list[tuple[ObservationRecord, float]], int]:
    target_depth = float(dataset.depths_m[depth_index])
    candidates: dict[str, tuple[float, float, ObservationRecord, float]] = {}
    rejected = 0
    for record in records:
        if variable == "temperature":
            value = record.sst if target_depth <= 10 and record.sst is not None else record.temperature
            valid_range = (-2.5, 40.0)
        elif variable == "salinity":
            value = record.sss if target_depth <= 10 and record.sss is not None else record.salinity
            valid_range = (0.0, 45.0)
        else:
            raise ValueError(variable)
        if value is None or not valid_range[0] <= value <= valid_range[1]:
            continue
        depth_difference = abs(record.depth_m - target_depth)
        depth_tolerance = 12.0 if target_depth <= 10 else max(25.0, target_depth * 0.15)
        if depth_difference > depth_tolerance:
            continue
        time_difference = abs((record.observed_at - valid_time).total_seconds())
        candidate = (depth_difference, time_difference, record, value)
        existing = candidates.get(record.platform_code)
        if existing is None or candidate[:2] < existing[:2]:
            candidates[record.platform_code] = candidate
    return [(candidate[2], candidate[3]) for candidate in candidates.values()], rejected


def build_observation_profiles(
    dataset: OceanDataset,
    records: list[ObservationRecord],
    valid_time: datetime,
    maximum_profiles: int = 24,
    maximum_levels: int = 240,
) -> list[dict[str, object]]:
    grouped: dict[tuple[str, datetime], list[ObservationRecord]] = {}
    for record in records:
        if record.temperature is None or record.salinity is None:
            continue
        if not (-2.5 <= record.temperature <= 40 and 0 <= record.salinity <= 45):
            continue
        grouped.setdefault((record.platform_code, record.observed_at), []).append(record)

    latest_by_platform: dict[str, tuple[float, dict[str, object]]] = {}
    for (platform_code, observed_at), profile_records in grouped.items():
        levels = {round(record.depth_m, 3): (float(record.temperature), float(record.salinity)) for record in profile_records}
        if len(levels) < 4:
            continue
        ordered = sorted(levels.items())
        if len(ordered) > maximum_levels:
            indices = np.linspace(0, len(ordered) - 1, maximum_levels, dtype=int)
            ordered = [ordered[index] for index in np.unique(indices)]
        depths = np.asarray([item[0] for item in ordered], dtype=np.float32)
        temperatures = np.asarray([item[1][0] for item in ordered], dtype=np.float32)
        salinities = np.asarray([item[1][1] for item in ordered], dtype=np.float32)
        representative = profile_records[0]
        platform_type = "argo" if "FLOAT" in representative.platform_type.upper() else "glider" if "GLIDER" in representative.platform_type.upper() else "ctd"
        summary = ObservationSummary(
            id=f"osmc-{platform_code}-{observed_at:%Y%m%dT%H%M}",
            platform_type=platform_type,
            latitude=float(np.median([record.latitude for record in profile_records])),
            longitude=float(np.median([record.longitude for record in profile_records])),
            observed_at=observed_at,
            max_depth_m=float(depths[-1]),
            data_mode="near-real-time",
            qc_status="OceanLens physical-range screening; upstream QC flags are not reproduced by this OSMC feed",
            source_name="NOAA OSMC 30-day realtime observations",
            source_url=f"{OSMC_DATASET_URL}.html?platform_code=%22{platform_code}%22",
        )
        profile = {"summary": summary, "depth_m": depths, "temperature": temperatures, "salinity": salinities}
        time_offset = abs((observed_at - valid_time).total_seconds())
        existing = latest_by_platform.get(platform_code)
        if existing is None or time_offset < existing[0]:
            latest_by_platform[platform_code] = (time_offset, profile)
    ordered_profiles = sorted(
        latest_by_platform.values(),
        key=lambda item: (
            item[1]["summary"].platform_type != "argo",
            -sum(item[1]["depth_m"][0] <= depth <= item[1]["depth_m"][-1] for depth in dataset.depths_m),
            item[0],
            -item[1]["summary"].max_depth_m,
        ),
    )
    return [item[1] for item in ordered_profiles[:maximum_profiles]]


def _drifter_velocities(records: list[ObservationRecord], valid_time: datetime) -> list[tuple[ObservationRecord, float, float]]:
    tracks: dict[str, dict[datetime, ObservationRecord]] = {}
    for record in records:
        if "DRIFTING BUOY" not in record.platform_type.upper():
            continue
        tracks.setdefault(record.platform_code, {})[record.observed_at] = record
    velocities = []
    for track in tracks.values():
        ordered = sorted(track.values(), key=lambda item: item.observed_at)
        best: tuple[float, ObservationRecord, float, float] | None = None
        for first, second in zip(ordered, ordered[1:]):
            elapsed = (second.observed_at - first.observed_at).total_seconds()
            if elapsed < 1_800 or elapsed > 43_200:
                continue
            middle_latitude = (first.latitude + second.latitude) / 2
            east_m = (second.longitude - first.longitude) * 111_320 * math.cos(math.radians(middle_latitude))
            north_m = (second.latitude - first.latitude) * 111_320
            eastward = east_m / elapsed
            northward = north_m / elapsed
            if math.hypot(eastward, northward) > 3.0:
                continue
            middle_time = first.observed_at + (second.observed_at - first.observed_at) / 2
            midpoint = ObservationRecord(
                platform_code=first.platform_code,
                platform_type=first.platform_type,
                observed_at=middle_time,
                latitude=middle_latitude,
                longitude=(first.longitude + second.longitude) / 2,
                depth_m=0,
            )
            candidate = (abs((middle_time - valid_time).total_seconds()), midpoint, eastward, northward)
            if best is None or candidate[0] < best[0]:
                best = candidate
        if best:
            velocities.append((best[1], best[2], best[3]))
    return velocities


def _closest_current_values(records: list[ObservationRecord], valid_time: datetime, target_depth: float) -> list[tuple[ObservationRecord, float, float]]:
    candidates: dict[str, tuple[float, float, ObservationRecord, float, float]] = {}
    for record in records:
        if record.eastward_velocity is None or record.northward_velocity is None:
            continue
        if math.hypot(record.eastward_velocity, record.northward_velocity) > 3.0:
            continue
        depth_difference = abs(record.depth_m - target_depth)
        depth_tolerance = 12.0 if target_depth <= 10 else max(25.0, target_depth * 0.15)
        if depth_difference > depth_tolerance:
            continue
        time_difference = abs((record.observed_at - valid_time).total_seconds())
        candidate = (depth_difference, time_difference, record, record.eastward_velocity, record.northward_velocity)
        existing = candidates.get(record.platform_code)
        if existing is None or candidate[:2] < existing[:2]:
            candidates[record.platform_code] = candidate
    output = [(candidate[2], candidate[3], candidate[4]) for candidate in candidates.values()]
    if target_depth <= 10:
        direct_platforms = {item[0].platform_code for item in output}
        output.extend(item for item in _drifter_velocities(records, valid_time) if item[0].platform_code not in direct_platforms)
    return output


def _apply_innovations(
    dataset: OceanDataset,
    base_values: np.ndarray,
    innovations: list[tuple[ObservationRecord, float]],
    valid_time: datetime,
    radius_km: float,
) -> tuple[np.ndarray, np.ndarray]:
    numerator = np.zeros_like(base_values, dtype=np.float64)
    denominator = np.zeros_like(base_values, dtype=np.float64)
    latitude_grid, longitude_grid = np.meshgrid(dataset.latitudes, dataset.longitudes, indexing="ij")
    for record, innovation in innovations:
        north_km = (latitude_grid - record.latitude) * 111.32
        east_km = (longitude_grid - record.longitude) * 111.32 * np.cos(np.deg2rad(record.latitude))
        distance_squared = north_km * north_km + east_km * east_km
        temporal_weight = math.exp(-0.5 * ((record.observed_at - valid_time).total_seconds() / 43_200) ** 2)
        weight = np.exp(-0.5 * distance_squared / (radius_km * radius_km)) * temporal_weight
        weight[distance_squared > (radius_km * 3) ** 2] = 0
        numerator += weight * innovation
        denominator += weight
    corrected = base_values.astype(np.float64).copy()
    supported = (denominator >= 0.05) & np.isfinite(base_values)
    corrected[supported] += numerator[supported] / denominator[supported]
    confidence = np.where(supported, 1 - np.exp(-denominator), 0)
    return corrected.astype(np.float32), confidence.astype(np.float32)


def correct_scalar(
    dataset: OceanDataset,
    records: list[ObservationRecord],
    time_index: int,
    depth_index: int,
    variable: str,
) -> CorrectionResult:
    field = dataset.temperature if variable == "temperature" else dataset.salinity
    base_values = field[time_index, depth_index]
    selected, rejected = _closest_platform_values(dataset, records, dataset.times[time_index], depth_index, variable)
    innovation_cap = 5.0
    innovations = []
    for record, observed in selected:
        modelled = sample_horizontal(field, dataset, time_index, depth_index, record.latitude, record.longitude)
        if not math.isfinite(modelled) or abs(observed - modelled) > innovation_cap:
            rejected += 1
            continue
        innovations.append((record, observed - modelled))
    corrected, confidence = _apply_innovations(dataset, base_values, innovations, dataset.times[time_index], SCALAR_RADIUS_KM)
    return CorrectionResult(corrected, confidence, len(innovations), rejected, SCALAR_RADIUS_KM, "Gaussian local residual correction from nearest-in-time OSMC observations per platform")


def correct_currents(
    dataset: OceanDataset,
    records: list[ObservationRecord],
    time_index: int,
    depth_index: int,
) -> tuple[CorrectionResult, CorrectionResult]:
    valid_time = dataset.times[time_index]
    selected = _closest_current_values(records, valid_time, float(dataset.depths_m[depth_index]))
    east_innovations = []
    north_innovations = []
    rejected = 0
    for record, observed_east, observed_north in selected:
        modelled_east = sample_horizontal(dataset.eastward_velocity, dataset, time_index, depth_index, record.latitude, record.longitude)
        modelled_north = sample_horizontal(dataset.northward_velocity, dataset, time_index, depth_index, record.latitude, record.longitude)
        if not math.isfinite(modelled_east) or not math.isfinite(modelled_north) or math.hypot(observed_east - modelled_east, observed_north - modelled_north) > 1.5:
            rejected += 1
            continue
        east_innovations.append((record, observed_east - modelled_east))
        north_innovations.append((record, observed_north - modelled_north))
    corrected_east, confidence = _apply_innovations(dataset, dataset.eastward_velocity[time_index, depth_index], east_innovations, valid_time, CURRENT_RADIUS_KM)
    corrected_north, _ = _apply_innovations(dataset, dataset.northward_velocity[time_index, depth_index], north_innovations, valid_time, CURRENT_RADIUS_KM)
    method = "OSMC direct velocity plus drifting-buoy displacement residual correction; drifter estimates include windage"
    east_result = CorrectionResult(corrected_east, confidence, len(east_innovations), rejected, CURRENT_RADIUS_KM, method)
    north_result = CorrectionResult(corrected_north, confidence, len(north_innovations), rejected, CURRENT_RADIUS_KM, method)
    return east_result, north_result


def correction_summary(result: CorrectionResult, requested: bool = True) -> dict[str, object]:
    return {
        "requested": requested,
        "applied": result.used_observations > 0,
        "source_name": "NOAA OSMC 30-day realtime observations",
        "source_url": OSMC_DATASET_URL,
        "used_observations": result.used_observations,
        "rejected_observations": result.rejected_observations,
        "radius_km": result.radius_km,
        "maximum_confidence": float(np.nanmax(result.confidence)),
        "method": result.measurement_method,
        "warning": "Local statistical correction, not guaranteed truth or a replacement for operational data assimilation.",
    }
