from __future__ import annotations

import importlib.util
import sys
from datetime import date
from pathlib import Path

import numpy as np
import pytest


SCRIPT = Path(__file__).resolve().parents[2] / "scripts/validate_harvey_hycom_currents.py"
sys.path.insert(0, str(SCRIPT.parents[1]))
SPEC = importlib.util.spec_from_file_location("validate_harvey_hycom_currents", SCRIPT)
assert SPEC and SPEC.loader
MODULE = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(MODULE)


def test_hycom_ascii_parser_checks_length_and_fill() -> None:
    payload = "u.u[2][1][1][1]\n[0][0][0], 0.25\n[1][0][0], 1.267651E30\n\n"
    result = MODULE.current_values(payload, "u", 2)
    assert result[0] == 0.25
    assert np.isnan(result[1])


def test_hycom_coordinate_parser_checks_count() -> None:
    values = MODULE.coordinate_values("Latitude[2]\n28.1, 28.2\n\n", "Latitude")
    np.testing.assert_allclose(values, [28.1, 28.2])


def test_hycom_daily_request_is_bounded() -> None:
    url = MODULE.source_url(297, 77, date(2017, 8, 25))
    assert "[5664:1:5687]" in url
    assert "[297:1:297]" in url


def test_hycom_time_axis_rejects_wrong_day() -> None:
    values = ", ".join(str(42606 + hour / 24) for hour in range(24))
    payload = f"u.MT[24]\n{values}\n\nv.MT[24]\n{values}\n\n"
    MODULE.check_source_times(payload, date(2017, 8, 25))
    with pytest.raises(ValueError, match="time axis"):
        MODULE.check_source_times(payload, date(2017, 8, 26))
