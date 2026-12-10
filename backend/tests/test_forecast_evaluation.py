import importlib.util
from pathlib import Path

import numpy as np
import pytest

from oceanlens.ml.training import OceanSequenceDataset


spec = importlib.util.spec_from_file_location("forecast_cases", Path(__file__).resolve().parents[2] / "scripts/evaluate_forecast_cases.py")
evaluation = importlib.util.module_from_spec(spec)
spec.loader.exec_module(evaluation)


def test_daily_truth_does_not_validate_hourly_predictions():
    times = np.array(["2026-01-01", "2026-01-02", "2026-01-03"], dtype="datetime64[h]")
    supported, unsupported, cadence = evaluation.supported_horizons(times, [1, 3, 7, 24, 48])
    assert supported == [24, 48]
    assert unsupported == [1, 3, 7]
    assert cadence == 24


def test_irregular_truth_is_rejected():
    with pytest.raises(ValueError):
        evaluation.supported_horizons(np.array(["2026-01-01", "2026-01-02", "2026-01-04"], dtype="datetime64[h]"), [24])


def test_exact_prediction_beats_persistence():
    truth = np.ones((1, 4, 4))
    metrics = evaluation.channel_metrics(truth, truth, np.zeros_like(truth), np.arange(4))[0]
    assert metrics["rmse"] == 0
    assert metrics["mse_skill_vs_persistence"] == 1


def test_future_availability_does_not_change_model_inputs():
    fields = np.ones((3, 1, 4, 4), dtype=np.float32)
    static = np.zeros((1, 4, 4), dtype=np.float32)
    arguments = (static, np.arange(4), [0], np.zeros(1), np.ones(1), 4)
    before = OceanSequenceDataset(fields.copy(), *arguments)[0][0]
    fields[1, :, 0, 0] = np.nan
    after, _, loss_mask = OceanSequenceDataset(fields, *arguments)[0]
    assert np.array_equal(before.numpy(), after.numpy())
    assert loss_mask[0, 0, 0] == 0
