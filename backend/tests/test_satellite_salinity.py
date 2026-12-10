from importlib.util import module_from_spec, spec_from_file_location
from pathlib import Path

import numpy as np
import pytest
import xarray as xr


module_path = Path(__file__).resolve().parents[2] / "scripts/validate_satellite_salinity.py"
module_spec = spec_from_file_location("validate_satellite_salinity", module_path)
assert module_spec is not None and module_spec.loader is not None
satellite_validation = module_from_spec(module_spec)
module_spec.loader.exec_module(satellite_validation)
compare = satellite_validation.compare
metrics = satellite_validation.metrics


def test_metrics_only_scores_finite_valid_pairs():
    observed = np.array([[30.0, np.nan], [32.0, 34.0]])
    modelled = np.array([[31.0, 40.0], [33.0, 20.0]])
    scored = metrics(observed, modelled, np.array([[True, True], [True, False]]))
    assert scored == {"cells": 2, "mean_bias_pss": 1.0, "mean_absolute_error_pss": 1.0, "rmse_pss": 1.0}


def test_collocation_uses_each_satellite_pixels_observation_time():
    source_times = np.array(["2026-09-21T00:00", "2026-09-21T12:00"], dtype="datetime64[m]")
    source = xr.Dataset(
        {"so": (("time", "depth", "latitude", "longitude"), np.stack((np.full((1, 3, 3), 30.0), np.full((1, 3, 3), 34.0))))},
        coords={"time": source_times, "depth": [0.5], "latitude": [0.0, 1.0, 2.0], "longitude": [10.0, 11.0, 12.0]},
    )
    pixel_times = np.array([["2026-09-21T06:00", "2026-09-21T12:00"], ["2026-09-21T06:00", "NaT"]], dtype="datetime64[m]")
    satellite = xr.Dataset(
        {
            "sss": (("time", "altitude", "latitude", "longitude"), np.array([[[[32.0, 34.0], [32.0, 20.0]]]])),
            "l2_time": (("time", "altitude", "latitude", "longitude"), pixel_times[None, None]),
        },
        coords={"time": [np.datetime64("2026-09-21T06:00")], "altitude": [0], "latitude": [0.5, 1.5], "longitude": [10.5, 11.5]},
    )
    report = compare(source, satellite, offshore_distance_km=0)
    assert report["pooled_all_collocated"]["cells"] == 3
    assert report["pooled_all_collocated"]["rmse_pss"] == pytest.approx(0)
    assert report["pooled_offshore_at_least_50_km"]["cells"] == 3


def test_offshore_split_excludes_source_coverage_edges():
    coordinates = np.arange(5, dtype=float)
    source = xr.Dataset(
        {"so": (("time", "depth", "latitude", "longitude"), np.full((2, 1, 5, 5), 35.0))},
        coords={"time": np.array(["2026-09-21T00:00", "2026-09-21T12:00"], dtype="datetime64[m]"), "depth": [0.5], "latitude": coordinates, "longitude": coordinates},
    )
    satellite = xr.Dataset(
        {"sss": (("time", "altitude", "latitude", "longitude"), np.full((1, 1, 5, 5), 35.0)), "l2_time": (("time", "altitude", "latitude", "longitude"), np.full((1, 1, 5, 5), np.datetime64("2026-09-21T06:00")))},
        coords={"time": [np.datetime64("2026-09-21T06:00")], "altitude": [0], "latitude": coordinates, "longitude": coordinates},
    )
    report = compare(source, satellite, offshore_distance_km=150)
    assert report["pooled_all_collocated"]["cells"] == 25
    assert report["pooled_offshore_at_least_50_km"]["cells"] == 9
