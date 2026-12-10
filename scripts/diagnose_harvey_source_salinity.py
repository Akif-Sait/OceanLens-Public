from __future__ import annotations

import json
from datetime import datetime, timezone
from pathlib import Path

import numpy as np
import xarray as xr

from scripts.validate_harvey_case import BUOY_FILES, END, SOURCE, START, load_buoy_salinity, sha256


ROOT = Path(__file__).resolve().parents[1]
OUTPUT = ROOT / "data/validation/harvey_2017_source_salinity_diagnostic.json"
BASELINE_TIME = datetime(2017, 8, 24, tzinfo=timezone.utc)


def paired_metrics(observed: np.ndarray, modeled: np.ndarray, observed_baseline: float, model_baseline: float) -> dict[str, float | int | None]:
    valid = np.isfinite(observed) & np.isfinite(modeled) & (observed >= 0) & (observed <= 45) & (modeled >= 0) & (modeled <= 45)
    if not np.any(valid):
        return {"paired_hours": 0, "raw_mae_pss": None, "event_change_mae_pss": None, "observed_peak_drop_pss": None, "modeled_peak_drop_pss": None}
    observed_values = observed[valid]
    modeled_values = modeled[valid]
    observed_changes = observed_values - observed_baseline
    modeled_changes = modeled_values - model_baseline
    return {
        "paired_hours": int(valid.sum()),
        "raw_mae_pss": float(np.mean(np.abs(modeled_values - observed_values))),
        "event_change_mae_pss": float(np.mean(np.abs(modeled_changes - observed_changes))),
        "observed_peak_drop_pss": float(max(0, -np.min(observed_changes))),
        "modeled_peak_drop_pss": float(max(0, -np.min(modeled_changes))),
    }


def collocate_at_offset(point: xr.DataArray, instants: np.ndarray, nominal_model_time_offset_hours: int) -> np.ndarray:
    coordinates = instants - np.timedelta64(nominal_model_time_offset_hours, "h")
    return np.asarray(point.interp(time=xr.DataArray(coordinates, dims="sample")).values, dtype=float)


def main() -> None:
    buoys = load_buoy_salinity(BUOY_FILES)
    stations = {}
    with xr.open_dataset(SOURCE) as source:
        for station, record in buoys.items():
            point = source.so.interp(
                depth=float(record["sensor_depth_m"]),
                latitude=float(record["latitude"]),
                longitude=float(record["longitude"]),
            )
            baseline = float(point.sel(time=np.datetime64(BASELINE_TIME.replace(tzinfo=None))).item())
            comparison_end = datetime.combine(END, datetime.min.time(), tzinfo=timezone.utc)
            observations = [(instant, value) for instant, value in record["hourly"] if instant <= comparison_end]
            instants = np.asarray([np.datetime64(instant.replace(tzinfo=None)) for instant, _ in observations])
            observed = np.asarray([value for _, value in observations], dtype=float)
            modeled = collocate_at_offset(point, instants, 0)
            frozen = np.full_like(modeled, baseline)
            time_sensitivity = {
                str(offset): paired_metrics(
                    observed, collocate_at_offset(point, instants, offset),
                    float(record["pre_event_median_pss"]), baseline,
                )
                for offset in (-12, 0, 12)
            }
            stations[station] = {
                "location": [record["latitude"], record["longitude"]],
                "sensor_depth_m": record["sensor_depth_m"],
                "observed_pre_event_median_pss": record["pre_event_median_pss"],
                "source_24_aug_pss": baseline,
                "reanalysis": paired_metrics(observed, modeled, float(record["pre_event_median_pss"]), baseline),
                "frozen_source": paired_metrics(observed, frozen, float(record["pre_event_median_pss"]), baseline),
                "time_centering_sensitivity": time_sensitivity,
            }
    report = {
        "case": "Harvey 2017 source-salinity diagnostic at GCOOS TABS 2 m buoys withheld from OceanLens input",
        "purpose": "Locate whether the existing source or the added single-river plume misses observed freshening; this is not a forecast comparison.",
        "source_sha256": sha256(SOURCE),
        "paired_window": [START.isoformat() + "T00:00:00Z", END.isoformat() + "T00:00:00Z"],
        "gcoos_sha256_by_month": {path.name: sha256(path) for path in BUOY_FILES},
        "method": "Bilinear latitude/longitude and linear depth interpolation of daily Copernicus salinity, then linear interpolation of those daily source values to QC-filtered hourly GCOOS medians. The frozen comparator holds 24 August source salinity. Event changes subtract each series' separate pre-event baseline.",
        "source_lineage": {
            "product_manual_url": "https://catalogue.marine.copernicus.eu/documents/PUM/CMEMS-GLO-PUM-001-030.pdf",
            "product_sheet_url": "https://www.mercator-ocean.eu/wp-content/uploads/2017/06/PRODUCT-sheet-_GLORYS12V1_GLORYS12_v1.pdf",
            "netcdf_time_coordinate": "Daily timestamps are encoded at 00:00 UTC in this downloaded subset.",
            "manual_daily_mean_center": "The product manual describes midnight-to-midnight daily means centered at noon.",
            "river_forcing": "The GLORYS12V1 product sheet describes climatological runoff, not a Harvey-specific observed river hydrograph.",
            "assimilation": "The product documents assimilation of CORA in-situ T/S profiles; whether these specific GCOOS buoy time series entered CORA or this reanalysis was not established.",
        },
        "limitations": [
            "Retrospective daily reanalysis, not an OceanLens prediction; interpolated hourly values are not hourly model output.",
            "Copernicus may have assimilated other observations or these buoys; the source-to-buoy comparison is not necessarily independent.",
            "Two buoys do not establish regional or global salinity skill. A station may be too close to a coast for the 1/12-degree source grid.",
            "Peak drops can occur at different times and are not a time-matched score; use event-change MAE for matched hours.",
            "The ±12 h time-centering sensitivity re-collocates source values only; it does not rerun the flood-plume solver or resolve the timestamp convention.",
        ],
        "stations": stations,
    }
    OUTPUT.parent.mkdir(parents=True, exist_ok=True)
    OUTPUT.write_text(json.dumps(report, indent=2, allow_nan=False), encoding="utf-8")
    print(json.dumps({"stations": stations, "output": str(OUTPUT)}, indent=2))


if __name__ == "__main__":
    main()
