from __future__ import annotations

from importlib import import_module
from pathlib import Path

import numpy as np
import pytest


@pytest.fixture
def paired_metrics(monkeypatch):
    monkeypatch.syspath_prepend(str(Path(__file__).resolve().parents[2]))
    return import_module("scripts.diagnose_harvey_source_salinity").paired_metrics


def test_paired_source_salinity_metrics_use_separate_pre_event_baselines(paired_metrics) -> None:
    observed = np.asarray([35.0, 30.0, 200.0, np.nan])
    modeled = np.asarray([34.0, 33.0, 10.0, 20.0])
    metrics = paired_metrics(observed, modeled, 35.0, 34.0)
    assert metrics["paired_hours"] == 2
    assert metrics["raw_mae_pss"] == 2.0
    assert metrics["event_change_mae_pss"] == 2.0
    assert metrics["observed_peak_drop_pss"] == 5.0
    assert metrics["modeled_peak_drop_pss"] == 1.0


def test_paired_source_salinity_metrics_do_not_invent_missing_pairs(paired_metrics) -> None:
    metrics = paired_metrics(np.asarray([np.nan]), np.asarray([35.0]), 34.0, 34.0)
    assert metrics["paired_hours"] == 0
    assert metrics["event_change_mae_pss"] is None


def test_source_time_offset_collocates_physical_noon(monkeypatch) -> None:
    from importlib import import_module

    import xarray as xr

    monkeypatch.syspath_prepend(str(Path(__file__).resolve().parents[2]))
    collocate = import_module("scripts.diagnose_harvey_source_salinity").collocate_at_offset
    point = xr.DataArray([10.0, 20.0], coords={"time": np.asarray(["2017-08-25", "2017-08-26"], dtype="datetime64[h]")}, dims="time")
    observed_instants = np.asarray(["2017-08-25T12"], dtype="datetime64[h]")
    assert collocate(point, observed_instants, 0).tolist() == [15.0]
    assert collocate(point, observed_instants, 12).tolist() == [10.0]
