from __future__ import annotations

import importlib.util
from pathlib import Path

import numpy as np


SCRIPT = Path(__file__).resolve().parents[2] / "scripts/validate_harvey_currents.py"
SPEC = importlib.util.spec_from_file_location("validate_harvey_currents", SCRIPT)
assert SPEC and SPEC.loader
MODULE = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(MODULE)


def test_parse_current_uses_to_direction_and_passed_qc() -> None:
    raw = (
        b"time,latitude,longitude,depth,sea_water_speed_1,sea_water_direction_1,sea_water_speed_qc_1_agg,sea_water_direction_qc_1_agg\n"
        b"UTC,degrees_north,degrees_east,m,cm s-1,degree,1,1\n"
        b"2017-08-25T00:00:00Z,28,-95,2,100,90,1,1\n"
        b"2017-08-25T00:30:00Z,28,-95,2,100,0,3,1\n"
    )
    records, rejected = MODULE.parse_observations(raw)
    assert len(records) == 1
    assert np.isclose(records[0]["eastward_m_s"], 1)
    assert np.isclose(records[0]["northward_m_s"], 0, atol=1e-10)
    assert rejected == {"quality_flag": 1}


def test_vector_score_reports_euclidean_error() -> None:
    result = MODULE.vector_score(np.array([[0.0, 1.0]]), np.array([[1.0, 1.0]]))
    assert result["pairs"] == 1
    assert result["vector_rmse_m_s"] == 1
    assert result["zero_current_rmse_m_s"] == 1
    assert result["skill_vs_zero_current"] == 0
