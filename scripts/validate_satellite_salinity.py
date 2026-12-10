from __future__ import annotations

import argparse
import hashlib
import io
import json
from pathlib import Path

import httpx
import numpy as np
import xarray as xr
from scipy.ndimage import distance_transform_edt


ROOT = Path(__file__).resolve().parents[1]
SOURCE_URL = "https://coastwatch.noaa.gov/erddap/griddap/noaacwSMAPsssDaily.nc"


def metrics(observed: np.ndarray, modelled: np.ndarray, mask: np.ndarray) -> dict[str, float | int | None]:
    valid = mask & np.isfinite(observed) & np.isfinite(modelled)
    if not valid.any():
        return {"cells": 0, "mean_bias_pss": None, "mean_absolute_error_pss": None, "rmse_pss": None}
    residual = modelled[valid] - observed[valid]
    return {
        "cells": int(valid.sum()),
        "mean_bias_pss": float(residual.mean()),
        "mean_absolute_error_pss": float(np.abs(residual).mean()),
        "rmse_pss": float(np.sqrt(np.mean(residual**2))),
    }


def compare(source: xr.Dataset, satellite: xr.Dataset, offshore_distance_km: float = 50) -> dict[str, object]:
    if "so" not in source or "sss" not in satellite or "l2_time" not in satellite:
        raise ValueError("Expected Copernicus so, NOAA SMAP sss and per-pixel l2_time fields")
    salinity = source.so.isel(depth=0)
    wet = np.isfinite(salinity.isel(time=0).values)
    latitude_step = float(np.median(np.diff(source.latitude.values)))
    longitude_step = float(np.median(np.diff(source.longitude.values)))
    conservative_longitude_scale = np.cos(np.deg2rad(float(np.max(np.abs(source.latitude.values)))))
    offshore_distance = distance_transform_edt(np.pad(wet, 1, constant_values=False), sampling=(111.2 * latitude_step, 111.2 * longitude_step * conservative_longitude_scale))[1:-1, 1:-1]
    offshore_grid = xr.DataArray(offshore_distance, coords={"latitude": source.latitude, "longitude": source.longitude}, dims=("latitude", "longitude"))
    offshore_at_satellite = offshore_grid.interp(latitude=satellite.latitude, longitude=satellite.longitude, method="nearest").values >= offshore_distance_km
    rows = []
    observed_stack = []
    modelled_stack = []
    for instant in satellite.time.values:
        if instant < source.time.values[0] or instant > source.time.values[-1]:
            raise ValueError(f"Source does not cover satellite observation {instant}")
        observed = satellite.sss.sel(time=instant).squeeze(drop=True).values
        pixel_time = satellite.l2_time.sel(time=instant).squeeze(drop=True)
        valid_time = ~np.isnat(pixel_time.values)
        source_time = pixel_time.fillna(instant)
        modelled = salinity.interp(time=source_time, latitude=satellite.latitude, longitude=satellite.longitude).values
        plausible = valid_time & (observed >= 0) & (observed <= 45) & (modelled >= 0) & (modelled <= 45)
        rows.append({
            "date": str(np.datetime_as_string(instant, unit="D")),
            "all_collocated": metrics(observed, modelled, plausible),
            "offshore_at_least_50_km": metrics(observed, modelled, plausible & offshore_at_satellite),
        })
        observed_stack.append(np.where(plausible, observed, np.nan))
        modelled_stack.append(np.where(plausible, modelled, np.nan))
    observed_all = np.stack(observed_stack)
    modelled_all = np.stack(modelled_stack)
    return {
        "days": rows,
        "pooled_all_collocated": metrics(observed_all, modelled_all, np.ones_like(observed_all, dtype=bool)),
        "pooled_offshore_at_least_50_km": metrics(observed_all, modelled_all, np.broadcast_to(offshore_at_satellite, observed_all.shape)),
        "satellite_grid_shape": [int(satellite.latitude.size), int(satellite.longitude.size)],
        "model_native_grid_shape": [int(source.latitude.size), int(source.longitude.size)],
    }


def main() -> None:
    parser = argparse.ArgumentParser(description="Compare source salinity with independently sensed daily SMAP surface salinity")
    parser.add_argument("--source", type=Path, default=ROOT / "data/copernicus/oceanlens_indian_hourly_surface.nc")
    parser.add_argument("--start", default="2026-09-21")
    parser.add_argument("--end", default="2026-09-24")
    parser.add_argument("--west", type=float, default=70)
    parser.add_argument("--east", type=float, default=90)
    parser.add_argument("--south", type=float, default=5)
    parser.add_argument("--north", type=float, default=20)
    parser.add_argument("--cache", type=Path, default=ROOT / "data/validation/smap_indian_20260921_20260924_pixel_time.nc")
    parser.add_argument("--output", type=Path, default=ROOT / "data/validation/smap_indian_20260921_20260924_comparison.json")
    arguments = parser.parse_args()
    if not arguments.west < arguments.east or not arguments.south < arguments.north or arguments.start > arguments.end:
        parser.error("Choose ordered dates and geographic bounds")
    selection = f"[({arguments.start}T12:00:00Z):1:({arguments.end}T12:00:00Z)][(0.0)][({arguments.south}):({arguments.north})][({arguments.west}):({arguments.east})]"
    url = f"{SOURCE_URL}?sss{selection},l2_time{selection}"
    arguments.cache.parent.mkdir(parents=True, exist_ok=True)
    if not arguments.cache.exists():
        response = httpx.get(url, timeout=120, follow_redirects=True)
        response.raise_for_status()
        if not response.content.startswith((b"CDF", b"\x89HDF")):
            raise ValueError("NOAA returned a response that is not NetCDF")
        arguments.cache.write_bytes(response.content)
    with xr.open_dataset(arguments.source) as source, xr.open_dataset(io.BytesIO(arguments.cache.read_bytes())) as satellite:
        result = compare(source, satellite)
    report = {
        "case": "Independent satellite sea-surface salinity comparison for the Indian hourly source window",
        "source_time_window": [arguments.start, arguments.end],
        "source_file": str(arguments.source),
        "source_checksum_sha256": hashlib.sha256(arguments.source.read_bytes()).hexdigest(),
        "observation_url": url,
        "observation_file_checksum_sha256": hashlib.sha256(arguments.cache.read_bytes()).hexdigest(),
        "method": "Hourly Copernicus surface so linearly interpolated to each NOAA CoastWatch SMAP pixel's reported L2 observation time and 0.25-degree grid centre; finite 0–45 PSS pairs with valid pixel times only. Offshore split requires 50 km from dry cells or the source-coverage edge in the first wet mask.",
        "limitations": [
            "This scores the source ocean field, not OceanLens flood-plume predictions or a future forecast.",
            "NOAA near-real-time daily composites include per-pixel observation times, but satellite skin salinity and the Copernicus 0.5 m model layer still sample different depths and spatial supports.",
            "Satellite coastal radio-frequency interference, land contamination and rain effects can alter retrieved salinity; no pixel-level quality flag is applied here.",
            "Spatial cells and successive days are correlated; the pooled count is not an independent sample size or a confidence interval.",
            "Upstream assimilation and forcing independence have not been audited.",
        ],
        **result,
    }
    arguments.output.parent.mkdir(parents=True, exist_ok=True)
    arguments.output.write_text(json.dumps(report, indent=2), encoding="utf-8")
    print(json.dumps({"days": len(result["days"]), "pooled_all_collocated": result["pooled_all_collocated"], "pooled_offshore_at_least_50_km": result["pooled_offshore_at_least_50_km"], "output": str(arguments.output)}, indent=2))


if __name__ == "__main__":
    main()
