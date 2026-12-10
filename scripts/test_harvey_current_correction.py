from __future__ import annotations

import hashlib
import json
from collections import defaultdict
from datetime import timedelta
from pathlib import Path

import numpy as np
import xarray as xr

from scripts.validate_harvey_currents import ROOT, SOURCE, STATIONS, parse_observations, vector_score


OUTPUT = ROOT / "data/validation/harvey_2017_current_correction_test.json"
SPATIAL_SCALE_KM = 75.0
TEMPORAL_SCALE_HOURS = 3.0
MAX_AGE_HOURS = 6.0
MAX_CORRECTION_M_S = 1.0


def hourly_vectors(observations: list[dict]) -> tuple[list, np.ndarray, float, float, float]:
    by_hour = defaultdict(list)
    for observation in observations:
        hour = observation["time"].replace(minute=0, second=0, microsecond=0)
        by_hour[hour].append((observation["eastward_m_s"], observation["northward_m_s"]))
    hours = sorted(by_hour)
    values = np.asarray([np.mean(by_hour[hour], axis=0) for hour in hours]).reshape(-1, 2)
    return hours, values, float(np.median([row["latitude"] for row in observations])), float(np.median([row["longitude"] for row in observations])), float(np.median([row["depth_m"] for row in observations]))


def model_vectors(source: xr.Dataset, hours: list, latitude: float, longitude: float, depth: float) -> np.ndarray:
    times = xr.DataArray(np.asarray([hour.replace(tzinfo=None) for hour in hours], dtype="datetime64[ns]"), dims="sample")
    return np.stack([source[name].interp(time=times, latitude=latitude, longitude=longitude, depth=depth).values for name in ("uo", "vo")], axis=1)


def distance_km(first_latitude: float, first_longitude: float, second_latitude: float, second_longitude: float) -> float:
    latitude_difference = np.deg2rad(second_latitude - first_latitude)
    longitude_difference = np.deg2rad(second_longitude - first_longitude)
    half_chord = np.sin(latitude_difference / 2) ** 2 + np.cos(np.deg2rad(first_latitude)) * np.cos(np.deg2rad(second_latitude)) * np.sin(longitude_difference / 2) ** 2
    return float(12_742 * np.arcsin(np.sqrt(half_chord)))


def past_only_correction(source_hours: list, source_residuals: np.ndarray, target_hours: list, spatial_weight: float) -> tuple[np.ndarray, int]:
    corrections = np.zeros((len(target_hours), 2), dtype=float)
    used = 0
    first_candidate = 0
    for target_index, target_hour in enumerate(target_hours):
        while first_candidate < len(source_hours) and source_hours[first_candidate] < target_hour - timedelta(hours=MAX_AGE_HOURS):
            first_candidate += 1
        recent = [
            (source_hour, source_residuals[index])
            for index, source_hour in enumerate(source_hours[first_candidate:], start=first_candidate)
            if source_hour <= target_hour and np.isfinite(source_residuals[index]).all()
        ]
        if not recent:
            continue
        weights = np.asarray([np.exp(-(target_hour - source_hour).total_seconds() / 3600 / TEMPORAL_SCALE_HOURS) for source_hour, _ in recent])
        correction = spatial_weight * np.average(np.asarray([value for _, value in recent]), axis=0, weights=weights)
        magnitude = np.linalg.norm(correction)
        if magnitude > MAX_CORRECTION_M_S:
            correction *= MAX_CORRECTION_M_S / magnitude
        corrections[target_index] = correction
        used += 1
    return corrections, used


def main() -> None:
    with xr.open_dataset(SOURCE) as source:
        stations = {}
        for station in STATIONS:
            path = ROOT / f"data/validation/gcoos_{station}_harvey_2017_currents.csv"
            if not path.is_file():
                raise FileNotFoundError(path)
            records, rejected = parse_observations(path.read_bytes())
            hours, observed, latitude, longitude, depth = hourly_vectors(records)
            stations[station] = {
                "hours": hours,
                "observed": observed,
                "model": model_vectors(source, hours, latitude, longitude, depth),
                "location": [latitude, longitude, depth],
                "rejected": rejected,
                "sha256": hashlib.sha256(path.read_bytes()).hexdigest(),
            }
    first, second = (stations[station] for station in STATIONS)
    separation = distance_km(*first["location"][:2], *second["location"][:2])
    spatial_weight = float(np.exp(-separation / SPATIAL_SCALE_KM))
    results = {}
    for source_station, target_station in ((STATIONS[0], STATIONS[1]), (STATIONS[1], STATIONS[0])):
        source_record = stations[source_station]
        target_record = stations[target_station]
        residual = source_record["observed"] - source_record["model"]
        correction, used = past_only_correction(source_record["hours"], residual, target_record["hours"], spatial_weight)
        corrected = target_record["model"] + correction
        results[f"{source_station}_to_{target_station}"] = {
            "target_station": target_station,
            "support_hours": used,
            "uncorrected": vector_score(target_record["observed"], target_record["model"]),
            "corrected": vector_score(target_record["observed"], corrected),
        }
    report = {
        "case": "Harvey 2017 two-station, leave-one-station-out observation-assisted current nowcast test",
        "model_source_sha256": hashlib.sha256(SOURCE.read_bytes()).hexdigest(),
        "observation_sha256": {station: record["sha256"] for station, record in stations.items()},
        "settings": {
            "separation_km": separation,
            "spatial_scale_km": SPATIAL_SCALE_KM,
            "spatial_weight": spatial_weight,
            "temporal_scale_hours": TEMPORAL_SCALE_HOURS,
            "maximum_observation_age_hours": MAX_AGE_HOURS,
            "maximum_correction_m_s": MAX_CORRECTION_M_S,
        },
        "results": results,
        "promotion_decision": "rejected: correction increased held-out vector RMSE for 42043-to-42050 and one two-station storm is insufficient for deployment",
        "limitations": [
            "The target buoy is used only for evaluation, not correction; source buoy measurements are contemporaneous operational inputs.",
            "Hyperparameters are predeclared screening settings, not fitted to the target station.",
            "Two nearby buoys and a single storm cannot establish regional transferability or forecast skill.",
            "Hourly bin means are available after the hour ends; this is a retrospective nowcast test, not a future prediction.",
            "Possible assimilation of GCOOS currents into the Copernicus product has not been audited.",
        ],
    }
    OUTPUT.write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
    for direction, result in results.items():
        print(f"{direction}: {result['uncorrected']['vector_rmse_m_s']:.3f} -> {result['corrected']['vector_rmse_m_s']:.3f} m/s", flush=True)
    print(OUTPUT)


if __name__ == "__main__":
    main()
