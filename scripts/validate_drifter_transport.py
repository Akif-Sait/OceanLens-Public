from __future__ import annotations

import argparse
import csv
import hashlib
import io
import json
from collections import defaultdict
from dataclasses import replace
from datetime import datetime, timedelta, timezone
from pathlib import Path

import httpx
import numpy as np
import xarray as xr

from oceanlens.models import SimulationRequest
from oceanlens.science import haversine_km
from oceanlens.simulation import run_simulation
from oceanlens.store import get_hourly_dataset
from oceanlens.validation import cross_fitted_drifter_radii


ROOT = Path(__file__).resolve().parents[1]
SOURCE_URL = "https://osmc.noaa.gov/erddap/tabledap/OSMC_30day"
START = datetime(2026, 9, 23, tzinfo=timezone.utc)
END = datetime(2026, 9, 26, tzinfo=timezone.utc)
LEADS_HOURS = (3, 6, 12, 24)
CACHE_PATH = ROOT / "data" / "validation" / "osmc_indian_drifters_20260923_20260926.csv"
OUTPUT_PATH = ROOT / "data" / "validation" / "drifter_transport_20260923_20260926.json"
DEPTH_CURRENT_PATH = ROOT / "data" / "validation" / "copernicus_indian_15m_currents_20260923_20260926.nc"


def load_tracks() -> dict[str, dict[datetime, tuple[float, float]]]:
    if CACHE_PATH.is_file():
        payload = CACHE_PATH.read_text(encoding="utf-8")
    else:
        query = (
            "platform_code,platform_type,time,latitude,longitude"
            f"&time>={START:%Y-%m-%dT%H:%M:%SZ}&time<={END:%Y-%m-%dT%H:%M:%SZ}"
            "&latitude>=0&latitude<=20&longitude>=70&longitude<=90"
        )
        response = httpx.get(f"{SOURCE_URL}.csv?{query}", timeout=120, follow_redirects=True)
        response.raise_for_status()
        payload = response.text
        CACHE_PATH.parent.mkdir(parents=True, exist_ok=True)
        CACHE_PATH.write_text(payload, encoding="utf-8")
    tracks: dict[str, dict[datetime, tuple[float, float]]] = defaultdict(dict)
    for row in csv.DictReader(io.StringIO(payload)):
        if "DRIFTING BUOYS" not in row.get("platform_type", ""):
            continue
        try:
            instant = datetime.fromisoformat(row["time"].replace("Z", "+00:00"))
            latitude, longitude = float(row["latitude"]), float(row["longitude"])
        except (ValueError, KeyError):
            continue
        if -90 <= latitude <= 90 and -180 <= longitude <= 180:
            tracks[row["platform_code"]][instant] = (latitude, longitude)
    return dict(tracks)


def source_dataset(depth_mode: str):
    dataset = get_hourly_dataset()
    if dataset is None:
        raise SystemExit("Indian hourly Copernicus source is unavailable")
    if depth_mode == "surface":
        return dataset
    if not DEPTH_CURRENT_PATH.is_file():
        raise SystemExit(f"15 m current subset is unavailable: {DEPTH_CURRENT_PATH}")
    indices = [index for index, instant in enumerate(dataset.times) if START <= instant <= END]
    times = [dataset.times[index] for index in indices]
    target_times = np.asarray([instant.replace(tzinfo=None) for instant in times], dtype="datetime64[ns]")
    with xr.open_dataset(DEPTH_CURRENT_PATH) as source:
        sampled = source[["uo", "vo"]].interp(time=target_times)
        depth_m = float(sampled.depth.values[0])
        eastward = sampled.uo.values.astype(np.float32)
        northward = sampled.vo.values.astype(np.float32)
    checksum = hashlib.sha256(DEPTH_CURRENT_PATH.read_bytes()).hexdigest()
    summary = dataset.summary.model_copy(update={
        "id": "validation-glo12-15m-six-hour-currents",
        "title": "GLO12 15.8 m currents interpolated from six-hour frames",
        "source_name": "Copernicus Marine six-hourly depth-resolved currents",
        "checksum": checksum, "depth_range_m": (depth_m, depth_m), "times": times,
    })
    return replace(
        dataset, summary=summary, times=times, depths_m=np.asarray([depth_m]),
        temperature=dataset.temperature[indices], salinity=dataset.salinity[indices],
        eastward_velocity=eastward, northward_velocity=northward,
        wet_mask=dataset.wet_mask & np.isfinite(eastward).all(axis=0),
    )


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--depth-mode", choices=("surface", "drogue"), default="surface")
    args = parser.parse_args()
    dataset = source_dataset(args.depth_mode)
    tracks = load_tracks()
    source_indices = {instant: index for index, instant in enumerate(dataset.times)}
    comparisons: list[dict[str, object]] = []
    excluded: dict[str, int] = defaultdict(int)

    for platform_code, positions in tracks.items():
        for origin in (START, START + timedelta(days=1), START + timedelta(days=2)):
            initial = positions.get(origin)
            available_leads = [lead for lead in LEADS_HOURS if origin + timedelta(hours=lead) in positions]
            if initial is None or origin not in source_indices or not available_leads:
                continue
            previous_day = positions.get(origin - timedelta(hours=24))
            prior_displacement_km = haversine_km(*previous_day, *initial) if previous_day is not None else None
            prior_mobile = prior_displacement_km is not None and 2 <= prior_displacement_km <= 250
            try:
                simulation = run_simulation(dataset, SimulationRequest(
                    dataset_id=dataset.summary.id,
                    release_latitude=initial[0], release_longitude=initial[1],
                    release_time_index=source_indices[origin], depth_m=float(dataset.depths_m[0]),
                    release_radius_m=100, particle_count=1,
                    duration_seconds=max(available_leads) * 3_600,
                    integration_dt_seconds=900, checkpoint_interval_seconds=3_600,
                    diffusivity_m2_s=0, observation_corrected=False,
                    displayed_particle_limit=1, vertical_motion_enabled=False,
                ))
            except ValueError:
                excluded["unsupported_release"] += 1
                continue
            trajectory = simulation.trajectories[0]
            predicted = {point.elapsed_seconds: point for point in trajectory.points}
            for lead in available_leads:
                target = positions[origin + timedelta(hours=lead)]
                point = predicted.get(lead * 3_600)
                if point is None or (trajectory.terminal_elapsed_seconds is not None and trajectory.terminal_elapsed_seconds <= lead * 3_600):
                    excluded["beached_or_exited"] += 1
                    continue
                comparisons.append({
                    "platform_code": platform_code, "origin": origin.isoformat(), "lead_hours": lead,
                    "observed_latitude": target[0], "observed_longitude": target[1],
                    "predicted_latitude": point.latitude, "predicted_longitude": point.longitude,
                    "position_error_km": haversine_km(point.latitude, point.longitude, *target),
                    "stationary_baseline_error_km": haversine_km(*initial, *target),
                    "prior_24h_displacement_km": prior_displacement_km,
                    "prior_mobile": prior_mobile,
                })

    def summarize(eligible: list[dict[str, object]]) -> dict[str, dict[str, float | int | list[float] | None]]:
        metrics = {}
        for lead in LEADS_HOURS:
            selected = [item for item in eligible if item["lead_hours"] == lead]
            if not selected:
                continue
            errors = np.asarray([float(item["position_error_km"]) for item in selected])
            baseline = np.asarray([float(item["stationary_baseline_error_km"]) for item in selected])
            platform_improvements = []
            for platform_code in sorted({item["platform_code"] for item in selected}):
                platform_pairs = [item for item in selected if item["platform_code"] == platform_code]
                platform_improvements.append(np.mean([float(item["stationary_baseline_error_km"]) - float(item["position_error_km"]) for item in platform_pairs]))
            platform_improvements = np.asarray(platform_improvements)
            generator = np.random.default_rng(42 + lead)
            bootstrap_indices = generator.integers(0, len(platform_improvements), (2_000, len(platform_improvements)))
            interval = np.percentile(platform_improvements[bootstrap_indices].mean(axis=1), [2.5, 97.5]) if len(platform_improvements) >= 3 else None
            metrics[str(lead)] = {
                "pairs": len(selected), "platforms": len({item["platform_code"] for item in selected}),
                "mean_error_km": float(errors.mean()), "median_error_km": float(np.median(errors)),
                "stationary_mean_error_km": float(baseline.mean()),
                "platform_equal_mean_improvement_km": float(platform_improvements.mean()),
                "platform_bootstrap_95_ci_km": [float(interval[0]), float(interval[1])] if interval is not None else None,
            }
        return metrics

    metrics = summarize(comparisons)
    prior_mobile_metrics = summarize([item for item in comparisons if item["prior_mobile"]])
    held_out_radii, radius_coverage = cross_fitted_drifter_radii(comparisons)
    for comparison, radius in zip(comparisons, held_out_radii, strict=True):
        comparison["held_out_error_radius_km"] = radius
    report = {
        "method": "Deterministic RK2 particle transport through time-matched GLO12 source currents, checked against withheld OSMC drifting-buoy positions",
        "depth_mode": args.depth_mode,
        "source_dataset": dataset.summary.id, "source_checksum": dataset.summary.checksum,
        "observation_source": f"{SOURCE_URL}.html", "observed_window": [START.isoformat(), END.isoformat()],
        "correction_enabled": False, "windage_enabled": False, "diffusivity_m2_s": 0,
        "track_eligibility": "Primary metrics include every OSMC 'drifting buoy' position pair with supported source currents; no future target displacement is used to select tracks. The secondary mobile subset uses only the 24 hours before the release.",
        "limitations": [
            "Retrospective source-driven hindcast, not an operational forecast: the Copernicus fields through each target time are supplied to the integrator.",
            "OSMC near-real-time positions are not fully quality controlled; drifter drogue status and windage are not known for these records.",
            "The 15.8 m comparison linearly interpolates six-hourly Copernicus currents to hourly times; it is not an hourly depth-resolved observation.",
            "These positions are withheld from OceanLens local correction, but their independence from the upstream Copernicus assimilation cannot be guaranteed.",
            "Stationary position is a naive comparator, not a competing ocean trajectory model.",
            "Some platforms labeled drifting buoy barely moved; the all-track score includes them rather than filtering by target displacement.",
            "The prior-mobile subset is conditional on an observed previous day and has a smaller, correlated sample.",
            "The improvement interval resamples platform-level means, not overlapping release pairs; with few platforms it remains unstable and is not an event-level search-area calibration.",
            "Cross-fitted error radii use other platforms from the same retrospective window, not past operational forecasts. Their empirical coverage is a diagnostic, not a prospective 90% probability or validated search area.",
        ],
        "metrics_by_lead_hours": metrics, "prior_mobile_metrics_by_lead_hours": prior_mobile_metrics,
        "cross_fitted_error_radius": {
            "method": "For each held-out platform and lead, take the nearest-rank 90th percentile of the maximum errors on other platforms; require at least five calibration platforms.",
            "by_lead_hours": radius_coverage,
        },
        "excluded": dict(excluded), "comparisons": comparisons,
    }
    output_path = OUTPUT_PATH.with_name(OUTPUT_PATH.stem + f"_{args.depth_mode}.json")
    output_path.parent.mkdir(parents=True, exist_ok=True)
    output_path.write_text(json.dumps(report, indent=2), encoding="utf-8")
    print(json.dumps({"metrics_by_lead_hours": metrics, "prior_mobile_metrics_by_lead_hours": prior_mobile_metrics, "excluded": dict(excluded), "output": str(output_path)}, indent=2))


if __name__ == "__main__":
    main()
