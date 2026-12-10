from importlib.util import module_from_spec, spec_from_file_location
from pathlib import Path

import numpy as np
import pytest
import xarray as xr

from oceanlens.disaster import _sample_column_salinity


module_path = Path(__file__).resolve().parents[2] / "scripts/validate_harvey_case.py"
module_spec = spec_from_file_location("validate_harvey_case", module_path)
assert module_spec is not None and module_spec.loader is not None
harvey = module_from_spec(module_spec)
module_spec.loader.exec_module(harvey)


def test_day_block_interval_resamples_days_not_pixels() -> None:
    interval = harvey.day_block_interval([np.full(100, 1.0), np.full(100, -1.0)])
    assert interval["observed_days"] == 2
    assert interval["paired_pixels"] == 200
    assert interval["mae_improvement_95_interval_pss"] == pytest.approx([-1.0, 1.0])


def test_day_block_interval_rejects_single_observed_day() -> None:
    interval = harvey.day_block_interval([np.empty(0), np.array([0.5])])
    assert interval["observed_days"] == 1
    assert interval["mae_improvement_95_interval_pss"] is None


def test_harvey_score_excludes_invalid_satellite_pairs() -> None:
    observed = np.array([30.0, np.nan, 50.0])
    predicted = np.array([31.0, 30.0, 30.0])
    control = np.array([32.0, 30.0, 30.0])
    assert harvey.score(observed, predicted, control)["mae_improvement_pss"] == pytest.approx(1.0)


def test_buoy_loader_filters_failed_qc_and_uses_pre_event_baseline(tmp_path: Path) -> None:
    source = tmp_path / "buoy.csv"
    source.write_text(
        "network,platform,latitude,longitude,date,vertical_datum,sea_water_practical_salinity,qcFlag \n"
        "TABS,ioos:station:wmo:42043,28.98,-94.92,2017-08-23T00:00:00Z,2,34,11111222\n"
        "TABS,ioos:station:wmo:42043,28.98,-94.92,2017-08-24T00:00:00Z,2,35,11111222\n"
        "TABS,ioos:station:wmo:42043,28.98,-94.92,2017-08-25T00:00:00Z,2,33,11111222\n"
        "TABS,ioos:station:wmo:42043,28.98,-94.92,2017-08-25T00:30:00Z,2,31,11111222\n"
        "TABS,ioos:station:wmo:42043,28.98,-94.92,2017-08-25T01:00:00Z,2,-0.02,11144222\n",
        encoding="utf-8",
    )
    station = harvey.load_buoy_salinity((source,))["42043"]
    assert station["pre_event_median_pss"] == pytest.approx(34.5)
    assert station["hourly"][0][1] == pytest.approx(32)
    assert station["rejected_rows"] == 1


def test_buoy_event_change_scores_negative_salinity_anomalies() -> None:
    source = xr.Dataset(
        {"so": (("time", "depth", "latitude", "longitude"), np.full((1, 1, 2, 2), 34.0))},
        coords={"time": [np.datetime64("2017-08-24")], "depth": [0.5], "latitude": [0.5, 1.5], "longitude": [0.5, 1.5]},
    )
    hourly = [(harvey.datetime(2017, 8, 25, hour, tzinfo=harvey.timezone.utc), 34.0 - hour * 2) for hour in range(2)]
    buoys = {"42043": {"latitude": 0.5, "longitude": 0.5, "sensor_depth_m": 2.0, "pre_event_median_pss": 34.0, "hourly": hourly, "rejected_rows": 0}}
    frames = np.stack((np.full((2, 2), 34.0), np.full((2, 2), 33.0)))
    result = harvey.score_buoy_salinity(buoys, frames, {"south": 0, "north": 2, "west": 0, "east": 2}, source, 0)["42043"]
    assert result["paired_hours"] == 2
    assert result["event_change"]["model_mae_pss"] == pytest.approx(0.5)
    assert result["event_change"]["control_mae_pss"] == pytest.approx(1.0)


def test_unquantized_column_sample_uses_sensor_depth_and_wet_support() -> None:
    ambient = np.full((2, 2, 2), 35.0)
    freshwater = np.zeros_like(ambient)
    freshwater[0] = 1.0
    volumes = np.ones_like(ambient)
    wet = np.ones_like(ambient, dtype=bool)
    result = _sample_column_salinity(ambient, freshwater, volumes, wet, np.array([1.5, 2.5]), 0.0, 0.5, 0.5, 2.0)
    assert result == pytest.approx(26.25)
    wet[1] = False
    assert _sample_column_salinity(ambient, freshwater, volumes, wet, np.array([1.5, 2.5]), 0.0, 0.5, 0.5, 2.0) is None


def test_buoy_depth_matched_score_uses_depth_control_and_hourly_samples() -> None:
    source = xr.Dataset(
        {"so": (("time", "depth", "latitude", "longitude"), np.stack((np.full((2, 2), 34.0), np.full((2, 2), 32.0)))[None])},
        coords={"time": [np.datetime64("2017-08-24")], "depth": [1.0, 3.0], "latitude": [0.5, 1.5], "longitude": [0.5, 1.5]},
    )
    hourly = [(harvey.datetime(2017, 8, 25, hour, tzinfo=harvey.timezone.utc), value) for hour, value in enumerate((33.0, 32.0))]
    buoys = {"42043": {"latitude": 0.5, "longitude": 0.5, "sensor_depth_m": 2.0, "pre_event_median_pss": 33.0, "hourly": hourly, "rejected_rows": 0}}
    samples = {"42043": [{"elapsed_seconds": 0, "salinity_pss": 33.0}, {"elapsed_seconds": 3_600, "salinity_pss": 32.0}]}
    result = harvey.score_buoy_salinity(buoys, np.zeros((2, 2, 2)), {"south": 0, "north": 2, "west": 0, "east": 2}, source, 0, depth_matched_samples=samples)["42043"]
    assert result["paired_hours"] == 2
    assert result["raw_salinity"]["model_mae_pss"] == pytest.approx(0)
    assert result["event_change"]["control_mae_pss"] == pytest.approx(0.5)
