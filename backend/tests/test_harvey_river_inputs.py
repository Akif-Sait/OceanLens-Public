from importlib.util import module_from_spec, spec_from_file_location
from pathlib import Path

import pytest


module_path = Path(__file__).resolve().parents[2] / "scripts/audit_harvey_river_inputs.py"
module_spec = spec_from_file_location("audit_harvey_river_inputs", module_path)
assert module_spec is not None and module_spec.loader is not None
river_inputs = module_from_spec(module_spec)
module_spec.loader.exec_module(river_inputs)
GAUGES = river_inputs.GAUGES
summarize_discharge = river_inputs.summarize_discharge


def payload(site, rows):
    return {"value": {"timeSeries": [{
        "name": f"USGS:{site}:00060:00003",
        "sourceInfo": {"siteName": "test", "siteCode": [{"value": site}]},
        "variable": {"unit": {"unitCode": "ft3/s"}},
        "values": [{"value": [
            {"dateTime": f"{day}T00:00:00.000", "value": str(value), "qualifiers": ["A"]}
            for day, value in rows
        ]}],
    }]}}


def test_complete_daily_series_has_baseline_and_local_excess_only():
    site = "08066500"
    rows = [(f"2017-08-{day:02d}", 10) for day in range(20, 25)]
    rows += [(f"2017-08-{day:02d}", 20) for day in range(25, 32)]
    rows += [(f"2017-09-{day:02d}", 20) for day in range(1, 11)]
    audit = summarize_discharge(payload(site, rows), site)
    assert audit["daily_mean_count"] == 22
    assert audit["missing_days"] == []
    assert audit["pre_event_median_ft3_s"] == 10
    assert audit["gauge_local_excess_volume_m3"] == pytest.approx(17 * 10 * 0.028316846592 * 86_400)
    assert audit["usable_as_complete_unrouted_mouth_hydrograph"] is False


def test_missing_pre_event_days_do_not_create_a_fake_baseline():
    site = "08067000"
    audit = summarize_discharge(payload(site, [("2017-08-27", 100)]), site)
    assert audit["pre_event_median_ft3_s"] is None
    assert audit["gauge_local_excess_volume_m3"] is None
    assert "2017-08-20" in audit["missing_days"]


def test_no_daily_discharge_series_is_reported_as_missing():
    site = "08072050"
    assert site in GAUGES
    audit = summarize_discharge({"value": {"timeSeries": []}}, site)
    assert audit["daily_mean_count"] == 0
    assert audit["peak_daily_mean_ft3_s"] is None
    assert len(audit["missing_days"]) == 22


def test_duplicate_or_negative_values_fail_closed():
    site = "08066500"
    with pytest.raises(ValueError, match="Invalid or duplicate"):
        summarize_discharge(payload(site, [("2017-08-20", 10), ("2017-08-20", 11)]), site)
    with pytest.raises(ValueError, match="Invalid or duplicate"):
        summarize_discharge(payload(site, [("2017-08-20", -1)]), site)
