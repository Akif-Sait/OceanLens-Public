from __future__ import annotations

import hashlib
import json
import re
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

import httpx
import numpy as np
import xarray as xr

from scripts.test_harvey_current_correction import hourly_vectors
from scripts.validate_harvey_currents import ROOT, SOURCE, STATIONS, parse_observations, vector_score


BASE = "https://tds.hycom.org/thredds/dodsC/GOMb0.04/reanalysis/2017/3z.ascii"
OUTPUT = ROOT / "data/validation/harvey_2017_hycom_current_comparison.json"
START = date(2017, 8, 25)
END = date(2017, 9, 4)


def coordinate_values(payload: str, name: str) -> np.ndarray:
    match = re.search(rf"(?m)^{name}\[(\d+)\]\s*\n(.*?)(?:\n\s*\n|\Z)", payload, re.DOTALL)
    if not match:
        raise ValueError(f"HYCOM response has no {name} coordinate")
    values = np.fromstring(match.group(2).replace("\n", ""), sep=",")
    if len(values) != int(match.group(1)) or not np.isfinite(values).all():
        raise ValueError(f"HYCOM {name} coordinate is incomplete")
    return values


def current_values(payload: str, name: str, expected_hours: int) -> np.ndarray:
    match = re.search(rf"(?m)^{name}\.{name}\[{expected_hours}\]\[1\]\[1\]\[1\]\s*\n(.*?)(?:\n\s*\n|\Z)", payload, re.DOTALL)
    if not match:
        raise ValueError(f"HYCOM response has no {name} current array")
    rows = re.findall(r"(?m)^\[(\d+)\]\[0\]\[0\],\s*([-+\d.eE]+)\s*$", match.group(1))
    if len(rows) != expected_hours or [int(index) for index, _ in rows] != list(range(expected_hours)):
        raise ValueError(f"HYCOM {name} hourly records are incomplete")
    values = np.asarray([float(value) for _, value in rows])
    values[~np.isfinite(values) | (np.abs(values) > 10)] = np.nan
    return values


def source_url(latitude_index: int, longitude_index: int, day: date) -> str:
    start_index = (day - date(2017, 1, 1)).days * 24
    end_index = start_index + 23
    array_slice = f"[{start_index}:1:{end_index}][1:1:1][{latitude_index}:1:{latitude_index}][{longitude_index}:1:{longitude_index}]"
    return f"{BASE}?u{array_slice},v{array_slice}"


def check_source_times(payload: str, day: date) -> None:
    expected = (day - date(1900, 12, 31)).days + np.arange(24) / 24
    for name in ("u.MT", "v.MT"):
        actual = coordinate_values(payload, name)
        if not np.allclose(actual, expected, atol=0.001, rtol=0):
            raise ValueError(f"HYCOM {name} time axis does not match {day}")


def main() -> None:
    OUTPUT.parent.mkdir(parents=True, exist_ok=True)
    coordinates_path = OUTPUT.parent / "hycom_gomb004_2017_coordinates.txt"
    with httpx.Client(timeout=60, follow_redirects=True) as client:
        if coordinates_path.is_file():
            coordinates_raw = coordinates_path.read_bytes()
        else:
            response = client.get(f"{BASE}?Latitude,Longitude,Depth")
            response.raise_for_status()
            coordinates_raw = response.content
            coordinates_path.write_bytes(coordinates_raw)
        coordinates = coordinates_raw.decode("ascii")
        latitudes = coordinate_values(coordinates, "Latitude")
        longitudes = coordinate_values(coordinates, "Longitude")
        depths = coordinate_values(coordinates, "Depth")
        if not np.isclose(depths[1], 2.0):
            raise ValueError("HYCOM depth index 1 is not 2 m")
        expected_hours = ((END - START).days + 1) * 24
        first_hour = datetime.combine(START, datetime.min.time(), tzinfo=timezone.utc)
        source_hours = [first_hour + timedelta(hours=index) for index in range(expected_hours)]
        results = {}
        with xr.open_dataset(SOURCE) as glorys:
            for station in STATIONS:
                observation_path = ROOT / f"data/validation/gcoos_{station}_harvey_2017_currents.csv"
                records, rejected = parse_observations(observation_path.read_bytes())
                observation_hours, observed, latitude, longitude, depth = hourly_vectors(records)
                latitude_index = int(np.argmin(abs(latitudes - latitude)))
                longitude_index = int(np.argmin(abs(longitudes - longitude)))
                chunks = []
                sources = []
                for day_offset in range((END - START).days + 1):
                    day = START + timedelta(days=day_offset)
                    url = source_url(latitude_index, longitude_index, day)
                    cached = OUTPUT.parent / f"hycom_gomb004_2017_{station}_{day.isoformat()}_currents.txt"
                    if cached.is_file():
                        raw = cached.read_bytes()
                    else:
                        response = client.get(url)
                        response.raise_for_status()
                        raw = response.content
                    payload = raw.decode("ascii")
                    check_source_times(payload, day)
                    chunk = np.stack([current_values(payload, name, 24) for name in ("u", "v")], axis=1)
                    coordinate_check = np.asarray([coordinate_values(payload, f"{name}.{coordinate}")[0] for name, coordinate in (("u", "Latitude"), ("u", "Longitude"), ("u", "Depth"))])
                    if not np.allclose(coordinate_check, [latitudes[latitude_index], longitudes[longitude_index], 2.0], atol=1e-4):
                        raise ValueError(f"HYCOM returned an unexpected point at {station} on {day}")
                    if not cached.is_file():
                        cached.write_bytes(raw)
                    chunks.append(chunk)
                    sources.append({"day": day.isoformat(), "url": url, "sha256": hashlib.sha256(raw).hexdigest()})
                    print(f"{station}: cached {day}", flush=True)
                hycom = np.concatenate(chunks, axis=0)
                if len(hycom) != expected_hours:
                    raise ValueError(f"HYCOM returned {len(hycom)} hours instead of {expected_hours}")
                hours = xr.DataArray(np.asarray([hour.replace(tzinfo=None) for hour in observation_hours], dtype="datetime64[ns]"), dims="sample")
                glorys_vectors = np.stack([glorys[name].interp(time=hours, latitude=latitude, longitude=longitude, depth=depth).values for name in ("uo", "vo")], axis=1)
                hycom_by_hour = dict(zip(source_hours, hycom))
                hycom_at_observations = np.asarray([hycom_by_hour.get(hour, [np.nan, np.nan]) for hour in observation_hours])
                common = np.isfinite(observed).all(axis=1) & np.isfinite(glorys_vectors).all(axis=1) & np.isfinite(hycom_at_observations).all(axis=1)
                results[station] = {
                    "station_location": [latitude, longitude, depth],
                    "hycom_grid_point": [float(latitudes[latitude_index]), float(longitudes[longitude_index]), 2.0],
                    "hycom_grid_indices": [latitude_index, longitude_index],
                    "hycom_valid_source_hours": int(np.isfinite(hycom).all(axis=1).sum()),
                    "rejected_gcoos_records": rejected,
                    "common_hourly_pairs": int(common.sum()),
                    "hycom_2m": vector_score(observed[common], hycom_at_observations[common]),
                    "copernicus_2m": vector_score(observed[common], glorys_vectors[common]),
                    "hycom_daily_sources": sources,
                    "gcoos_source_sha256": hashlib.sha256(observation_path.read_bytes()).hexdigest(),
                }
                print(f"{station}: {results[station]['common_hourly_pairs']} pairs; HYCOM {results[station]['hycom_2m']['vector_rmse_m_s']}; Copernicus {results[station]['copernicus_2m']['vector_rmse_m_s']}", flush=True)
    report = {
        "case": "Harvey 2017 hourly HYCOM-TSIS GOMb0.04 vs daily Copernicus at 2 m TABS buoys",
        "window_utc": [first_hour.isoformat(), source_hours[-1].isoformat()],
        "hycom_catalog": "https://www.hycom.org/data/gomb0pt04/gom-reanalysis",
        "hycom_coordinate_sha256": hashlib.sha256(coordinates_raw).hexdigest(),
        "copernicus_source_sha256": hashlib.sha256(SOURCE.read_bytes()).hexdigest(),
        "stations": results,
        "limitations": [
            "This is a two-station, one-storm comparison of prescribed current products, not plume or operational forecast validation.",
            "HYCOM values are sampled at the nearest approximately 4 km point; Copernicus is interpolated at the exact buoy location and depth.",
            "Both reanalyses may assimilate observations related to GCOOS; their dependency has not been audited.",
            "Only hours with both products and QC-passed buoy vectors are compared. No source is promoted without broader held-out validation.",
        ],
    }
    OUTPUT.write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
    print(OUTPUT)


if __name__ == "__main__":
    main()
