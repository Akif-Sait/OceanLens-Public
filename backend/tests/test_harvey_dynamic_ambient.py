from __future__ import annotations

from importlib import import_module
from pathlib import Path

import numpy as np
import pytest


@pytest.fixture
def paired_scores(monkeypatch):
    monkeypatch.syspath_prepend(str(Path(__file__).resolve().parents[2]))
    return import_module("scripts.compare_harvey_dynamic_ambient").paired_scores


def test_dynamic_ambient_comparison_pairs_all_three_series(paired_scores) -> None:
    observed = np.asarray([34.0, 24.0, np.nan])
    ambient = np.asarray([33.0, 30.0, 31.0])
    plume = np.asarray([33.0, 25.0, 2.0])
    scores = paired_scores(observed, ambient, plume, 34.0, 33.0)
    assert scores["paired_hours"] == 2
    assert scores["ambient_mae_pss"] == 3.5
    assert scores["plume_mae_pss"] == 1.0
    assert scores["mae_improvement_pss"] == 2.5
    assert scores["ambient_event_change_mae_pss"] == 3.5
    assert scores["plume_event_change_mae_pss"] == 1.0
    assert scores["mean_plume_increment_pss"] == -2.5


def test_dynamic_ambient_comparison_rejects_missing_support(paired_scores) -> None:
    scores = paired_scores(np.asarray([30.0]), np.asarray([30.0]), np.asarray([np.nan]), 31.0, 31.0)
    assert scores["paired_hours"] == 0
    assert scores["mae_improvement_pss"] is None


def test_day_block_interval_keeps_hours_grouped(monkeypatch) -> None:
    from datetime import datetime, timezone

    monkeypatch.syspath_prepend(str(Path(__file__).resolve().parents[2]))
    interval = import_module("scripts.compare_harvey_dynamic_ambient").day_block_interval
    instants = [datetime(2017, 8, day, hour, tzinfo=timezone.utc) for day in (25, 26) for hour in (0, 1)]
    result = interval(instants, np.asarray([20.0] * 4), np.asarray([25.0] * 4), np.asarray([22.0] * 4), repetitions=100)
    assert result["observed_days"] == 2
    assert result["paired_hours"] == 4
    assert result["mae_improvement_95_interval_pss"] == [3.0, 3.0]
