from __future__ import annotations

from collections import defaultdict
from math import ceil

import numpy as np


def cross_fitted_drifter_radii(
    comparisons: list[dict[str, object]],
    *,
    quantile: float = 0.9,
    minimum_calibration_platforms: int = 5,
) -> tuple[list[float | None], dict[str, dict[str, float | int | None]]]:
    """Score platform-held-out error radii without using the target platform to set its radius."""
    by_lead: dict[int, dict[str, list[float]]] = defaultdict(lambda: defaultdict(list))
    for record in comparisons:
        by_lead[int(record["lead_hours"])][str(record["platform_code"])].append(float(record["position_error_km"]))

    radius_for_platform: dict[tuple[int, str], float] = {}
    for lead, platforms in by_lead.items():
        platform_maxima = {platform: max(errors) for platform, errors in platforms.items()}
        for held_out in platforms:
            calibration = sorted(error for platform, error in platform_maxima.items() if platform != held_out)
            if len(calibration) >= minimum_calibration_platforms:
                radius_for_platform[lead, held_out] = calibration[max(0, ceil(quantile * len(calibration)) - 1)]

    radii = [radius_for_platform.get((int(record["lead_hours"]), str(record["platform_code"]))) for record in comparisons]
    summary: dict[str, dict[str, float | int | None]] = {}
    for lead in sorted(by_lead):
        eligible = [(record, radius) for record, radius in zip(comparisons, radii, strict=True) if int(record["lead_hours"]) == lead and radius is not None]
        radius_values = [radius for _, radius in eligible]
        summary[str(lead)] = {
            "holdout_pairs": len(eligible),
            "holdout_platforms": len({str(record["platform_code"]) for record, _ in eligible}),
            "empirical_coverage_fraction": sum(float(record["position_error_km"]) <= radius for record, radius in eligible) / len(eligible) if eligible else None,
            "median_radius_km": float(np.median(radius_values)) if radius_values else None,
        }
    return radii, summary
