from __future__ import annotations

import hashlib
import json
import csv
from collections import defaultdict
from dataclasses import replace
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

import numpy as np
import xarray as xr
from scipy.ndimage import map_coordinates

from oceanlens.disaster import run_flood_plume_screening
from oceanlens.ingest import load_cf_regular_grid
from oceanlens.models import DisasterSimulationRequest, OriginKind


ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / "data/copernicus/oceanlens_harvey_brazos_20170820_20170910.nc"
DISCHARGE = ROOT / "data/validation/usgs_brazos_rosharon_08116650_harvey_2017.json"
SATELLITE = ROOT / "data/validation/smap_gulf_harvey_20170820_20170910.nc"
BUOY_FILES = (
    ROOT / "data/validation/gcoos_2017_08_sea_water_practical_salinity.csv",
    ROOT / "data/validation/gcoos_2017_09_sea_water_practical_salinity.csv",
)
BUOY_STATIONS = {"42043", "42050"}
OUTPUT = ROOT / "data/validation/harvey_brazos_2017_plume_hindcast.json"
START = date(2017, 8, 25)
END = date(2017, 9, 4)
CUBIC_FEET_TO_CUBIC_METRES = 0.028316846592


def sha256(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def hydrograph(payload: dict[str, object]) -> tuple[list[dict[str, float]], float]:
    series = next(item for item in payload["value"]["timeSeries"] if item["name"].endswith(":00003"))
    daily_cfs = {date.fromisoformat(item["dateTime"][:10]): float(item["value"]) for item in series["values"][0]["value"]}
    baseline_cfs = float(np.median([daily_cfs[date(2017, 8, 20) + timedelta(days=offset)] for offset in range(5)]))
    knots = []
    for elapsed_days in range((END - START).days + 1):
        day = START + timedelta(days=elapsed_days)
        knots.append({"elapsed_hours": float(elapsed_days * 24), "discharge_m3_s": max(0.0, daily_cfs[day] - baseline_cfs) * CUBIC_FEET_TO_CUBIC_METRES})
    return knots, baseline_cfs * CUBIC_FEET_TO_CUBIC_METRES


def score(observed: np.ndarray, predicted: np.ndarray, control: np.ndarray) -> dict[str, float | int | None]:
    valid = valid_pairs(observed, predicted, control)
    if not valid.any():
        return {"pixels": 0, "model_mae_pss": None, "control_mae_pss": None, "mae_improvement_pss": None, "model_bias_pss": None}
    residual = predicted[valid] - observed[valid]
    control_error = np.abs(control[valid] - observed[valid])
    return {
        "pixels": int(valid.sum()),
        "model_mae_pss": float(np.mean(np.abs(residual))),
        "control_mae_pss": float(np.mean(control_error)),
        "mae_improvement_pss": float(np.mean(control_error - np.abs(residual))),
        "model_bias_pss": float(np.mean(residual)),
    }


def valid_pairs(observed: np.ndarray, predicted: np.ndarray, control: np.ndarray) -> np.ndarray:
    valid = np.isfinite(observed) & np.isfinite(predicted) & np.isfinite(control)
    valid &= (observed >= 0) & (observed <= 45) & (predicted >= 0) & (predicted <= 45)
    return valid


def day_block_interval(day_improvements: list[np.ndarray], repetitions: int = 10_000) -> dict[str, object]:
    nonempty = [values for values in day_improvements if values.size]
    if len(nonempty) < 2:
        return {"observed_days": len(nonempty), "paired_pixels": sum(values.size for values in nonempty), "mae_improvement_95_interval_pss": None}
    sums = np.asarray([values.sum() for values in nonempty], dtype=float)
    counts = np.asarray([values.size for values in nonempty], dtype=int)
    sampled_days = np.random.default_rng(2017).integers(0, len(nonempty), size=(repetitions, len(nonempty)))
    means = sums[sampled_days].sum(axis=1) / counts[sampled_days].sum(axis=1)
    return {
        "observed_days": len(nonempty),
        "paired_pixels": int(counts.sum()),
        "mae_improvement_95_interval_pss": np.quantile(means, [0.025, 0.975]).tolist(),
        "method": "Paired absolute-error difference, resampling observed days with replacement; pixel count weights each day",
        "interpretation": "Descriptive temporal-block interval only; eight days, spatially correlated pixels and systematic errors prevent calibrated forecast confidence",
    }


def load_buoy_salinity(paths: tuple[Path, ...]) -> dict[str, dict[str, object]]:
    baseline_values: dict[str, list[float]] = defaultdict(list)
    hourly_values: dict[str, dict[datetime, list[float]]] = defaultdict(lambda: defaultdict(list))
    locations: dict[str, tuple[float, float, float]] = {}
    rejected: dict[str, int] = defaultdict(int)
    for path in paths:
        with path.open(newline="", encoding="utf-8") as stream:
            for row in csv.DictReader(stream):
                station = (row.get("platform") or "").split(":")[-1]
                if station not in BUOY_STATIONS:
                    continue
                try:
                    instant = datetime.fromisoformat(row["date"].replace("Z", "+00:00"))
                    salinity = float(row["sea_water_practical_salinity"])
                    latitude = float(row["latitude"])
                    longitude = float(row["longitude"])
                    depth = float(row["vertical_datum"])
                except (ValueError, TypeError, KeyError, AttributeError):
                    rejected[station] += 1
                    continue
                flag = (row.get("qcFlag ") or row.get("qcFlag") or "").strip()
                if not 0 <= salinity <= 45 or len(flag) < 8 or any(value in "34" for value in flag[:8]):
                    rejected[station] += 1
                    continue
                locations[station] = (latitude, longitude, depth)
                if date(2017, 8, 22) <= instant.date() <= date(2017, 8, 24):
                    baseline_values[station].append(salinity)
                if START <= instant.date() <= END:
                    hourly_values[station][instant.replace(minute=0, second=0, microsecond=0)].append(salinity)
    result = {}
    for station in sorted(BUOY_STATIONS):
        if not baseline_values[station] or not hourly_values[station]:
            continue
        result[station] = {
            "latitude": locations[station][0],
            "longitude": locations[station][1],
            "sensor_depth_m": locations[station][2],
            "pre_event_median_pss": float(np.median(baseline_values[station])),
            "hourly": [(instant, float(np.median(values))) for instant, values in sorted(hourly_values[station].items())],
            "rejected_rows": rejected[station],
        }
    return result


def score_buoy_salinity(
    buoys: dict[str, dict[str, object]],
    frames: np.ndarray | None,
    bounds: dict[str, float] | None,
    source: xr.Dataset,
    baseline_index: int,
    *,
    depth_matched_samples: dict[str, list[dict[str, float | int | None]]] | None = None,
) -> dict[str, dict[str, object]]:
    origin = datetime.combine(START, datetime.min.time(), tzinfo=timezone.utc)
    result = {}
    for station, record in buoys.items():
        latitude = float(record["latitude"])
        longitude = float(record["longitude"])
        observations = record["hourly"]
        elapsed = np.asarray([(instant - origin).total_seconds() / 3_600 for instant, _ in observations])
        observed = np.asarray([value for _, value in observations])
        if depth_matched_samples is None:
            if frames is None or bounds is None:
                raise ValueError("Surface buoy scoring requires gridded frames and bounds")
            latitude_step = (bounds["north"] - bounds["south"]) / frames.shape[1]
            longitude_step = (bounds["east"] - bounds["west"]) / frames.shape[2]
            row = (latitude - bounds["south"]) / latitude_step - 0.5
            column = (longitude - bounds["west"]) / longitude_step - 0.5
            predicted = map_coordinates(frames, np.stack((elapsed, np.full_like(elapsed, row), np.full_like(elapsed, column))), order=1, mode="constant", cval=np.nan, prefilter=False)
            control_value = float(source.so.isel(time=baseline_index, depth=0).interp(latitude=latitude, longitude=longitude).item())
        else:
            hourly_samples = {
                int(item["elapsed_seconds"]): item["salinity_pss"]
                for item in depth_matched_samples.get(station, [])
            }
            predicted = np.asarray([
                float(value) if (value := hourly_samples.get(int(hour * 3_600))) is not None else np.nan
                for hour in elapsed
            ])
            control_value = float(source.so.isel(time=baseline_index).interp(depth=float(record["sensor_depth_m"]), latitude=latitude, longitude=longitude).item())
        control = np.full_like(observed, control_value)
        valid = valid_pairs(observed, predicted, control)
        if not valid.any():
            result[station] = {"paired_hours": 0, "sensor_depth_m": record["sensor_depth_m"], "rejected_rows": record["rejected_rows"]}
            continue
        observed_change = observed[valid] - float(record["pre_event_median_pss"])
        predicted_change = predicted[valid] - control_value
        station_score = score(observed, predicted, control)
        change_error = np.abs(predicted_change - observed_change)
        control_change_error = np.abs(observed_change)
        result[station] = {
            "location": [latitude, longitude],
            "sensor_depth_m": record["sensor_depth_m"],
            "pre_event_median_pss": record["pre_event_median_pss"],
            "rejected_rows": record["rejected_rows"],
            "paired_hours": int(valid.sum()),
            "raw_salinity": station_score,
            "event_change": {
                "model_mae_pss": float(np.mean(change_error)),
                "control_mae_pss": float(np.mean(control_change_error)),
                "mae_improvement_pss": float(np.mean(control_change_error - change_error)),
                "model_bias_pss": float(np.mean(predicted_change - observed_change)),
            },
            "observed_minimum_change_pss": float(np.min(observed_change)),
            "predicted_minimum_change_pss": float(np.min(predicted_change)),
        }
    return result


def main() -> None:
    for path in (SOURCE, DISCHARGE, SATELLITE, *BUOY_FILES):
        if not path.is_file():
            raise FileNotFoundError(f"Download required historical source first: {path}")
    knots, baseline_discharge = hydrograph(json.loads(DISCHARGE.read_text(encoding="utf-8")))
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
    frozen = replace(
        original,
        temperature=np.broadcast_to(original.temperature[baseline_index], original.temperature.shape).copy(),
        salinity=np.broadcast_to(original.salinity[baseline_index], original.salinity.shape).copy(),
    )
    release_latitude = 28.88
    release_longitude = -95.20
    latitude_index = int(np.argmin(abs(frozen.latitudes - release_latitude)))
    longitude_index = int(np.argmin(abs(frozen.longitudes - release_longitude)))
    river_temperature = float(frozen.temperature[baseline_index, 0, latitude_index, longitude_index])
    if not np.isfinite(river_temperature):
        raise ValueError("The selected Brazos release has no source-water support")
    request = DisasterSimulationRequest(
        dataset_id=frozen.summary.id,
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
    simulation = run_flood_plume_screening(
        frozen, request,
        validation_points={
            station: (float(record["latitude"]), float(record["longitude"]), float(record["sensor_depth_m"]))
            for station, record in buoys.items()
        },
    )
    fields = simulation.manifest["plume_fields"]
    frame_stack = np.asarray([[np.nan if value is None else value for value in frame["salinity_pss"]] for frame in fields["frames"]], dtype=np.float32)
    frame_stack = frame_stack.reshape(len(fields["frames"]), fields["height"], fields["width"])
    bounds = fields["bounds"]
    latitude_step = (bounds["north"] - bounds["south"]) / fields["height"]
    longitude_step = (bounds["east"] - bounds["west"]) / fields["width"]
    daily = []
    observed_all = []
    predicted_all = []
    control_all = []
    day_improvements = []
    with xr.open_dataset(SOURCE) as source, xr.open_dataset(SATELLITE) as satellite:
        control_grid = source.so.isel(time=baseline_index, depth=0).interp(latitude=satellite.latitude, longitude=satellite.longitude).values
        latitude_mesh, longitude_mesh = np.meshgrid(satellite.latitude.values, satellite.longitude.values, indexing="ij")
        latitude_coordinate = (latitude_mesh - bounds["south"]) / latitude_step - 0.5
        longitude_coordinate = (longitude_mesh - bounds["west"]) / longitude_step - 0.5
        origin = np.datetime64(START.isoformat() + "T00:00:00", "s")
        for instant in satellite.time.values:
            day = date.fromisoformat(str(np.datetime_as_string(instant, unit="D")))
            if day < START or day > END:
                continue
            observed = satellite.sss.sel(time=instant).squeeze(drop=True).values
            pixel_time = satellite.l2_time.sel(time=instant).squeeze(drop=True).values
            valid_time = ~np.isnat(pixel_time)
            elapsed_hours = np.full(pixel_time.shape, np.nan)
            elapsed_hours[valid_time] = (pixel_time[valid_time].astype("datetime64[s]") - origin).astype("timedelta64[s]").astype(float) / 3_600
            coordinates = np.stack((elapsed_hours.ravel(), latitude_coordinate.ravel(), longitude_coordinate.ravel()))
            predicted = map_coordinates(frame_stack, coordinates, order=1, mode="constant", cval=np.nan, prefilter=False).reshape(observed.shape)
            valid_event_time = valid_time & (elapsed_hours >= 0) & (elapsed_hours <= 240)
            predicted[~valid_event_time] = np.nan
            daily.append({"date": day.isoformat(), **score(observed, predicted, control_grid)})
            valid = valid_pairs(observed, predicted, control_grid)
            day_improvements.append((np.abs(control_grid - observed) - np.abs(predicted - observed))[valid])
            observed_all.append(observed)
            predicted_all.append(predicted)
            control_all.append(control_grid)
        buoy_scores = score_buoy_salinity(buoys, frame_stack, bounds, source, baseline_index, depth_matched_samples=fields["validation_samples"])
        surface_buoy_scores = score_buoy_salinity(buoys, frame_stack, bounds, source, baseline_index)
    pooled = score(np.stack(observed_all), np.stack(predicted_all), np.stack(control_all))
    report = {
        "case": "Hurricane Harvey 2017, Brazos River near Rosharon to Gulf of Mexico",
        "source": {"url": "https://data.marine.copernicus.eu/product/GLOBAL_MULTIYEAR_PHY_001_030/services", "dataset_id": "cmems_mod_glo_phy_my_0.083deg_P1D-m", "sha256": sha256(SOURCE)},
        "discharge": {"url": "https://waterservices.usgs.gov/nwis/dv/?format=json&sites=08116650&startDT=2017-08-20&endDT=2017-09-10&parameterCd=00060", "station": "USGS 08116650, Brazos River near Rosharon", "sha256": sha256(DISCHARGE), "pre_event_baseline_m3_s": baseline_discharge, "excess_discharge_schedule": knots},
        "satellite": {"url": "https://coastwatch.noaa.gov/erddap/griddap/noaacwSMAPsssDaily.html", "sha256": sha256(SATELLITE), "variable": "SMAP sea-surface salinity, 0.25-degree daily composite"},
        "experiment": {"start": START.isoformat(), "end": END.isoformat(), "release": [release_latitude, release_longitude], "baseline": "Copernicus salinity and temperature frozen at 24 August, currents evolve with retrospective reanalysis", "discharge_method": "Piecewise-linear daily excess over 20–24 August USGS mean-discharge median", "display_particle_release_schedule": simulation.manifest["release_schedule"], "mixing_depth_m": request.mixing_depth_m, "horizontal_diffusivity_m2_s": request.horizontal_diffusivity_m2_s, "vertical_diffusivity_m2_s": request.vertical_diffusivity_m2_s, "released_volume_m3": simulation.manifest["flood_volume_m3"], "runtime_ms": simulation.runtime_ms},
        "daily": daily,
        "pooled": pooled,
        "sampling_uncertainty": day_block_interval(day_improvements),
        "in_situ_buoys": {
            "source_url": "https://data.gcoos.org/data/waf/csv_by_observation/2017/",
            "sha256_by_month": {path.name: sha256(path) for path in BUOY_FILES},
            "stations": buoy_scores,
            "surface_reference_stations": surface_buoy_scores,
            "method": "GCOOS half-hourly salinity is filtered by QC and physical range, reduced to hourly medians, and withheld from OceanLens input. Station salinity is sampled from the unquantized modeled water column at each sensor's 2 m depth. A 22–24 August buoy median anchors the event-change comparison; the depth-matched frozen Copernicus 24 August field is the no-release control. The former surface-layer comparison is retained separately for audit.",
        },
        "limitations": [
            "This is a retrospective transport hindcast with reanalysis currents, not a forecast initialized before Harvey.",
            "The upstream Rosharon daily discharge is not measured discharge at the sea mouth; routing lag and intervening inputs are not resolved.",
            "USGS local-day means are aligned to UTC source days for this screening case; a subdaily timing uncertainty remains.",
            "Pre-event source salinity is frozen so the event freshwater is not added to an already evolving salinity plume; weather, tides, storm surge and flood-driven circulation remain absent.",
            "SMAP near-coast retrievals and storm rain may be contaminated; pixel quality flags and source-assimilation independence were not audited.",
            "TABS buoys measured salinity at 2 m while the reported model map is a surface layer. Station 42049 had extensive QC/range failures and is excluded; nearby rivers, direct rainfall and storm mixing can affect 42043 and 42050 independently of Brazos discharge.",
            "Scored pixels share a satellite footprint and source errors; their number is not an independent sample count. Model-domain restriction does not assess plume extent outside the mapped domain.",
        ],
    }
    OUTPUT.parent.mkdir(parents=True, exist_ok=True)
    OUTPUT.write_text(json.dumps(report, indent=2), encoding="utf-8")
    print(json.dumps({"pooled": pooled, "daily": daily, "runtime_ms": simulation.runtime_ms, "output": str(OUTPUT)}, indent=2), flush=True)


if __name__ == "__main__":
    main()
