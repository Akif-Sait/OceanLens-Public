from __future__ import annotations

import csv
import hashlib
import io
import json
from collections import defaultdict
from datetime import datetime
from pathlib import Path

import httpx
import numpy as np
import xarray as xr


ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / "data/copernicus/oceanlens_harvey_brazos_20170820_20170910.nc"
OUTPUT = ROOT / "data/validation/harvey_2017_current_validation.json"
START = "2017-08-25T00:00:00Z"
END = "2017-09-04T23:59:59Z"
STATIONS = ("42043", "42050")
FIELDS = (
    "time,latitude,longitude,depth,sea_water_speed_1,sea_water_direction_1,"
    "sea_water_speed_qc_1_agg,sea_water_direction_qc_1_agg"
)


def station_url(station: str) -> str:
    return (
        f"https://erddap.gcoos.org/erddap/tabledap/wmo_{station}.csv?{FIELDS}"
        f"&time>={START}&time<={END}"
    )


def parse_observations(raw: bytes) -> tuple[list[dict], dict[str, int]]:
    reader = csv.DictReader(io.StringIO(raw.decode("utf-8-sig")))
    next(reader, None)
    observations = []
    rejected = defaultdict(int)
    for row in reader:
        try:
            if row["sea_water_speed_qc_1_agg"] != "1" or row["sea_water_direction_qc_1_agg"] != "1":
                rejected["quality_flag"] += 1
                continue
            speed = float(row["sea_water_speed_1"]) / 100
            direction = float(row["sea_water_direction_1"])
            latitude = float(row["latitude"])
            longitude = float(row["longitude"])
            depth = float(row["depth"])
            instant = datetime.fromisoformat(row["time"].replace("Z", "+00:00"))
            if not all(np.isfinite(value) for value in (speed, direction, latitude, longitude, depth)):
                raise ValueError("non-finite measurement")
            if not (0 <= speed <= 5 and 0 <= direction <= 360 and 0 <= depth <= 50):
                raise ValueError("out-of-range measurement")
        except (KeyError, TypeError, ValueError):
            rejected["invalid_value"] += 1
            continue
        angle = np.deg2rad(direction)
        observations.append({
            "time": instant,
            "latitude": latitude,
            "longitude": longitude,
            "depth_m": depth,
            "eastward_m_s": float(speed * np.sin(angle)),
            "northward_m_s": float(speed * np.cos(angle)),
        })
    return observations, dict(rejected)


def vector_score(observed: np.ndarray, predicted: np.ndarray) -> dict[str, float | int | None]:
    valid = np.isfinite(observed).all(axis=1) & np.isfinite(predicted).all(axis=1)
    if not valid.any():
        return {"pairs": 0, "vector_rmse_m_s": None, "zero_current_rmse_m_s": None, "skill_vs_zero_current": None, "speed_mae_m_s": None, "mean_vector_bias_m_s": None}
    observed = observed[valid]
    predicted = predicted[valid]
    residual = predicted - observed
    model_rmse = float(np.sqrt(np.mean(np.sum(residual**2, axis=1))))
    zero_rmse = float(np.sqrt(np.mean(np.sum(observed**2, axis=1))))
    return {
        "pairs": int(len(observed)),
        "vector_rmse_m_s": model_rmse,
        "zero_current_rmse_m_s": zero_rmse,
        "skill_vs_zero_current": float(1 - model_rmse / zero_rmse) if zero_rmse else None,
        "speed_mae_m_s": float(np.mean(np.abs(np.linalg.norm(predicted, axis=1) - np.linalg.norm(observed, axis=1)))),
        "mean_vector_bias_m_s": float(np.linalg.norm(np.mean(residual, axis=0))),
    }


def validate_station(source: xr.Dataset, observations: list[dict]) -> dict:
    by_hour = defaultdict(list)
    for observation in observations:
        hour = observation["time"].replace(minute=0, second=0, microsecond=0)
        by_hour[hour].append((observation["eastward_m_s"], observation["northward_m_s"]))
    hours = sorted(by_hour)
    if not hours:
        return {"sensor_depth_m": None, "raw_records": len(observations), "hourly": vector_score(np.empty((0, 2)), np.empty((0, 2))), "daily": vector_score(np.empty((0, 2)), np.empty((0, 2)))}
    observed = np.asarray([np.mean(by_hour[hour], axis=0) for hour in hours])
    latitude = float(np.median([item["latitude"] for item in observations]))
    longitude = float(np.median([item["longitude"] for item in observations]))
    depth = float(np.median([item["depth_m"] for item in observations]))
    time_axis = xr.DataArray(np.asarray([hour.replace(tzinfo=None) for hour in hours], dtype="datetime64[ns]"), dims="sample")
    predicted = np.stack([
        source[component].interp(time=time_axis, depth=depth, latitude=latitude, longitude=longitude).values
        for component in ("uo", "vo")
    ], axis=1)
    by_day = defaultdict(list)
    for index, hour in enumerate(hours):
        if np.isfinite(predicted[index]).all():
            by_day[hour.date()].append(index)
    eligible_days = [day for day, indices in sorted(by_day.items()) if len(indices) >= 12]
    daily_observed = np.asarray([observed[by_day[day]].mean(axis=0) for day in eligible_days]).reshape(-1, 2)
    daily_predicted = np.asarray([predicted[by_day[day]].mean(axis=0) for day in eligible_days]).reshape(-1, 2)
    return {
        "location": [latitude, longitude],
        "sensor_depth_m": depth,
        "raw_records": len(observations),
        "hourly": vector_score(observed, predicted),
        "daily": vector_score(daily_observed, daily_predicted),
        "daily_minimum_paired_hours": 12,
        "observed_mean_speed_m_s": float(np.mean(np.linalg.norm(observed, axis=1))),
        "model_mean_speed_m_s": float(np.nanmean(np.linalg.norm(predicted, axis=1))),
    }


def main() -> None:
    if not SOURCE.is_file():
        raise FileNotFoundError(SOURCE)
    OUTPUT.parent.mkdir(parents=True, exist_ok=True)
    with xr.open_dataset(SOURCE) as source, httpx.Client(timeout=60, follow_redirects=True) as client:
        stations = {}
        for station in STATIONS:
            cached = OUTPUT.parent / f"gcoos_{station}_harvey_2017_currents.csv"
            if cached.is_file():
                raw = cached.read_bytes()
            else:
                response = client.get(station_url(station))
                response.raise_for_status()
                raw = response.content
                cached.write_bytes(raw)
            observations, rejected = parse_observations(raw)
            result = validate_station(source, observations)
            result.update({"rejected": rejected, "source_url": station_url(station), "source_sha256": hashlib.sha256(raw).hexdigest()})
            stations[station] = result
            print(f"{station}: {result['hourly']['pairs']} hourly pairs, {result['daily']['pairs']} daily pairs", flush=True)
    report = {
        "case": "Harvey 2017 prescribed-current validation at independent GCOOS TABS buoys",
        "source_grid_sha256": hashlib.sha256(SOURCE.read_bytes()).hexdigest(),
        "window_utc": [START, END],
        "stations": stations,
        "method": "GCOOS sea-water speed and TO-direction with aggregate QC=1, vector-averaged hourly; Copernicus daily uo/vo interpolated in time, latitude, longitude and sensor depth. Daily vectors require at least 12 paired hours.",
        "limitations": [
            "Two stations in one historical storm do not validate global currents or operational forecasts.",
            "Daily Copernicus currents cannot resolve tides or storm-time subdaily circulation; hourly pairs are temporally dependent.",
            "Buoy and model represent different spatial supports; the model grid does not resolve estuarine channels.",
            "Buoys were not used to tune OceanLens, but whether they contributed to the Copernicus source analysis has not been audited.",
            "This validates prescribed forcing, not flood-plume predictions or transport endpoints.",
        ],
    }
    OUTPUT.write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
    print(OUTPUT)


if __name__ == "__main__":
    main()
