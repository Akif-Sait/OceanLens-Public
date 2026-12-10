from __future__ import annotations

import hashlib
import io
import json
from dataclasses import replace
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

import netCDF4
import numpy as np
import xarray as xr
from scipy.interpolate import RegularGridInterpolator
from scipy.ndimage import map_coordinates

from oceanlens.disaster import run_flood_plume_screening
from oceanlens.ingest import load_cf_regular_grid
from oceanlens.models import DisasterSimulationRequest, OriginKind
from scripts.validate_harvey_case import BUOY_FILES, DISCHARGE, ROOT, SOURCE, START, END, hydrograph, load_buoy_salinity


HYCOM = "https://tds.hycom.org/thredds/dodsC/GOMb0.04/reanalysis/2017/3z"
OUTPUT = ROOT / "data/validation/harvey_2017_current_forcing_plume_test.json"
LATITUDE_SLICE = slice(242, 358, 2)
LONGITUDE_SLICE = slice(25, 153, 2)
DEPTH_INDEX = 1
DEPTH_M = 2.0


def sha256(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def load_hycom_days() -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray, list[dict[str, object]]]:
    chunks = []
    sources = []
    archive = None
    try:
        for day_offset in range((END - START).days + 1):
            day = START + timedelta(days=day_offset)
            cached = OUTPUT.parent / f"hycom_gomb004_harvey_{day.isoformat()}_surface.npz"
            if not cached.is_file():
                if archive is None:
                    archive = netCDF4.Dataset(HYCOM)
                first_index = (day - date(2017, 1, 1)).days * 24
                time_slice = slice(first_index, first_index + 24)
                source_times = np.asarray(archive.variables["MT"][time_slice])
                expected_times = (day - date(1900, 12, 31)).days + np.arange(24) / 24
                if not np.allclose(source_times, expected_times, atol=0.001, rtol=0):
                    raise ValueError(f"HYCOM time axis disagrees with {day}")
                if not np.isclose(float(archive.variables["Depth"][DEPTH_INDEX]), DEPTH_M):
                    raise ValueError("HYCOM selected depth is not 2 m")
                latitudes = np.asarray(archive.variables["Latitude"][LATITUDE_SLICE], dtype=np.float32)
                longitudes = np.asarray(archive.variables["Longitude"][LONGITUDE_SLICE], dtype=np.float32)
                eastward = np.ma.filled(archive.variables["u"][time_slice, DEPTH_INDEX, LATITUDE_SLICE, LONGITUDE_SLICE], np.nan).astype(np.float32)
                northward = np.ma.filled(archive.variables["v"][time_slice, DEPTH_INDEX, LATITUDE_SLICE, LONGITUDE_SLICE], np.nan).astype(np.float32)
                if eastward.shape != (24, len(latitudes), len(longitudes)) or northward.shape != eastward.shape:
                    raise ValueError(f"HYCOM returned an incomplete regional field on {day}")
                buffer = io.BytesIO()
                np.savez_compressed(buffer, latitudes=latitudes, longitudes=longitudes, eastward=eastward, northward=northward, source_times=source_times)
                cached.write_bytes(buffer.getvalue())
            with np.load(cached) as chunk:
                latitudes = chunk["latitudes"].copy()
                longitudes = chunk["longitudes"].copy()
                eastward = chunk["eastward"].copy()
                northward = chunk["northward"].copy()
                source_times = chunk["source_times"].copy()
            eastward[~np.isfinite(eastward) | (np.abs(eastward) > 10)] = np.nan
            northward[~np.isfinite(northward) | (np.abs(northward) > 10)] = np.nan
            expected_shape = (24, len(latitudes), len(longitudes))
            if eastward.shape != expected_shape or northward.shape != expected_shape or not np.all(np.diff(latitudes) > 0) or not np.all(np.diff(longitudes) > 0):
                raise ValueError(f"HYCOM regional cache is incomplete or unordered on {day}")
            expected_times = (day - date(1900, 12, 31)).days + np.arange(24) / 24
            if not np.allclose(source_times, expected_times, atol=0.001, rtol=0):
                raise ValueError(f"Cached HYCOM time axis disagrees with {day}")
            if chunks and (not np.array_equal(latitudes, chunks[0][0]) or not np.array_equal(longitudes, chunks[0][1])):
                raise ValueError("HYCOM regional coordinates changed between days")
            chunks.append((latitudes, longitudes, eastward, northward))
            sources.append({"day": day.isoformat(), "url": HYCOM, "time_indices": [int((day - date(2017, 1, 1)).days * 24), int((day - date(2017, 1, 1)).days * 24 + 23)], "sha256": sha256(cached)})
            print(f"HYCOM regional cache: {day}", flush=True)
    finally:
        if archive is not None:
            archive.close()
    return chunks[0][0], chunks[0][1], np.concatenate([chunk[2] for chunk in chunks]), np.concatenate([chunk[3] for chunk in chunks]), sources


def regrid_hours(values: np.ndarray, source_latitudes: np.ndarray, source_longitudes: np.ndarray, target_latitudes: np.ndarray, target_longitudes: np.ndarray) -> np.ndarray:
    longitude_grid, latitude_grid = np.meshgrid(target_longitudes, target_latitudes)
    points = np.stack((latitude_grid.ravel(), longitude_grid.ravel()), axis=1)
    return np.stack([
        RegularGridInterpolator((source_latitudes, source_longitudes), frame, bounds_error=False, fill_value=np.nan)(points).reshape(latitude_grid.shape)
        for frame in values
    ]).astype(np.float32)


def sampled_buoy_change(result, record: dict[str, object], control_pss: float) -> tuple[np.ndarray, np.ndarray]:
    fields = result.manifest["plume_fields"]
    frames = np.asarray([[np.nan if value is None else value for value in frame["salinity_pss"]] for frame in fields["frames"]], dtype=np.float32)
    frames = frames.reshape(len(fields["frames"]), fields["height"], fields["width"])
    bounds = fields["bounds"]
    latitude = float(record["latitude"])
    longitude = float(record["longitude"])
    row = (latitude - bounds["south"]) / (bounds["north"] - bounds["south"]) * fields["height"] - 0.5
    column = (longitude - bounds["west"]) / (bounds["east"] - bounds["west"]) * fields["width"] - 0.5
    origin = datetime.combine(START, datetime.min.time(), tzinfo=timezone.utc)
    elapsed_hours = np.asarray([(instant - origin).total_seconds() / 3_600 for instant, _ in record["hourly"]])
    predicted = map_coordinates(frames, [elapsed_hours, np.full_like(elapsed_hours, row), np.full_like(elapsed_hours, column)], order=1, mode="constant", cval=np.nan, prefilter=False)
    return predicted - control_pss, np.asarray([value - record["pre_event_median_pss"] for _, value in record["hourly"]])


def main() -> None:
    OUTPUT.parent.mkdir(parents=True, exist_ok=True)
    for path in (SOURCE, DISCHARGE, *BUOY_FILES):
        if not path.is_file():
            raise FileNotFoundError(path)
    source_latitudes, source_longitudes, hycom_eastward, hycom_northward, hycom_sources = load_hycom_days()
    original = load_cf_regular_grid(SOURCE, dataset_id="harvey-comparison-source", title="Harvey current-source experiment", source_url=HYCOM, license_text="Research sources", origin_kind=OriginKind.REANALYSIS)
    hourly_times = [datetime.combine(START, datetime.min.time(), tzinfo=timezone.utc) + timedelta(hours=index) for index in range(len(hycom_eastward))]
    with xr.open_dataset(SOURCE) as source:
        baseline_index = next(index for index, instant in enumerate(original.times) if instant.date() == START) - 1
        temperature = source.thetao.isel(time=baseline_index).interp(depth=DEPTH_M).values.astype(np.float32)
        salinity = source.so.isel(time=baseline_index).interp(depth=DEPTH_M).values.astype(np.float32)
        hour_coordinates = xr.DataArray(np.asarray([instant.replace(tzinfo=None) for instant in hourly_times], dtype="datetime64[ns]"), dims="hour")
        copernicus_eastward = source.uo.interp(depth=DEPTH_M).interp(time=hour_coordinates).values.astype(np.float32)
        copernicus_northward = source.vo.interp(depth=DEPTH_M).interp(time=hour_coordinates).values.astype(np.float32)
        buoy_records = load_buoy_salinity(BUOY_FILES)
        control = {station: float(source.so.isel(time=baseline_index).interp(depth=DEPTH_M, latitude=float(record["latitude"]), longitude=float(record["longitude"])).item()) for station, record in buoy_records.items()}
    hycom_eastward = regrid_hours(hycom_eastward, source_latitudes, source_longitudes, original.latitudes, original.longitudes)
    hycom_northward = regrid_hours(hycom_northward, source_latitudes, source_longitudes, original.latitudes, original.longitudes)
    common_wet = np.isfinite(temperature) & np.isfinite(salinity)
    for field in (copernicus_eastward, copernicus_northward, hycom_eastward, hycom_northward):
        common_wet &= np.isfinite(field).all(axis=0)
    if not np.any(common_wet):
        raise ValueError("The two products have no common wet cells over the event")
    temperature = np.where(common_wet, temperature, np.nan)
    salinity = np.where(common_wet, salinity, np.nan)
    grid_shape = (len(hourly_times), 1, len(original.latitudes), len(original.longitudes))
    temperature_frames = np.broadcast_to(temperature, grid_shape).copy()
    salinity_frames = np.broadcast_to(salinity, grid_shape).copy()
    knots, _ = hydrograph(json.loads(DISCHARGE.read_text(encoding="utf-8")))
    experiments = {}
    scout_bounds = {}
    validation_points = {station: (float(record["latitude"]), float(record["longitude"]), DEPTH_M) for station, record in buoy_records.items()}
    for label, eastward, northward in (("copernicus_daily", copernicus_eastward, copernicus_northward), ("hycom_hourly", hycom_eastward, hycom_northward)):
        checksum = hashlib.sha256(np.ascontiguousarray(np.stack((eastward, northward))).tobytes()).hexdigest()
        summary = original.summary.model_copy(update={"id": f"harvey-{label}-2m", "times": hourly_times, "depth_range_m": (DEPTH_M, DEPTH_M), "checksum": checksum, "source_name": label})
        dataset = replace(original, summary=summary, depths_m=np.asarray([DEPTH_M], dtype=np.float32), times=hourly_times, temperature=temperature_frames, salinity=salinity_frames, eastward_velocity=np.where(common_wet, eastward, np.nan)[:, None], northward_velocity=np.where(common_wet, northward, np.nan)[:, None], wet_mask=common_wet[None], observations=[])
        request = DisasterSimulationRequest(dataset_id=summary.id, release_latitude=28.88, release_longitude=-95.20, release_time_index=0, discharge_schedule=knots, flood_duration_hours=240, scenario_duration_hours=240, river_temperature_c=float(temperature[np.argmin(abs(original.latitudes - 28.88)), np.argmin(abs(original.longitudes + 95.20))]), river_salinity_pss=0.2, release_radius_m=8_000, horizontal_diffusivity_m2_s=25, mixing_depth_m=10, particle_count=100, displayed_particle_limit=100)
        simulation = run_flood_plume_screening(dataset, request, validation_points=validation_points)
        scout_bounds[label] = simulation.manifest["plume_fields"]["bounds"]
        experiments[label] = (dataset, request, checksum)
    common_bounds = {
        "south": min(bounds["south"] for bounds in scout_bounds.values()),
        "north": max(bounds["north"] for bounds in scout_bounds.values()),
        "west": min(bounds["west"] for bounds in scout_bounds.values()),
        "east": max(bounds["east"] for bounds in scout_bounds.values()),
    }
    results = {}
    for label, (dataset, request, checksum) in experiments.items():
        simulation = run_flood_plume_screening(dataset, request, validation_points=validation_points, analysis_bounds=common_bounds)
        results[label] = {"runtime_ms": simulation.runtime_ms, "source_checksum": checksum, "wet_cells": int(common_wet.sum()), "plume_bounds": simulation.manifest["plume_fields"]["bounds"], "buoys": {}}
        for station, record in buoy_records.items():
            predicted_change, observed_change = sampled_buoy_change(simulation, record, control[station])
            results[label]["buoys"][station] = {"predicted_change": predicted_change.tolist(), "observed_change": observed_change.tolist()}
        print(f"{label}: {simulation.runtime_ms / 1000:.1f} seconds", flush=True)
    for station in buoy_records:
        first = np.asarray(results["copernicus_daily"]["buoys"][station]["predicted_change"])
        second = np.asarray(results["hycom_hourly"]["buoys"][station]["predicted_change"])
        observed = np.asarray(results["copernicus_daily"]["buoys"][station]["observed_change"])
        common = np.isfinite(first) & np.isfinite(second) & np.isfinite(observed)
        for label, predictions in (("copernicus_daily", first), ("hycom_hourly", second)):
            results[label]["buoys"][station] = {"paired_hours": int(common.sum()), "change_mae_pss": float(np.mean(np.abs(predictions[common] - observed[common]))) if common.any() else None, "largest_modeled_freshening_pss": float(-np.min(predictions[common])) if common.any() else None}
        print(f"{station}: {common.sum()} common salinity hours; Copernicus {results['copernicus_daily']['buoys'][station]['change_mae_pss']}; HYCOM {results['hycom_hourly']['buoys'][station]['change_mae_pss']}", flush=True)
    report = {
        "case": "Harvey 2017, fixed single-Brazos release, 2 m surface-only prescribed-current swap",
        "window_utc": [hourly_times[0].isoformat(), hourly_times[-1].isoformat()],
        "hycom_source": {"endpoint": HYCOM, "lat_indices": [LATITUDE_SLICE.start, LATITUDE_SLICE.stop, LATITUDE_SLICE.step], "lon_indices": [LONGITUDE_SLICE.start, LONGITUDE_SLICE.stop, LONGITUDE_SLICE.step], "depth_index": DEPTH_INDEX, "daily_cache": hycom_sources},
        "copernicus_sha256": sha256(SOURCE),
        "usgs_sha256": sha256(DISCHARGE),
        "gcoos_sha256": {path.name: sha256(path) for path in BUOY_FILES},
        "common_grid": {"latitude_cells": len(original.latitudes), "longitude_cells": len(original.longitudes), "common_wet_cells": int(common_wet.sum()), "depth_m": DEPTH_M, "plume_bounds": common_bounds, "source_scout_bounds": scout_bounds},
        "results": results,
        "limitations": [
            "Exploratory retrospective current-source swap; neither field is an operational forecast and HYCOM may assimilate verifying observations.",
            "Both branches use the same frozen 24 August Copernicus temperature/salinity, 2 m single-layer tracer, release, diffusivity, common wet mask and fixed 96 by 96 plume rectangle. This is not the previously reported 18-depth Harvey run.",
            "The USGS Rosharon gauge is upstream, not a routed coastal hydrograph. Other rivers, rainfall, tides and storm mixing are absent.",
            "HYCOM is coarsened to approximately 0.08 degree and bilinearly regridded to the Copernicus grid; missing source corners remain unsupported.",
            "Buoy salinity is withheld from both experiments. Small paired samples from one event do not establish global or predictive skill.",
        ],
    }
    OUTPUT.write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
    print(OUTPUT)


if __name__ == "__main__":
    main()
