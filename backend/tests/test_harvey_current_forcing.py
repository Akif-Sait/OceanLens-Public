from __future__ import annotations

import importlib.util
import sys
from datetime import date, timedelta
from pathlib import Path

import numpy as np
import pytest


SCRIPT = Path(__file__).resolve().parents[2] / "scripts/compare_harvey_current_forcing.py"
sys.path.insert(0, str(SCRIPT.parents[1]))
SPEC = importlib.util.spec_from_file_location("compare_harvey_current_forcing", SCRIPT)
assert SPEC and SPEC.loader
MODULE = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(MODULE)


def test_cached_hycom_days_check_clock_and_remove_fill_values(tmp_path, monkeypatch) -> None:
    monkeypatch.setattr(MODULE, "OUTPUT", tmp_path / "comparison.json")
    for day_offset in range((MODULE.END - MODULE.START).days + 1):
        day = MODULE.START + timedelta(days=day_offset)
        times = (day - date(1900, 12, 31)).days + np.arange(24) / 24
        eastward = np.full((24, 2, 2), 0.2, dtype=np.float32)
        northward = np.full((24, 2, 2), 0.1, dtype=np.float32)
        eastward[0, 0, 0] = 1.267651e30
        np.savez_compressed(tmp_path / f"hycom_gomb004_harvey_{day.isoformat()}_surface.npz", latitudes=np.array([28.0, 28.1]), longitudes=np.array([-95.0, -94.9]), eastward=eastward, northward=northward, source_times=times)
    _, _, eastward, northward, sources = MODULE.load_hycom_days()
    assert eastward.shape == (264, 2, 2)
    assert northward.shape == eastward.shape
    assert np.isnan(eastward[0, 0, 0])
    assert len(sources) == 11
    corrupted = tmp_path / f"hycom_gomb004_harvey_{MODULE.START.isoformat()}_surface.npz"
    with np.load(corrupted) as chunk:
        contents = {name: chunk[name].copy() for name in chunk.files}
    contents["source_times"] += 1
    np.savez_compressed(corrupted, **contents)
    with pytest.raises(ValueError, match="time axis"):
        MODULE.load_hycom_days()
    contents["source_times"] -= 1
    contents["eastward"] = contents["eastward"][:23]
    np.savez_compressed(corrupted, **contents)
    with pytest.raises(ValueError, match="incomplete"):
        MODULE.load_hycom_days()


def test_hycom_regrid_preserves_linear_field_and_missing_support() -> None:
    source = np.array([[[1.0, 3.0], [3.0, 5.0]]], dtype=np.float32)
    values = MODULE.regrid_hours(source, np.array([0.0, 1.0]), np.array([0.0, 1.0]), np.array([0.5, 2.0]), np.array([0.5]))
    assert values.shape == (1, 2, 1)
    assert values[0, 0, 0] == pytest.approx(3.0)
    assert np.isnan(values[0, 1, 0])
