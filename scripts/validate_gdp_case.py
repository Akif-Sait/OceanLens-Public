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

from oceanlens.ingest import load_cf_regular_grid
from oceanlens.models import OriginKind, SimulationRequest
from oceanlens.science import haversine_km
from oceanlens.simulation import run_simulation


ROOT = Path(__file__).resolve().parents[1]
SOURCE_PATH = ROOT / "data" / "copernicus" / "oceanlens_gdp_case_20250601_20250604_wide.nc"
DEPTH_CURRENT_PATH = ROOT / "data" / "validation" / "gdp_case_15m_currents_20250601_20250604.nc"
CACHE_PATH = ROOT / "data" / "validation" / "gdp_qc_equatorial_indian_20250601_20250604.csv"
OUTPUT_PATH = ROOT / "data" / "validation" / "gdp_qc_equatorial_indian_case_20250601_20250604.json"
GDP_URL = "https://erddap.aoml.noaa.gov/gdp/erddap/tabledap/drifter_6hour_qc.csv"
CURRENT_URL = "https://data.marine.copernicus.eu/product/GLOBAL_ANALYSISFORECAST_PHY_001_024/services"
START = datetime(2025, 6, 1, tzinfo=timezone.utc)
END = START + timedelta(hours=72)
LEADS = (6, 12, 24, 48, 72)


def load_observations() -> dict[str, dict[datetime, tuple[float, float]]]:
    if CACHE_PATH.is_file():
        payload = CACHE_PATH.read_text(encoding="utf-8")
    else:
        query = (
            "ID,time,latitude,longitude,drogue_lost_date"
            f"&time>={START:%Y-%m-%dT%H:%M:%SZ}&time<={END:%Y-%m-%dT%H:%M:%SZ}"
            "&latitude>=-5&latitude<=8&longitude>=68&longitude<=84"
        )
        response = httpx.get(f"{GDP_URL}?{query}", timeout=120, follow_redirects=True)
        response.raise_for_status()
        payload = response.text
        CACHE_PATH.parent.mkdir(parents=True, exist_ok=True)
        CACHE_PATH.write_text(payload, encoding="utf-8")
    tracks: dict[str, dict[datetime, tuple[float, float]]] = defaultdict(dict)
    rows = csv.DictReader(io.StringIO(payload))
    for row in rows:
        if row["time"] == "UTC" or row["drogue_lost_date"]:
            continue
        try:
            instant = datetime.fromisoformat(row["time"].replace("Z", "+00:00"))
            latitude = float(row["latitude"])
            longitude = float(row["longitude"])
        except (ValueError, KeyError):
            continue
        tracks[row["ID"]][instant] = (latitude, longitude)
    return {
        platform: positions for platform, positions in tracks.items()
        if START in positions and all(instant in positions for instant in (START + timedelta(hours=lead) for lead in LEADS))
        and -2 <= positions[START][0] <= 5 and 70 <= positions[START][1] <= 78
    }


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--depth-mode", choices=("surface", "drogue"), default="surface")
    arguments = parser.parse_args()
    dataset = load_cf_regular_grid(
        SOURCE_PATH,
        dataset_id="glo12-gdp-qc-june-2025-surface",
        title="Copernicus GLO12 hourly surface currents, 1–4 June 2025",
        source_url=CURRENT_URL,
        origin_kind=OriginKind.ANALYSIS,
    )
    surface_checksum = dataset.summary.checksum
    source_cadence_hours = 1
    if arguments.depth_mode == "drogue":
        with xr.open_dataset(DEPTH_CURRENT_PATH) as source:
            timestamps = np.asarray([instant.replace(tzinfo=None) for instant in dataset.times], dtype="datetime64[ns]")
            sampled = source[["uo", "vo"]].interp(time=timestamps)
            source_depth_m = float(sampled.depth.values[0])
            eastward = sampled.uo.values.astype(np.float32)
            northward = sampled.vo.values.astype(np.float32)
        depth_checksum = hashlib.sha256(DEPTH_CURRENT_PATH.read_bytes()).hexdigest()
        dataset = replace(
            dataset,
            summary=dataset.summary.model_copy(update={
                "id": "glo12-gdp-qc-june-2025-drogue-depth",
                "title": "Copernicus GLO12 six-hour currents at drogue depth, 1–4 June 2025",
                "checksum": depth_checksum,
                "depth_range_m": (source_depth_m, source_depth_m),
            }),
            depths_m=np.asarray([source_depth_m]),
            eastward_velocity=eastward,
            northward_velocity=northward,
            wet_mask=dataset.wet_mask & np.isfinite(eastward).all(axis=0) & np.isfinite(northward).all(axis=0),
        )
        source_cadence_hours = 6
    if dataset.times[0] > START or dataset.times[-1] < END:
        raise ValueError("The Copernicus source does not cover the complete observed case")
    tracks = load_observations()
    if not tracks:
        raise ValueError("No quality-controlled drifter tracks met the predeclared criteria")
    comparisons: list[dict[str, object]] = []
    trajectories: list[dict[str, object]] = []
    for platform, positions in sorted(tracks.items()):
        initial = positions[START]
        simulation = run_simulation(dataset, SimulationRequest(
            dataset_id=dataset.summary.id,
            release_latitude=initial[0], release_longitude=initial[1],
            release_time_index=dataset.times.index(START), depth_m=float(dataset.depths_m[0]),
            release_radius_m=100, particle_count=1,
            duration_seconds=72 * 3600, integration_dt_seconds=900,
            checkpoint_interval_seconds=6 * 3600, diffusivity_m2_s=0,
            observation_corrected=False, displayed_particle_limit=1,
            vertical_motion_enabled=False,
        ))
        trajectory = simulation.trajectories[0]
        predicted = {point.elapsed_seconds: point for point in trajectory.points}
        paths = []
        for lead in (0, *LEADS):
            target = positions[START + timedelta(hours=lead)]
            point = predicted.get(lead * 3600)
            if point is None or (trajectory.terminal_elapsed_seconds is not None and trajectory.terminal_elapsed_seconds <= lead * 3600):
                raise ValueError(f"Trajectory {platform} left source support before +{lead} h")
            paths.append({
                "lead_hours": lead,
                "observed_latitude": target[0], "observed_longitude": target[1],
                "predicted_latitude": point.latitude, "predicted_longitude": point.longitude,
            })
            if lead:
                comparisons.append({
                    "platform_code": platform,
                    "lead_hours": lead,
                    "position_error_km": haversine_km(point.latitude, point.longitude, *target),
                    "stationary_baseline_error_km": haversine_km(*initial, *target),
                })
        trajectories.append({"platform_code": platform, "path": paths})
    metrics = {}
    for lead in LEADS:
        selected = [record for record in comparisons if record["lead_hours"] == lead]
        errors = np.asarray([record["position_error_km"] for record in selected], dtype=float)
        baseline = np.asarray([record["stationary_baseline_error_km"] for record in selected], dtype=float)
        metrics[str(lead)] = {
            "platforms": len(selected),
            "mean_endpoint_error_km": float(errors.mean()),
            "error_range_km": [float(errors.min()), float(errors.max())],
            "stationary_mean_endpoint_error_km": float(baseline.mean()),
        }
    report = {
        "case": "Equatorial Indian Ocean, 1–4 June 2025: quality-controlled drifter-track transport check",
        "selection_rule": "All AOML six-hour QC drifters at 2025-06-01 00:00 UTC inside 70–78° E, 2° S–5° N, with no reported drogue-loss date and positions at all five predeclared leads; selection uses no future displacement or model error.",
        "method": f"Deterministic RK2, 15-minute integration and zero added diffusion using contemporaneous GLO12 {arguments.depth_mode} currents; future drifter positions are used only for scoring.",
        "depth_mode": arguments.depth_mode,
        "source_depth_m": float(dataset.depths_m[0]),
        "source_cadence_hours": source_cadence_hours,
        "source_time_window": [START.isoformat(), END.isoformat()],
        "copernicus_source": CURRENT_URL,
        "copernicus_file_checksum_sha256": dataset.summary.checksum,
        "surface_scalar_file_checksum_sha256": surface_checksum,
        "observation_source": GDP_URL,
        "observation_file_checksum_sha256": hashlib.sha256(CACHE_PATH.read_bytes()).hexdigest(),
        "platforms": sorted(tracks),
        "metrics_by_lead_hours": metrics,
        "comparisons": comparisons,
        "trajectories": trajectories,
        "uncertainty_and_limits": [
            "The error range covers only the selected drifters; it is not a confidence interval or a calibrated future search radius.",
            "This is a retrospective hindcast using source currents throughout the 72 hours, not a forecast issued at the release time.",
            "The surface comparison uses 0.494 m currents while a drogued drifter samples deeper flow; the 15.8 m comparison uses six-hourly currents linearly interpolated to hourly times. Neither is an exact measured drogue velocity.",
            "No drogue-loss date was reported for selected tracks, but drogue state and exact effective depth were not independently verified.",
            "Drifter positions are withheld from OceanLens correction, but upstream Copernicus assimilation independence cannot be guaranteed.",
            "The native roughly 1/12° model grid cannot resolve subgrid shoreline flow, eddies or near-field river mixing.",
            "Only two platforms meet this geographic/window rule; scores must not be generalized to all oceans, disasters or floating objects.",
        ],
    }
    output_path = OUTPUT_PATH.with_name(f"{OUTPUT_PATH.stem}_{arguments.depth_mode}.json")
    output_path.parent.mkdir(parents=True, exist_ok=True)
    output_path.write_text(json.dumps(report, indent=2), encoding="utf-8")
    print(json.dumps({"platforms": report["platforms"], "metrics_by_lead_hours": metrics, "output": str(output_path)}, indent=2))


if __name__ == "__main__":
    main()
