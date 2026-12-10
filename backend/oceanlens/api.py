from __future__ import annotations

import base64
import io
import json
from dataclasses import replace
from datetime import datetime, timedelta, timezone
from functools import lru_cache
from pathlib import Path

import numpy as np
from fastapi import FastAPI, HTTPException, Query, Response
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from starlette.concurrency import run_in_threadpool
from starlette.middleware.gzip import GZipMiddleware

from .assimilation import build_observation_profiles, correction_summary, correct_currents, correct_scalar, get_observation_records
from .bathymetry import get_bathymetry_grid
from .instruments import get_instrument_catalog, get_ndbc_history
from .models import (
    DatasetSummary,
    DisasterSimulationRequest,
    InstrumentCatalog,
    InstrumentHistory,
    ObservationSummary,
    ProfileComparison,
    SimulationRequest,
    SimulationResult,
)
from .disaster import run_flood_plume_screening
from .flow_display import encode_flow_grid
from .hourly_forecast import build_hourly_forecast, forecast_summary, latest_past_origin
from .science import compare_profile
from .simulation import _resolve_release_point, run_simulation
from .store import get_dataset, get_fixture, list_dataset_summaries
from .source_windows import DownloadDisabledError, DownloadCapacityError, start_window, window_status


app = FastAPI(title="OceanLens API", version="1.0.0")
MODEL_MANIFEST_PATH = Path(__file__).resolve().parents[2] / "data" / "models" / "ocean-residual-pilot" / "ocean_residual_pilot.manifest.json"
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173", "http://127.0.0.1:5173"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)
app.add_middleware(GZipMiddleware, minimum_size=1_000, compresslevel=5)


def _resolve_display_time(dataset, time_index: int, time_offset_hours: float | None):
    if time_offset_hours is None or len(dataset.times) == 1:
        if time_index >= len(dataset.times):
            raise HTTPException(status_code=422, detail="time index outside dataset support")
        return time_index, time_index, 0.0, dataset.times[time_index]
    target = dataset.times[0] + timedelta(hours=time_offset_hours)
    if target < dataset.times[0] or target > dataset.times[-1]:
        raise HTTPException(status_code=422, detail="requested time outside dataset support")
    timestamps = np.asarray([instant.timestamp() for instant in dataset.times], dtype=np.float64)
    upper = int(np.searchsorted(timestamps, target.timestamp(), side="right"))
    if upper == 0:
        return 0, 0, 0.0, target
    if upper >= len(dataset.times):
        last = len(dataset.times) - 1
        return last, last, 0.0, target
    lower = upper - 1
    interval = (dataset.times[upper] - dataset.times[lower]).total_seconds()
    weight = (target - dataset.times[lower]).total_seconds() / interval if interval > 0 else 0.0
    return lower, upper, float(weight), target


def _supports_local_correction(dataset) -> bool:
    return not dataset.summary.id.startswith("window-") and dataset.longitudes.size * dataset.latitudes.size <= 1_000_000 and dataset.summary.id not in {
        "copernicus-glo12-indian-hourly-surface",
        "copernicus-glo12-godavari-water-column-6h",
        "copernicus-glo12-global-hourly-overview",
    }


def _observation_reference_time(dataset):
    if dataset.summary.origin_kind.value != "forecast":
        return dataset.times[-1]
    past = [instant for instant in dataset.times if instant <= datetime.now(timezone.utc)]
    if not past:
        raise ValueError("forecast source has no past frame for observation comparison")
    return past[-1]


def _interpolate_time_field(values: np.ndarray, lower: int, upper: int, weight: float) -> np.ndarray:
    if lower == upper or weight == 0:
        return values[lower]
    first = values[lower]
    second = values[upper]
    output = first * (1 - weight) + second * weight
    output[~np.isfinite(first) | ~np.isfinite(second)] = np.nan
    return output


@app.get("/api/v1/health")
def health() -> dict[str, object]:
    compute: dict[str, object] = {"cpu": True, "cuda": False, "resolved_device": "cpu", "gpu_name": None}
    try:
        import torch

        cuda = getattr(torch, "cuda", None)
        if cuda is not None and cuda.is_available():
            compute.update(cuda=True, resolved_device="cuda", gpu_name=cuda.get_device_name(0), torch_version=torch.__version__, cuda_runtime=torch.version.cuda)
    except ImportError:
        pass
    return {"status": "ok", "api_version": "1.0.0", "compute": compute}


@app.get("/api/v1/datasets", response_model=list[DatasetSummary])
def datasets() -> list[DatasetSummary]:
    return list_dataset_summaries()


class SourceWindowRequest(BaseModel):
    region: str
    start: datetime
    end: datetime


@app.post("/api/v1/source-windows")
async def create_source_window(request: SourceWindowRequest) -> dict[str, str]:
    try:
        return await run_in_threadpool(start_window, request.region, request.start, request.end)
    except DownloadDisabledError as error:
        raise HTTPException(status_code=403, detail=str(error)) from error
    except DownloadCapacityError as error:
        raise HTTPException(status_code=429, detail=str(error)) from error
    except ValueError as error:
        raise HTTPException(status_code=422, detail=str(error)) from error


@app.get("/api/v1/source-windows/{dataset_id}")
def source_window_status(dataset_id: str) -> dict[str, str]:
    try:
        return window_status(dataset_id)
    except ValueError as error:
        raise HTTPException(status_code=422, detail=str(error)) from error


@lru_cache(maxsize=64)
def _display_range(dataset_id: str, variable: str, depth_index: int) -> dict[str, object]:
    dataset = get_dataset(dataset_id)
    if depth_index >= len(dataset.depths_m):
        raise HTTPException(status_code=422, detail="depth index outside dataset support")
    latitude_stride = max(1, int(np.ceil(len(dataset.latitudes) / 512)))
    longitude_stride = max(1, int(np.ceil(len(dataset.longitudes) / 512)))
    if variable == "speed":
        eastward = dataset.eastward_velocity[:, depth_index, ::latitude_stride, ::longitude_stride]
        northward = dataset.northward_velocity[:, depth_index, ::latitude_stride, ::longitude_stride]
        samples = np.hypot(eastward, northward)
    else:
        source = dataset.temperature if variable == "temperature" else dataset.salinity
        samples = source[:, depth_index, ::latitude_stride, ::longitude_stride]
    finite = samples[np.isfinite(samples)]
    if not finite.size:
        raise HTTPException(status_code=422, detail="no wet cells at this depth")
    lower, upper = np.percentile(finite, [1, 99])
    if upper <= lower:
        upper = lower + 1
    return {"minimum": float(lower), "maximum": float(upper), "depth_m": float(dataset.depths_m[depth_index]), "method": "1st–99th percentile across all local source times; regular spatial sample"}


@app.get("/api/v1/datasets/{dataset_id}/display-range")
async def display_range(dataset_id: str, variable: str = Query("temperature", pattern="^(temperature|salinity|speed)$"), depth_index: int = Query(0, ge=0)) -> dict[str, object]:
    try:
        return await run_in_threadpool(_display_range, dataset_id, variable, depth_index)
    except KeyError as error:
        raise HTTPException(status_code=404, detail="dataset not found") from error


@app.get("/api/v1/model-runs/latest")
def latest_model_run() -> dict[str, object]:
    if not MODEL_MANIFEST_PATH.is_file():
        raise HTTPException(status_code=404, detail="no model run manifest exists")
    return json.loads(MODEL_MANIFEST_PATH.read_text(encoding="utf-8"))


@lru_cache(maxsize=4)
def _hourly_forecast(source_checksum: str, origin_index: int):
    dataset = get_dataset("copernicus-glo12-indian-hourly-surface")
    if dataset.summary.checksum != source_checksum:
        raise ValueError("source file changed during forecast preparation")
    return build_hourly_forecast(dataset, origin_index)


def _forecast_for_origin(origin_index: int | None):
    dataset = get_dataset("copernicus-glo12-indian-hourly-surface")
    latest_index = latest_past_origin(dataset)
    chosen_index = latest_index if origin_index is None else origin_index
    if chosen_index > latest_index:
        raise ValueError("forecast training cannot use a future source frame")
    return dataset, _hourly_forecast(dataset.summary.checksum, chosen_index)


@app.get("/api/v1/forecast/next-day")
async def next_day_forecast() -> dict[str, object]:
    try:
        dataset, prediction = await run_in_threadpool(_forecast_for_origin, None)
        return await run_in_threadpool(forecast_summary, prediction, dataset)
    except (KeyError, ValueError) as error:
        raise HTTPException(status_code=422, detail=str(error)) from error


@app.get("/api/v1/forecast/next-day/field")
async def next_day_field(
    origin_index: int = Query(..., ge=0),
    lead_hours: int = Query(..., ge=1, le=24),
    variable: str = Query("temperature", pattern="^(temperature|salinity|speed)$"),
) -> dict[str, object]:
    try:
        dataset, prediction = await run_in_threadpool(_forecast_for_origin, origin_index)
    except (KeyError, ValueError) as error:
        raise HTTPException(status_code=422, detail=str(error)) from error
    frame = prediction.frames[lead_hours - 1]
    values = {"temperature": frame[0], "salinity": frame[1], "speed": np.hypot(frame[2], frame[3])}[variable]
    finite = values[np.isfinite(values)]
    lower, upper = np.percentile(finite, [1, 99])
    scale = float((upper - lower) / 254) or 1.0
    quantized = np.zeros(values.shape, dtype=np.uint8)
    valid = np.isfinite(values)
    quantized[valid] = np.clip(np.rint((values[valid] - lower) / scale) + 1, 1, 255).astype(np.uint8)
    metadata = next(item for item in dataset.summary.variables if item.id == variable)
    valid_time = prediction.origin_time + timedelta(hours=lead_hours)
    return {
        "dataset_id": dataset.summary.id,
        "origin_kind": "forecast",
        "variable": metadata,
        "time": valid_time.isoformat(),
        "shape": [1, *values.shape],
        "lower": float(lower),
        "scale": scale,
        "invalid_value": 0,
        "values_base64": base64.b64encode(quantized.tobytes()).decode("ascii"),
        "longitudes": dataset.longitudes.tolist(),
        "latitudes": dataset.latitudes.tolist(),
        "depths_m": [float(dataset.depths_m[0])],
        "checksum": dataset.summary.checksum,
        "forecast_method": "past-only autoregressive tendency and source-current advection",
        "lead_hours": lead_hours,
    }


@app.get("/api/v1/forecast/next-day/flow-grid")
async def next_day_flow_grid(origin_index: int = Query(..., ge=0), lead_hours: int = Query(..., ge=1, le=24)) -> dict[str, object]:
    try:
        dataset, prediction = await run_in_threadpool(_forecast_for_origin, origin_index)
    except (KeyError, ValueError) as error:
        raise HTTPException(status_code=422, detail=str(error)) from error
    eastward, northward = prediction.frames[lead_hours - 1][2:]
    payload = await run_in_threadpool(encode_flow_grid, dataset.longitudes, dataset.latitudes, eastward, northward, dataset.wet_mask[0])
    return {**payload, "dataset_id": dataset.summary.id, "time": (prediction.origin_time + timedelta(hours=lead_hours)).isoformat(), "depth_m": float(dataset.depths_m[0]), "correction_status": "experimental autoregressive current forecast; not independently validated"}


@app.get("/api/v1/validation-evidence")
def validation_evidence() -> dict[str, object]:
    documentation = Path(__file__).resolve().parents[2] / "docs"
    validation = Path(__file__).resolve().parents[2] / "data" / "validation"
    reports = {}
    for name, relative in (("profiles", "OPERATIONAL_PROFILE_EVALUATION.json"), ("forecast", "forecast_cases/results.json")):
        path = documentation / relative
        reports[name] = json.loads(path.read_text(encoding="utf-8")) if path.is_file() else None
    drifters = {}
    for mode in ("surface", "drogue"):
        path = validation / f"drifter_transport_20260923_20260926_{mode}.json"
        if path.is_file():
            report = json.loads(path.read_text(encoding="utf-8"))
            drifters[mode] = {key: report[key] for key in ("observed_window", "observation_source", "source_dataset", "source_checksum", "track_eligibility", "metrics_by_lead_hours", "prior_mobile_metrics_by_lead_hours", "cross_fitted_error_radius", "excluded", "limitations") if key in report}
    historical_cases = {}
    for mode in ("surface", "drogue"):
        case_path = validation / f"gdp_qc_equatorial_indian_case_20250601_20250604_{mode}.json"
        if case_path.is_file():
            historical_cases[mode] = json.loads(case_path.read_text(encoding="utf-8"))
    satellite_path = validation / "smap_indian_20260921_20260924_comparison.json"
    harvey_path = validation / "harvey_brazos_2017_plume_hindcast.json"
    harvey_input_path = validation / "harvey_brazos_2017_input_sensitivity.json"
    harvey_river_path = validation / "harvey_2017_river_input_audit.json"
    harvey_currents_path = validation / "harvey_2017_current_validation.json"
    harvey_hycom_path = validation / "harvey_2017_hycom_current_comparison.json"
    harvey_current_swap_path = validation / "harvey_2017_current_forcing_plume_test.json"
    harvey_source_salinity_path = validation / "harvey_2017_source_salinity_diagnostic.json"
    harvey_dynamic_ambient_path = validation / "harvey_2017_dynamic_ambient_plume_test.json"
    return {
        **reports,
        "drifters": drifters,
        "historical_cases": historical_cases,
        "satellite_salinity": json.loads(satellite_path.read_text(encoding="utf-8")) if satellite_path.is_file() else None,
        "harvey_plume": json.loads(harvey_path.read_text(encoding="utf-8")) if harvey_path.is_file() else None,
        "harvey_input_sensitivity": json.loads(harvey_input_path.read_text(encoding="utf-8")) if harvey_input_path.is_file() else None,
        "harvey_river_inputs": json.loads(harvey_river_path.read_text(encoding="utf-8")) if harvey_river_path.is_file() else None,
        "harvey_currents": json.loads(harvey_currents_path.read_text(encoding="utf-8")) if harvey_currents_path.is_file() else None,
        "harvey_hycom": json.loads(harvey_hycom_path.read_text(encoding="utf-8")) if harvey_hycom_path.is_file() else None,
        "harvey_current_swap": json.loads(harvey_current_swap_path.read_text(encoding="utf-8")) if harvey_current_swap_path.is_file() else None,
        "harvey_source_salinity": json.loads(harvey_source_salinity_path.read_text(encoding="utf-8")) if harvey_source_salinity_path.is_file() else None,
        "harvey_dynamic_ambient": json.loads(harvey_dynamic_ambient_path.read_text(encoding="utf-8")) if harvey_dynamic_ambient_path.is_file() else None,
        "unvalidated": ["Operational oil-spill and rescue-object trajectories", "Disaster temperature/salinity footprint", "Flood-induced current changes", "Bathymetry accuracy at an individual reef or shore", "Body dynamics"],
        "scope": "Historical evidence reports. Profile agreement and model validation-tail diagnostics do not establish accuracy for the selected flood scenario.",
    }


@app.get("/api/v1/datasets/{dataset_id}", response_model=DatasetSummary)
def dataset_metadata(dataset_id: str) -> DatasetSummary:
    try:
        return get_dataset(dataset_id).summary
    except KeyError as error:
        raise HTTPException(status_code=404, detail="dataset not found") from error


@app.get("/api/v1/datasets/{dataset_id}/release-support")
async def release_support(
    dataset_id: str,
    latitude: float = Query(..., ge=-90, le=90),
    longitude: float = Query(..., ge=-180, le=180),
    time_index: int = Query(0, ge=0),
    depth_m: float | None = Query(None, ge=0),
) -> dict[str, object]:
    try:
        dataset = await run_in_threadpool(get_dataset, dataset_id)
    except KeyError as error:
        raise HTTPException(status_code=404, detail="dataset not found") from error
    if time_index >= len(dataset.times):
        raise HTTPException(status_code=422, detail="time index outside dataset support")
    if depth_m is not None and depth_m > float(dataset.depths_m[-1]) + 0.001:
        raise HTTPException(status_code=422, detail="requested depth exceeds source support")
    resolved_depth_m = float(np.clip(depth_m if depth_m is not None else dataset.depths_m[0], dataset.depths_m[0], dataset.depths_m[-1]))
    try:
        resolved_latitude, resolved_longitude, distance_km = await run_in_threadpool(
            lambda: _resolve_release_point(dataset, time_index, resolved_depth_m, latitude, longitude, get_bathymetry_grid())
        )
    except ValueError as error:
        return {"supported": False, "reason": str(error), "requested_release": {"latitude": latitude, "longitude": longitude}, "source_depth_m": resolved_depth_m, "source_time": dataset.times[time_index].isoformat(), "source_checksum": dataset.summary.checksum}
    return {
        "supported": True,
        "requested_release": {"latitude": latitude, "longitude": longitude},
        "resolved_release": {"latitude": resolved_latitude, "longitude": resolved_longitude},
        "snap_distance_km": distance_km,
        "source_depth_m": resolved_depth_m,
        "source_time": dataset.times[time_index].isoformat(),
        "source_checksum": dataset.summary.checksum,
        "warning": "Grid and bathymetry support, not verified outlet geometry or local forecast accuracy.",
    }


@app.get("/api/v1/datasets/{dataset_id}/field")
def field(
    dataset_id: str,
    variable: str = Query("temperature", pattern="^(temperature|salinity|speed)$"),
    time_index: int = Query(3, ge=0),
) -> Response:
    try:
        dataset = get_dataset(dataset_id)
    except KeyError as error:
        raise HTTPException(status_code=404, detail="dataset not found") from error
    if time_index >= len(dataset.times):
        raise HTTPException(status_code=422, detail="time index outside dataset support")
    values = {
        "temperature": dataset.temperature,
        "salinity": dataset.salinity,
        "speed": np.hypot(dataset.eastward_velocity, dataset.northward_velocity),
    }[variable][time_index]
    finite = values[np.isfinite(values)]
    lower, upper = np.percentile(finite, [1, 99])
    scale = float((upper - lower) / 254) or 1
    quantized = np.zeros(values.shape, dtype=np.uint8)
    valid = np.isfinite(values)
    quantized[valid] = np.clip(np.rint((values[valid] - lower) / scale) + 1, 1, 255).astype(np.uint8)
    buffer = io.BytesIO()
    np.savez_compressed(
        buffer, values=quantized, longitudes=dataset.longitudes, latitudes=dataset.latitudes,
        depths_m=dataset.depths_m, lower=np.float32(lower), scale=np.float32(scale),
    )
    return Response(
        content=buffer.getvalue(), media_type="application/x-npz",
        headers={"X-OceanLens-Shape": ",".join(map(str, values.shape)), "X-OceanLens-Mask": "0=invalid", "X-OceanLens-Origin": dataset.summary.origin_kind.value},
    )


@app.get("/api/v1/datasets/{dataset_id}/field-json")
async def field_json(
    dataset_id: str,
    variable: str = Query("temperature", pattern="^(temperature|salinity|speed)$"),
    time_index: int = Query(3, ge=0),
    time_offset_hours: float | None = Query(None, ge=0),
    observation_corrected: bool = False,
) -> dict[str, object]:
    try:
        dataset = await run_in_threadpool(get_dataset, dataset_id)
    except KeyError as error:
        raise HTTPException(status_code=404, detail="dataset not found") from error
    lower_time, upper_time, time_weight, target_time = _resolve_display_time(dataset, time_index, time_offset_hours)
    correction: dict[str, object] = {
        "requested": observation_corrected,
        "applied": False,
        "source_name": "NOAA OSMC 30-day realtime observations",
        "used_observations": 0,
        "warning": "Operational Copernicus analysis shown without an additional local correction.",
    }
    if observation_corrected and _supports_local_correction(dataset) and dataset.summary.origin_kind.value != "synthetic" and time_weight == 0:
        try:
            records = await get_observation_records(dataset, dataset.times[lower_time])
            corrected_layers = []
            summaries = []
            for depth_index in range(len(dataset.depths_m)):
                if variable in {"temperature", "salinity"}:
                    result = await run_in_threadpool(correct_scalar, dataset, records, lower_time, depth_index, variable)
                    corrected_layers.append(result.values)
                    summaries.append(result)
                else:
                    east, north = await run_in_threadpool(correct_currents, dataset, records, lower_time, depth_index)
                    corrected_layers.append(np.hypot(east.values, north.values))
                    summaries.append(east)
            values = np.stack(corrected_layers)
            correction = correction_summary(summaries[0])
            correction["used_observations"] = sum(result.used_observations for result in summaries)
            correction["rejected_observations"] = sum(result.rejected_observations for result in summaries)
            correction["maximum_confidence"] = max(float(np.nanmax(result.confidence)) for result in summaries)
        except Exception as error:
            values = {
                "temperature": dataset.temperature,
                "salinity": dataset.salinity,
                "speed": np.hypot(dataset.eastward_velocity, dataset.northward_velocity),
            }[variable][lower_time]
            correction["warning"] = f"Observation correction unavailable; unmodified analysis returned ({type(error).__name__})."
    else:
        values = _interpolate_time_field({
            "temperature": dataset.temperature,
            "salinity": dataset.salinity,
            "speed": np.hypot(dataset.eastward_velocity, dataset.northward_velocity),
        }[variable], lower_time, upper_time, time_weight)
        if observation_corrected and not _supports_local_correction(dataset):
            correction["warning"] = "This source is shown without experimental local correction; sparse or future observations cannot justify a complete residual field."
        elif observation_corrected and time_weight > 0:
            correction["warning"] = "Hourly field is linearly interpolated between source analyses; local observation correction is only evaluated at exact source times."
    finite = values[np.isfinite(values)]
    lower, upper = np.percentile(finite, [1, 99])
    scale = float((upper - lower) / 254) or 1
    quantized = np.zeros(values.shape, dtype=np.uint8)
    valid = np.isfinite(values)
    quantized[valid] = np.clip(np.rint((values[valid] - lower) / scale) + 1, 1, 255).astype(np.uint8)
    metadata = next(item for item in dataset.summary.variables if item.id == variable)
    return {
        "dataset_id": dataset.summary.id,
        "origin_kind": dataset.summary.origin_kind,
        "synthetic_warning": dataset.summary.synthetic_warning,
        "variable": metadata,
        "time": target_time,
        "time_interpolation": {"lower_index": lower_time, "upper_index": upper_time, "weight": time_weight, "method": "linear between source analyses" if time_weight else "exact source analysis"},
        "shape": list(values.shape),
        "lower": float(lower),
        "scale": scale,
        "invalid_value": 0,
        "values_base64": base64.b64encode(quantized.tobytes()).decode("ascii"),
        "longitudes": dataset.longitudes.tolist(),
        "latitudes": dataset.latitudes.tolist(),
        "depths_m": dataset.depths_m.tolist(),
        "checksum": dataset.summary.checksum,
        "observation_correction": correction,
    }


@app.get("/api/v1/observations", response_model=list[ObservationSummary])
async def observations(dataset_id: str = "fixture-indian-ocean-v1") -> list[ObservationSummary]:
    try:
        dataset = get_dataset(dataset_id)
    except KeyError as error:
        raise HTTPException(status_code=404, detail="dataset not found") from error
    if dataset.summary.origin_kind.value == "synthetic":
        return [item["summary"] for item in dataset.observations]
    try:
        reference_time = _observation_reference_time(dataset)
        records = await get_observation_records(dataset, reference_time)
        return [item["summary"] for item in build_observation_profiles(dataset, records, reference_time)]
    except Exception as error:
        raise HTTPException(status_code=503, detail=f"operational profiles unavailable ({type(error).__name__})") from error


@app.get("/api/v1/instruments", response_model=InstrumentCatalog)
async def instruments(force_refresh: bool = False) -> InstrumentCatalog:
    try:
        return await get_instrument_catalog(force_refresh=force_refresh)
    except Exception as error:
        raise HTTPException(status_code=503, detail="instrument sources are unavailable and no cache exists") from error


@app.get("/api/v1/instruments/{instrument_id}/history", response_model=InstrumentHistory)
async def instrument_history(instrument_id: str, hours: int = Query(24, ge=1, le=168)) -> InstrumentHistory:
    if not instrument_id.lower().startswith("ndbc:"):
        raise HTTPException(status_code=422, detail="history is not yet exposed by this instrument source")
    try:
        return await get_ndbc_history(instrument_id, hours=hours)
    except ValueError as error:
        raise HTTPException(status_code=422, detail=str(error)) from error


@app.get("/api/v1/datasets/{dataset_id}/vectors")
async def vectors(
    dataset_id: str,
    time_index: int = Query(3, ge=0),
    time_offset_hours: float | None = Query(None, ge=0),
    depth_m: float = Query(1, ge=0),
    density: int = Query(72, ge=18, le=108),
    observation_corrected: bool = False,
) -> list[dict[str, float]]:
    try:
        dataset = await run_in_threadpool(get_dataset, dataset_id)
    except KeyError as error:
        raise HTTPException(status_code=404, detail="dataset not found") from error
    lower_time, upper_time, time_weight, _ = _resolve_display_time(dataset, time_index, time_offset_hours)
    depth_index = int(np.argmin(np.abs(dataset.depths_m - depth_m)))
    eastward = _interpolate_time_field(dataset.eastward_velocity[:, depth_index], lower_time, upper_time, time_weight)
    northward = _interpolate_time_field(dataset.northward_velocity[:, depth_index], lower_time, upper_time, time_weight)
    confidence = np.zeros_like(eastward, dtype=np.float32)
    if observation_corrected and _supports_local_correction(dataset) and dataset.summary.origin_kind.value != "synthetic" and time_weight == 0:
        try:
            records = await get_observation_records(dataset, dataset.times[lower_time])
            corrected_east, corrected_north = await run_in_threadpool(correct_currents, dataset, records, lower_time, depth_index)
            eastward = corrected_east.values
            northward = corrected_north.values
            confidence = corrected_east.confidence
        except Exception:
            pass
    output: list[dict[str, float]] = []
    latitude_stride = max(1, int(np.ceil(len(dataset.latitudes) / density)))
    longitude_stride = max(1, int(np.ceil(len(dataset.longitudes) / density)))
    for latitude_index in range(latitude_stride // 2, len(dataset.latitudes), latitude_stride):
        for longitude_index in range(longitude_stride // 2, len(dataset.longitudes), longitude_stride):
            u = float(eastward[latitude_index, longitude_index])
            v = float(northward[latitude_index, longitude_index])
            if np.isfinite(u) and np.isfinite(v):
                output.append({"latitude": float(dataset.latitudes[latitude_index]), "longitude": float(dataset.longitudes[longitude_index]), "u": u, "v": v, "speed": float(np.hypot(u, v)), "observation_confidence": float(confidence[latitude_index, longitude_index])})
    return output


@app.get("/api/v1/datasets/{dataset_id}/flow-grid")
async def flow_grid(
    dataset_id: str,
    time_index: int = Query(0, ge=0),
    time_offset_hours: float | None = Query(None, ge=0),
    depth_m: float = Query(0, ge=0),
    observation_corrected: bool = False,
) -> dict[str, object]:
    try:
        dataset = await run_in_threadpool(get_dataset, dataset_id)
    except KeyError as error:
        raise HTTPException(status_code=404, detail="dataset not found") from error
    lower_time, upper_time, time_weight, target_time = _resolve_display_time(dataset, time_index, time_offset_hours)
    depth_index = int(np.argmin(np.abs(dataset.depths_m - depth_m)))
    eastward = _interpolate_time_field(dataset.eastward_velocity[:, depth_index], lower_time, upper_time, time_weight)
    northward = _interpolate_time_field(dataset.northward_velocity[:, depth_index], lower_time, upper_time, time_weight)
    correction_status = "not requested"
    if observation_corrected and _supports_local_correction(dataset) and dataset.summary.origin_kind.value != "synthetic" and time_weight == 0:
        try:
            records = await get_observation_records(dataset, dataset.times[lower_time])
            corrected_east, corrected_north = await run_in_threadpool(correct_currents, dataset, records, lower_time, depth_index)
            eastward, northward = corrected_east.values, corrected_north.values
            correction_status = "local correction evaluated; not independently validated"
        except Exception:
            correction_status = "unavailable; uncorrected source used"
    payload = await run_in_threadpool(encode_flow_grid, dataset.longitudes, dataset.latitudes, eastward, northward, dataset.wet_mask[depth_index])
    if observation_corrected and not _supports_local_correction(dataset):
        correction_status = "uncorrected source; experimental local correction not applied"
    elif observation_corrected and time_weight > 0:
        correction_status = "hourly interpolation between source analyses; local correction not evaluated between frames"
    return {**payload, "dataset_id": dataset_id, "time": target_time.isoformat(), "depth_m": float(dataset.depths_m[depth_index]), "correction_status": correction_status, "time_interpolation": {"lower_index": lower_time, "upper_index": upper_time, "weight": time_weight}}


@app.get("/api/v1/observations/{observation_id}/comparison", response_model=ProfileComparison)
async def comparison(observation_id: str, dataset_id: str = "fixture-indian-ocean-v1") -> ProfileComparison:
    try:
        dataset = get_dataset(dataset_id)
    except KeyError as error:
        raise HTTPException(status_code=404, detail="dataset not found") from error
    try:
        if dataset.summary.origin_kind.value == "synthetic":
            return compare_profile(dataset, observation_id)
        reference_time = _observation_reference_time(dataset)
        records = await get_observation_records(dataset, reference_time)
        profiles = build_observation_profiles(dataset, records, reference_time)
        return compare_profile(dataset, observation_id, profiles)
    except KeyError as error:
        raise HTTPException(status_code=404, detail="observation not found") from error


@app.post("/api/v1/simulations", response_model=SimulationResult)
async def simulate(request: SimulationRequest) -> SimulationResult:
    try:
        dataset = get_dataset(request.dataset_id)
        working_dataset = dataset
        correction: dict[str, object] = {
            "requested": request.observation_corrected,
            "applied": False,
            "source_name": "NOAA OSMC 30-day realtime observations",
            "used_observations": 0,
            "warning": "Base source currents used without an additional local correction." if _supports_local_correction(dataset) else "Local observation correction is unsupported for this source; base currents used.",
        }
        release_confidence_field = None
        if request.observation_corrected and dataset.summary.origin_kind.value != "synthetic" and _supports_local_correction(dataset):
            try:
                records = await get_observation_records(dataset, dataset.times[request.release_time_index])
                eastward_velocity = dataset.eastward_velocity.copy()
                northward_velocity = dataset.northward_velocity.copy()
                used_observations = 0
                rejected_observations = 0
                maximum_confidence = 0.0
                release_confidence = 0.0
                release_depth_index = int(np.argmin(np.abs(dataset.depths_m - request.depth_m)))
                release_latitude_index = int(np.argmin(np.abs(dataset.latitudes - request.release_latitude)))
                release_longitude_index = int(np.argmin(np.abs(dataset.longitudes - request.release_longitude)))
                for depth_index in range(len(dataset.depths_m)):
                    eastward, northward = correct_currents(dataset, records, request.release_time_index, depth_index)
                    eastward_velocity[request.release_time_index, depth_index] = eastward.values
                    northward_velocity[request.release_time_index, depth_index] = northward.values
                    used_observations += eastward.used_observations
                    rejected_observations += eastward.rejected_observations
                    maximum_confidence = max(maximum_confidence, float(np.nanmax(eastward.confidence)))
                    if depth_index == release_depth_index:
                        release_confidence_field = eastward.confidence
                        release_confidence = float(eastward.confidence[release_latitude_index, release_longitude_index])
                working_dataset = replace(dataset, eastward_velocity=eastward_velocity, northward_velocity=northward_velocity)
                correction = {
                    "requested": True,
                    "applied": used_observations > 0,
                    "source_name": "NOAA OSMC 30-day realtime observations",
                    "used_observations": used_observations,
                    "rejected_observations": rejected_observations,
                    "maximum_confidence": maximum_confidence,
                    "release_confidence": release_confidence,
                    "warning": "Local residual correction with bounded support; not calibrated forecast accuracy.",
                }
            except Exception as error:
                correction["warning"] = f"Observation correction unavailable; base currents used ({type(error).__name__})."
        result = await run_in_threadpool(run_simulation, working_dataset, request)
        if release_confidence_field is not None:
            resolved_release = result.manifest.get("resolved_release", {})
            resolved_latitude = float(resolved_release.get("latitude", request.release_latitude))
            resolved_longitude = float(resolved_release.get("longitude", request.release_longitude))
            resolved_latitude_index = int(np.argmin(np.abs(dataset.latitudes - resolved_latitude)))
            resolved_longitude_index = int(np.argmin(np.abs(dataset.longitudes - resolved_longitude)))
            correction["release_confidence"] = float(release_confidence_field[resolved_latitude_index, resolved_longitude_index])
        result.manifest["observation_correction"] = correction
        return result
    except KeyError as error:
        raise HTTPException(status_code=404, detail="dataset not found") from error
    except ValueError as error:
        raise HTTPException(status_code=422, detail=str(error)) from error


@app.post("/api/v1/disaster-simulations", response_model=SimulationResult)
def disaster_simulation(request: DisasterSimulationRequest) -> SimulationResult:
    try:
        return run_flood_plume_screening(get_dataset(request.dataset_id), request)
    except KeyError as error:
        raise HTTPException(status_code=404, detail="dataset not found") from error
    except ValueError as error:
        raise HTTPException(status_code=422, detail=str(error)) from error
