import pytest

from oceanlens.validation import cross_fitted_drifter_radii


def test_error_radius_never_uses_the_held_out_platform():
    records = [
        {"platform_code": str(index), "lead_hours": 24, "position_error_km": float(error)}
        for index, error in enumerate((1, 2, 3, 4, 5, 100))
    ]
    radii, summary = cross_fitted_drifter_radii(records)
    assert radii[-1] == 5
    assert radii[0] == 100
    assert summary["24"]["empirical_coverage_fraction"] == pytest.approx(5 / 6)

    records[-1]["position_error_km"] = 1_000.0
    changed_radii, _ = cross_fitted_drifter_radii(records)
    assert changed_radii[-1] == radii[-1]
    assert changed_radii[0] == 1_000


def test_error_radius_requires_enough_other_platforms():
    records = [
        {"platform_code": str(index), "lead_hours": 6, "position_error_km": float(index)}
        for index in range(4)
    ]
    radii, summary = cross_fitted_drifter_radii(records)
    assert radii == [None] * 4
    assert summary["6"]["holdout_pairs"] == 0
    assert summary["6"]["empirical_coverage_fraction"] is None
