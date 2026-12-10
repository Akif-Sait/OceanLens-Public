from __future__ import annotations

import asyncio
import json
from collections import defaultdict
from pathlib import Path

import numpy as np

from oceanlens.assimilation import build_observation_profiles, get_observation_records
from oceanlens.science import compare_profile
from oceanlens.store import get_dataset


ROOT = Path(__file__).resolve().parents[1]
OUTPUT = ROOT / "docs" / "OPERATIONAL_PROFILE_EVALUATION.json"
DATASET_ID = "copernicus-glo12-indian-operational"


def metrics(values: list[float]) -> dict[str, float | int]:
    array = np.asarray(values, dtype=np.float64)
    return {
        "samples": len(values),
        "mae": float(np.mean(np.abs(array))),
        "rmse": float(np.sqrt(np.mean(array**2))),
        "bias": float(np.mean(array)),
    }


async def main() -> None:
    dataset = get_dataset(DATASET_ID)
    records = await get_observation_records(dataset, dataset.times[-1])
    profiles = build_observation_profiles(dataset, records, dataset.times[-1])
    residuals: dict[str, dict[str, list[float]]] = {
        "temperature": defaultdict(list),
        "salinity": defaultdict(list),
    }
    evaluated_profiles: set[str] = set()
    targets = ((0, 10), (250, 75), (1_000, 150), (2_000, 250))
    for profile in profiles:
        comparison = compare_profile(dataset, profile["summary"].id, profiles)
        evaluated_profiles.add(comparison.observation.id)
        for quantity, series in (("temperature", comparison.temperature_residual), ("salinity", comparison.salinity_residual)):
            for depth_m, value in zip(series.depth_m, series.values, strict=True):
                if value is None:
                    continue
                target, tolerance = min(targets, key=lambda item: abs(item[0] - depth_m))
                if abs(target - depth_m) <= tolerance:
                    residuals[quantity][str(target)].append(float(value))
                    residuals[quantity]["overall"].append(float(value))
    report = {
        "dataset_id": DATASET_ID,
        "source_checksum": dataset.summary.checksum,
        "model_time": dataset.times[-1].isoformat(),
        "profiles": len(evaluated_profiles),
        "native_depths_m": [float(value) for value in dataset.depths_m],
        "metrics": {
            quantity: {depth: metrics(values) for depth, values in depth_values.items() if values}
            for quantity, depth_values in residuals.items()
        },
        "independence_warning": "Copernicus GLO12 may assimilate these or related in-situ observations; this is a collocation agreement audit, not independent forecast validation.",
        "accuracy_policy": "Report MAE, RMSE, signed bias, sample count, profile count and depth separately; no percentage accuracy is derived.",
    }
    OUTPUT.write_text(json.dumps(report, indent=2), encoding="utf-8")
    print(json.dumps(report, indent=2))


if __name__ == "__main__":
    asyncio.run(main())
