from __future__ import annotations

import json
from dataclasses import replace
from pathlib import Path

import numpy as np
import xarray as xr

from oceanlens.disaster import run_flood_plume_screening
from oceanlens.ingest import load_cf_regular_grid
from oceanlens.models import DisasterSimulationRequest, OriginKind
from scripts.validate_harvey_case import (
    BUOY_FILES, DISCHARGE, OUTPUT as BASELINE_OUTPUT, SOURCE,
    START, hydrograph, load_buoy_salinity, score_buoy_salinity, sha256,
)


OUTPUT = Path(__file__).resolve().parents[1] / "data/validation/harvey_brazos_2017_input_sensitivity.json"


def delayed_outlet_ramp(base: DisasterSimulationRequest, delay_hours: float) -> list[dict[str, float]]:
    if base.discharge_schedule is None or not 0 < delay_hours <= base.scenario_duration_hours:
        raise ValueError("A measured hydrograph and an in-window positive delay are required")
    horizon = base.scenario_duration_hours
    original = base.discharge_schedule
    schedule = [
        {"elapsed_hours": 0.0, "discharge_m3_s": 0.0},
        {"elapsed_hours": delay_hours, "discharge_m3_s": original[0].discharge_m3_s},
    ]
    schedule.extend(
        {"elapsed_hours": knot.elapsed_hours + delay_hours, "discharge_m3_s": knot.discharge_m3_s}
        for knot in original[1:] if knot.elapsed_hours + delay_hours < horizon
    )
    if schedule[-1]["elapsed_hours"] < horizon:
        source_hour = horizon - delay_hours
        for earlier, later in zip(original, original[1:]):
            if earlier.elapsed_hours <= source_hour <= later.elapsed_hours:
                fraction = (source_hour - earlier.elapsed_hours) / (later.elapsed_hours - earlier.elapsed_hours)
                discharge = earlier.discharge_m3_s + fraction * (later.discharge_m3_s - earlier.discharge_m3_s)
                schedule.append({"elapsed_hours": horizon, "discharge_m3_s": discharge})
                break
        else:
            raise ValueError("The measured hydrograph does not cover the delayed scenario horizon")
    return schedule


def member_requests(base: DisasterSimulationRequest) -> dict[str, DisasterSimulationRequest]:
    if base.discharge_schedule is None:
        raise ValueError("The historical input test requires a measured hydrograph")
    return {
        "half_upstream_excess": DisasterSimulationRequest(**{
            **base.model_dump(),
            "discharge_schedule": [
                {"elapsed_hours": knot.elapsed_hours, "discharge_m3_s": knot.discharge_m3_s * 0.5}
                for knot in base.discharge_schedule
            ],
        }),
        "double_upstream_excess": DisasterSimulationRequest(**{
            **base.model_dump(),
            "discharge_schedule": [
                {"elapsed_hours": knot.elapsed_hours, "discharge_m3_s": knot.discharge_m3_s * 2}
                for knot in base.discharge_schedule
            ],
        }),
        "mixing_5m": DisasterSimulationRequest(**{**base.model_dump(), "mixing_depth_m": 5}),
        "mixing_20m": DisasterSimulationRequest(**{**base.model_dump(), "mixing_depth_m": 20}),
        "outlet_ramp_12h": DisasterSimulationRequest(**{**base.model_dump(), "discharge_schedule": delayed_outlet_ramp(base, 12)}),
        "outlet_ramp_24h": DisasterSimulationRequest(**{**base.model_dump(), "discharge_schedule": delayed_outlet_ramp(base, 24)}),
    }


def station_summary(members: dict[str, dict[str, object]], baseline: dict[str, object]) -> dict[str, dict[str, object]]:
    names = sorted(baseline)
    result = {}
    for station in names:
        original = baseline[station]
        comparison = {name: member[station] for name, member in members.items()}
        if any(item["paired_hours"] != original["paired_hours"] for item in comparison.values()):
            raise ValueError(f"Input test changed the paired observation hours at station {station}")
        improvements = [item["event_change"]["mae_improvement_pss"] for item in comparison.values()]
        drops = [-item["predicted_minimum_change_pss"] for item in comparison.values()]
        result[station] = {
            "paired_hours": original["paired_hours"],
            "observed_largest_drop_pss": -original["observed_minimum_change_pss"],
            "baseline_model_largest_drop_pss": -original["predicted_minimum_change_pss"],
            "tested_model_largest_drop_range_pss": [float(min(drops)), float(max(drops))],
            "baseline_mae_improvement_pss": original["event_change"]["mae_improvement_pss"],
            "tested_mae_improvement_range_pss": [float(min(improvements)), float(max(improvements))],
        }
    return result


def main() -> None:
    for path in (SOURCE, DISCHARGE, BASELINE_OUTPUT, *BUOY_FILES):
        if not path.is_file():
            raise FileNotFoundError(path)
    baseline = json.loads(BASELINE_OUTPUT.read_text(encoding="utf-8"))
    if baseline["source"]["sha256"] != sha256(SOURCE) or baseline["discharge"]["sha256"] != sha256(DISCHARGE):
        raise ValueError("The baseline report and input-test source files do not match")
    knots, _ = hydrograph(json.loads(DISCHARGE.read_text(encoding="utf-8")))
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
    release_latitude, release_longitude = baseline["experiment"]["release"]
    latitude_index = int(np.argmin(abs(frozen.latitudes - release_latitude)))
    longitude_index = int(np.argmin(abs(frozen.longitudes - release_longitude)))
    river_temperature = float(frozen.temperature[baseline_index, 0, latitude_index, longitude_index])
    base_request = DisasterSimulationRequest(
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
        horizontal_diffusivity_m2_s=baseline["experiment"]["horizontal_diffusivity_m2_s"],
        vertical_diffusivity_m2_s=baseline["experiment"]["vertical_diffusivity_m2_s"],
        mixing_depth_m=baseline["experiment"]["mixing_depth_m"],
        particle_count=100,
        displayed_particle_limit=100,
    )
    buoys = load_buoy_salinity(BUOY_FILES)
    points = {
        station: (float(record["latitude"]), float(record["longitude"]), float(record["sensor_depth_m"]))
        for station, record in buoys.items()
    }
    members = {}
    with xr.open_dataset(SOURCE) as source:
        for name, request in member_requests(base_request).items():
            simulation = run_flood_plume_screening(frozen, request, validation_points=points)
            scores = score_buoy_salinity(
                buoys, None, None, source, baseline_index,
                depth_matched_samples=simulation.manifest["plume_fields"]["validation_samples"],
            )
            members[name] = {
                "inputs": {
                    "mixing_depth_m": request.mixing_depth_m,
                    "discharge_multiplier": {"half_upstream_excess": 0.5, "double_upstream_excess": 2.0}.get(name, 1.0),
                    "outlet_ramp_delay_hours": {"outlet_ramp_12h": 12, "outlet_ramp_24h": 24}.get(name, 0),
                    "released_volume_m3": simulation.manifest["flood_volume_m3"],
                    "horizontal_diffusivity_m2_s": request.horizontal_diffusivity_m2_s,
                    "vertical_diffusivity_m2_s": request.vertical_diffusivity_m2_s,
                },
                "stations": scores,
                "runtime_ms": simulation.runtime_ms,
            }
            print(f"{name}: " + ", ".join(
                f"{station} model drop {-record['predicted_minimum_change_pss']:.3f} PSS"
                for station, record in scores.items()
            ), flush=True)
    report = {
        "case": baseline["case"],
        "source_sha256": sha256(SOURCE),
        "discharge_sha256": sha256(DISCHARGE),
        "buoy_sha256_by_month": {path.name: sha256(path) for path in BUOY_FILES},
        "baseline_stations": baseline["in_situ_buoys"]["stations"],
        "members": members,
        "summary": station_summary({name: member["stations"] for name, member in members.items()}, baseline["in_situ_buoys"]["stations"]),
        "interpretation": "Six predeclared one-at-a-time input stress tests, not a probability distribution or calibrated confidence interval. Buoy observations were withheld from the runs and used only for evaluation. The 12/24-hour outlet-ramp delays are hypothetical, not measured routing; each starts at zero discharge, ramps to the upstream first value, and truncates volume at the common 240-hour horizon. Their delivered volume is reported per member. The chosen ranges do not represent measured discharge-routing or mixing uncertainty. These retrospective reanalysis-current hindcasts are not forecasts.",
    }
    OUTPUT.parent.mkdir(parents=True, exist_ok=True)
    OUTPUT.write_text(json.dumps(report, indent=2), encoding="utf-8")
    print(json.dumps({"summary": report["summary"], "output": str(OUTPUT)}, indent=2), flush=True)


if __name__ == "__main__":
    main()
