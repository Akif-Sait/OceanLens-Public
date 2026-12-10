from __future__ import annotations

import json
from datetime import datetime, timezone
from pathlib import Path

import numpy as np
import xarray as xr

from oceanlens.disaster import run_flood_plume_screening
from oceanlens.ingest import load_cf_regular_grid
from oceanlens.models import DisasterSimulationRequest, OriginKind
from scripts.validate_harvey_case import (
    BUOY_FILES,
    DISCHARGE,
    END,
    ROOT,
    SOURCE,
    START,
    hydrograph,
    load_buoy_salinity,
    sha256,
)


OUTPUT = ROOT / "data/validation/harvey_2017_dynamic_ambient_plume_test.json"


def paired_scores(
    observed: np.ndarray,
    ambient: np.ndarray,
    plume: np.ndarray,
    observed_baseline: float,
    source_baseline: float,
) -> dict[str, float | int | None]:
    valid = np.isfinite(observed) & np.isfinite(ambient) & np.isfinite(plume)
    valid &= (observed >= 0) & (observed <= 45)
    valid &= (ambient >= 0) & (ambient <= 45) & (plume >= 0) & (plume <= 45)
    if not np.any(valid):
        return {"paired_hours": 0, "ambient_mae_pss": None, "plume_mae_pss": None, "mae_improvement_pss": None}
    observations = observed[valid]
    source = ambient[valid]
    released = plume[valid]
    return {
        "paired_hours": int(valid.sum()),
        "ambient_mae_pss": float(np.mean(np.abs(source - observations))),
        "plume_mae_pss": float(np.mean(np.abs(released - observations))),
        "mae_improvement_pss": float(np.mean(np.abs(source - observations) - np.abs(released - observations))),
        "ambient_event_change_mae_pss": float(np.mean(np.abs((source - source_baseline) - (observations - observed_baseline)))),
        "plume_event_change_mae_pss": float(np.mean(np.abs((released - source_baseline) - (observations - observed_baseline)))),
        "ambient_peak_drop_pss": float(max(0, -np.min(source - source_baseline))),
        "plume_peak_drop_pss": float(max(0, -np.min(released - source_baseline))),
        "observed_peak_drop_pss": float(max(0, -np.min(observations - observed_baseline))),
        "mean_plume_increment_pss": float(np.mean(released - source)),
    }


def day_block_interval(
    instants: list[datetime], observed: np.ndarray, ambient: np.ndarray, plume: np.ndarray,
    repetitions: int = 10_000,
) -> dict[str, object]:
    valid = np.isfinite(observed) & np.isfinite(ambient) & np.isfinite(plume)
    valid &= (observed >= 0) & (observed <= 45)
    valid &= (ambient >= 0) & (ambient <= 45) & (plume >= 0) & (plume <= 45)
    daily = {}
    for instant, improvement, usable in zip(
        instants, np.abs(ambient - observed) - np.abs(plume - observed), valid, strict=True,
    ):
        if usable:
            daily.setdefault(instant.date(), []).append(float(improvement))
    if len(daily) < 2:
        return {"observed_days": len(daily), "paired_hours": int(valid.sum()), "mae_improvement_95_interval_pss": None}
    sums = np.asarray([sum(values) for values in daily.values()], dtype=float)
    counts = np.asarray([len(values) for values in daily.values()], dtype=int)
    sampled = np.random.default_rng(2017).integers(0, len(daily), size=(repetitions, len(daily)))
    estimates = sums[sampled].sum(axis=1) / counts[sampled].sum(axis=1)
    return {
        "observed_days": len(daily),
        "paired_hours": int(valid.sum()),
        "mae_improvement_95_interval_pss": np.quantile(estimates, [0.025, 0.975]).tolist(),
        "method": "Paired absolute-error difference, resampling observed UTC days with replacement; hours weight each sampled day",
        "interpretation": "Descriptive day-block interval only; it does not cover source assimilation, river forcing or model-structure uncertainty",
    }


def main() -> None:
    for path in (SOURCE, DISCHARGE, *BUOY_FILES):
        if not path.is_file():
            raise FileNotFoundError(f"Historical input is missing: {path}")
    original = load_cf_regular_grid(
        SOURCE,
        dataset_id="copernicus-glo12-harvey-brazos-2017",
        title="Brazos coastal water column during Hurricane Harvey, 2017",
        source_url="https://doi.org/10.48670/moi-00021",
        license_text="Copernicus Marine Service terms apply",
        origin_kind=OriginKind.REANALYSIS,
    )
    start_index = next(index for index, instant in enumerate(original.times) if instant.date() == START)
    baseline_index = start_index - 1
    release_latitude, release_longitude = 28.88, -95.20
    latitude_index = int(np.argmin(abs(original.latitudes - release_latitude)))
    longitude_index = int(np.argmin(abs(original.longitudes - release_longitude)))
    river_temperature = float(original.temperature[baseline_index, 0, latitude_index, longitude_index])
    if not np.isfinite(river_temperature):
        raise ValueError("The selected Brazos release has no source-water support")
    knots, _ = hydrograph(json.loads(DISCHARGE.read_text(encoding="utf-8")))
    request = DisasterSimulationRequest(
        dataset_id=original.summary.id,
        release_latitude=release_latitude,
        release_longitude=release_longitude,
        release_time_index=start_index,
        discharge_schedule=knots,
        flood_duration_hours=240,
        scenario_duration_hours=240,
        river_temperature_c=river_temperature,
        river_salinity_pss=0.2,
        release_radius_m=8_000,
        horizontal_diffusivity_m2_s=25,
        vertical_diffusivity_m2_s=0.001,
        mixing_depth_m=10,
        particle_count=100,
        displayed_particle_limit=100,
    )
    buoys = load_buoy_salinity(BUOY_FILES)
    validation_points = {
        station: (float(record["latitude"]), float(record["longitude"]), float(record["sensor_depth_m"]))
        for station, record in buoys.items()
    }
    simulation = run_flood_plume_screening(original, request, validation_points=validation_points)
    sample_sets = simulation.manifest["plume_fields"]["validation_samples"]
    origin = datetime.combine(START, datetime.min.time(), tzinfo=timezone.utc)
    end = datetime.combine(END, datetime.min.time(), tzinfo=timezone.utc)
    stations = {}
    with xr.open_dataset(SOURCE) as source:
        for station, record in buoys.items():
            observations = [(instant, value) for instant, value in record["hourly"] if origin <= instant <= end]
            instants = np.asarray([np.datetime64(instant.replace(tzinfo=None)) for instant, _ in observations])
            observed = np.asarray([value for _, value in observations], dtype=float)
            point = source.so.interp(
                depth=float(record["sensor_depth_m"]),
                latitude=float(record["latitude"]),
                longitude=float(record["longitude"]),
            )
            ambient = np.asarray(point.interp(time=xr.DataArray(instants, dims="sample")).values, dtype=float)
            baseline = float(point.isel(time=baseline_index).item())
            hourly_samples = {int(item["elapsed_seconds"]): item["salinity_pss"] for item in sample_sets[station]}
            plume = np.asarray([
                float(value) if (value := hourly_samples.get(int((instant - origin).total_seconds()))) is not None else np.nan
                for instant, _ in observations
            ])
            stations[station] = {
                "location": [record["latitude"], record["longitude"]],
                "sensor_depth_m": record["sensor_depth_m"],
                "scores": paired_scores(observed, ambient, plume, float(record["pre_event_median_pss"]), baseline),
                "sampling_uncertainty": day_block_interval([instant for instant, _ in observations], observed, ambient, plume),
            }
    report = {
        "case": "Harvey 2017 single-Brazos release over evolving retrospective source salinity",
        "source_sha256": sha256(SOURCE),
        "discharge_sha256": sha256(DISCHARGE),
        "gcoos_sha256_by_month": {path.name: sha256(path) for path in BUOY_FILES},
        "paired_window": [START.isoformat() + "T00:00:00Z", END.isoformat() + "T00:00:00Z"],
        "experiment": {
            "release": [release_latitude, release_longitude],
            "river_salinity_pss": request.river_salinity_pss,
            "mixing_depth_m": request.mixing_depth_m,
            "horizontal_diffusivity_m2_s": request.horizontal_diffusivity_m2_s,
            "vertical_diffusivity_m2_s": request.vertical_diffusivity_m2_s,
            "runtime_ms": simulation.runtime_ms,
            "model_version": simulation.manifest["disaster_model_version"],
            "depths_m": simulation.manifest["plume_fields"]["water_column_depths_m"],
        },
        "method": "Same single-Brazos discharge and water-column settings as the frozen 2017 pilot, but Copernicus temperature and salinity evolve daily. Both ambient-only and ambient-plus-plume values are compared to the same QC-filtered 2 m buoy hours. Event changes subtract separate pre-event observed and source baselines.",
        "stations": stations,
        "limitations": [
            "Retrospective source salinity includes the storm response and may assimilate observations; this is not a forecast initialized before Harvey.",
            "Adding a prescribed river plume to evolving reanalysis may double-count flood freshwater already represented in that product.",
            "The upstream Brazos gauge is not a routed mouth hydrograph, and rain, other rivers, tides and storm-driven circulation are not resolved by this experiment.",
            "Two nearshore buoys are not a regional skill estimate. Peak-drop magnitudes can occur at different times; paired MAE uses common hours.",
        ],
    }
    OUTPUT.parent.mkdir(parents=True, exist_ok=True)
    OUTPUT.write_text(json.dumps(report, indent=2, allow_nan=False), encoding="utf-8")
    print(json.dumps({"stations": stations, "runtime_ms": simulation.runtime_ms, "output": str(OUTPUT)}, indent=2), flush=True)


if __name__ == "__main__":
    main()
