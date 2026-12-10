from __future__ import annotations

import importlib.util
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

import numpy as np


SCRIPT = Path(__file__).resolve().parents[2] / "scripts/test_harvey_current_correction.py"
sys.path.insert(0, str(SCRIPT.parents[1]))
SPEC = importlib.util.spec_from_file_location("test_harvey_current_correction_script", SCRIPT)
assert SPEC and SPEC.loader
MODULE = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(MODULE)


def test_correction_uses_no_future_station_readings() -> None:
    start = datetime(2017, 8, 25, tzinfo=timezone.utc)
    hours = [start + timedelta(hours=offset) for offset in (0, 1, 2)]
    residuals = np.asarray([[0.1, 0.0], [0.2, 0.0], [20.0, 0.0]])
    correction, used = MODULE.past_only_correction(hours, residuals, [hours[1]], 1.0)
    assert used == 1
    assert 0.1 <= correction[0, 0] <= 0.2
    assert correction[0, 1] == 0


def test_distance_is_zero_at_same_location() -> None:
    assert MODULE.distance_km(28.0, -95.0, 28.0, -95.0) == 0
