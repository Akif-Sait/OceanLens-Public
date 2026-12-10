from importlib import import_module
from pathlib import Path

import pytest

from oceanlens.models import DisasterSimulationRequest


@pytest.fixture
def sensitivity(monkeypatch):
    monkeypatch.syspath_prepend(str(Path(__file__).resolve().parents[2]))
    return import_module("scripts.validate_harvey_sensitivity")


def test_harvey_input_test_changes_one_assumption_at_a_time(sensitivity) -> None:
    base = DisasterSimulationRequest(
        discharge_schedule=[
            {"elapsed_hours": 0, "discharge_m3_s": 100},
            {"elapsed_hours": 24, "discharge_m3_s": 200},
        ],
        scenario_duration_hours=24,
        mixing_depth_m=10,
    )
    members = sensitivity.member_requests(base)
    assert set(members) == {"half_upstream_excess", "double_upstream_excess", "mixing_5m", "mixing_20m", "outlet_ramp_12h", "outlet_ramp_24h"}
    assert [knot.discharge_m3_s for knot in members["half_upstream_excess"].discharge_schedule] == [50, 100]
    assert [knot.discharge_m3_s for knot in members["double_upstream_excess"].discharge_schedule] == [200, 400]
    assert members["mixing_5m"].mixing_depth_m == 5
    assert members["mixing_20m"].mixing_depth_m == 20
    assert [(knot.elapsed_hours, knot.discharge_m3_s) for knot in members["outlet_ramp_12h"].discharge_schedule] == [(0, 0), (12, 100), (24, 150)]
    assert [(knot.elapsed_hours, knot.discharge_m3_s) for knot in members["outlet_ramp_24h"].discharge_schedule] == [(0, 0), (24, 100)]
    assert all(member.horizontal_diffusivity_m2_s == base.horizontal_diffusivity_m2_s for member in members.values())


def test_harvey_input_summary_requires_identical_observation_pairs(sensitivity) -> None:
    original = {"42043": {"paired_hours": 2, "observed_minimum_change_pss": -16,
                           "predicted_minimum_change_pss": -1, "event_change": {"mae_improvement_pss": 0.1}}}
    valid = {"42043": {"paired_hours": 2, "predicted_minimum_change_pss": -2,
                        "event_change": {"mae_improvement_pss": 0.2}}}
    summary = sensitivity.station_summary({"case": valid}, original)["42043"]
    assert summary["observed_largest_drop_pss"] == 16
    assert summary["tested_model_largest_drop_range_pss"] == [2, 2]
    with pytest.raises(ValueError, match="paired observation hours"):
        sensitivity.station_summary({"case": {"42043": {**valid["42043"], "paired_hours": 1}}}, original)
