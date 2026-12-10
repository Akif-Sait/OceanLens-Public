from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timedelta, timezone

import numpy as np

from .fixture import OceanDataset


CHANNEL_NAMES = ("temperature", "salinity", "eastward_velocity", "northward_velocity")
CHANNEL_LIMITS = ((-3.0, 45.0), (0.0, 50.0), (-5.0, 5.0), (-5.0, 5.0))
VALIDATION_LEADS = (1, 6, 12, 24)


@dataclass(frozen=True)
class HourlyForecast:
    origin_index: int
    origin_time: datetime
    frames: tuple[tuple[np.ndarray, ...], ...]
    coefficients: dict[str, tuple[float, float]]
    lead_models: dict[str, tuple[tuple[str, float], ...]]
    validation: dict[str, dict[int, dict[str, float | int | None]]]
    validation_origins: tuple[int, ...]
    source_checksum: str


def _channels(dataset: OceanDataset) -> tuple[np.ndarray, ...]:
    return tuple(getattr(dataset, name)[:, 0] for name in CHANNEL_NAMES)


def _advective_step(values: np.ndarray, eastward: np.ndarray, northward: np.ndarray, longitudes: np.ndarray, latitudes: np.ndarray) -> np.ndarray:
    latitude_step_m = np.deg2rad(float(np.median(np.diff(latitudes)))) * 6_371_000.0
    longitude_step_m = np.deg2rad(float(np.median(np.diff(longitudes)))) * 6_371_000.0 * np.maximum(np.cos(np.deg2rad(latitudes)), 0.05)
    longitude_gradient = np.gradient(values, axis=1) / longitude_step_m[:, None]
    latitude_gradient = np.gradient(values, axis=0) / latitude_step_m
    tendency = -3_600.0 * (eastward * longitude_gradient + northward * latitude_gradient)
    return np.where(np.isfinite(tendency), tendency, 0.0)


def train_coefficients(dataset: OceanDataset, last_index: int, spatial_stride: int = 3) -> dict[str, tuple[float, float]]:
    if last_index < 3 or last_index >= len(dataset.times):
        raise ValueError("at least four hourly source frames are required")
    channels = _channels(dataset)
    coefficients: dict[str, tuple[float, float]] = {}
    for channel_index, name in enumerate(CHANNEL_NAMES):
        feature_count = 2 if channel_index < 2 else 1
        gram = np.zeros((feature_count, feature_count), dtype=np.float64)
        target = np.zeros(feature_count, dtype=np.float64)
        for time_index in range(1, last_index):
            current = channels[channel_index][time_index]
            previous = channels[channel_index][time_index - 1]
            next_source = channels[channel_index][time_index + 1]
            features = [current - previous]
            if channel_index < 2:
                features.append(_advective_step(current, channels[2][time_index], channels[3][time_index], dataset.longitudes, dataset.latitudes))
            sampled = [feature[::spatial_stride, ::spatial_stride] for feature in features]
            residual = (next_source - current)[::spatial_stride, ::spatial_stride]
            valid = np.isfinite(residual) & np.isfinite(current[::spatial_stride, ::spatial_stride])
            for feature in sampled:
                valid &= np.isfinite(feature)
            if not np.any(valid):
                continue
            response = residual[valid].astype(np.float64)
            matrix = np.stack([feature[valid] for feature in sampled], axis=1).astype(np.float64)
            gram += matrix.T @ matrix
            target += matrix.T @ response
        if not np.any(gram):
            coefficients[name] = (0.0, 0.0)
            continue
        regularization = max(1e-8, float(np.trace(gram)) * 1e-5 / feature_count)
        fitted = np.linalg.solve(gram + regularization * np.eye(feature_count), target)
        trend = float(np.clip(fitted[0], 0.0, 0.95))
        advection = float(np.clip(fitted[1], 0.0, 1.25)) if feature_count == 2 else 0.0
        coefficients[name] = (trend, advection)
    return coefficients


def predict_frames(dataset: OceanDataset, origin_index: int, coefficients: dict[str, tuple[float, float]], hours: int = 24) -> tuple[tuple[np.ndarray, ...], ...]:
    channels = _channels(dataset)
    previous = tuple(channel[origin_index - 1].copy() for channel in channels)
    current = tuple(channel[origin_index].copy() for channel in channels)
    predictions: list[tuple[np.ndarray, ...]] = []
    for _ in range(hours):
        next_fields = []
        for channel_index, name in enumerate(CHANNEL_NAMES):
            trend_weight, advection_weight = coefficients[name]
            tendency = trend_weight * (current[channel_index] - previous[channel_index])
            if channel_index < 2:
                tendency += advection_weight * _advective_step(current[channel_index], current[2], current[3], dataset.longitudes, dataset.latitudes)
            maximum_hourly_change = 0.5 if channel_index < 2 else 0.4
            lower, upper = CHANNEL_LIMITS[channel_index]
            predicted = np.clip(current[channel_index] + np.clip(tendency, -maximum_hourly_change, maximum_hourly_change), lower, upper)
            predicted[~np.isfinite(current[channel_index])] = np.nan
            next_fields.append(predicted.astype(np.float32))
        previous, current = current, tuple(next_fields)
        predictions.append(current)
    return tuple(predictions)


def _daily_lag_field(dataset: OceanDataset, channel_index: int, origin_index: int, lead: int, weight: float) -> np.ndarray:
    source = _channels(dataset)[channel_index]
    reference = source[origin_index + lead - 24]
    anomaly = source[origin_index] - source[origin_index - 24]
    lower, upper = CHANNEL_LIMITS[channel_index]
    prediction = np.clip(reference + weight * anomaly, lower, upper).astype(np.float32)
    prediction[~np.isfinite(reference) | ~np.isfinite(anomaly)] = np.nan
    return prediction


def _chosen_frames(dataset: OceanDataset, origin_index: int, coefficients: dict[str, tuple[float, float]], lead_models: dict[str, tuple[tuple[str, float], ...]]) -> tuple[tuple[np.ndarray, ...], ...]:
    trend_weights = {weight for models in lead_models.values() for family, weight in models if family == "trend_advection"}
    trend_runs = {
        weight: predict_frames(dataset, origin_index, {name: (values[0] * weight, values[1] * weight) for name, values in coefficients.items()})
        for weight in trend_weights
    }
    frames = []
    for lead in range(1, 25):
        channels = []
        for channel_index, name in enumerate(CHANNEL_NAMES):
            family, weight = lead_models[name][lead - 1]
            channels.append(trend_runs[weight][lead - 1][channel_index] if family == "trend_advection" else _daily_lag_field(dataset, channel_index, origin_index, lead, weight))
        frames.append(tuple(channels))
    return tuple(frames)


def _weighted_errors(predicted: np.ndarray, truth: np.ndarray, persistence: np.ndarray, latitudes: np.ndarray) -> tuple[float, float, int]:
    valid = np.isfinite(predicted) & np.isfinite(truth) & np.isfinite(persistence)
    count = int(np.count_nonzero(valid))
    if not count:
        return float("nan"), float("nan"), 0
    weights = np.broadcast_to(np.cos(np.deg2rad(latitudes))[:, None], predicted.shape)[valid]
    model_mse = float(np.average((predicted[valid] - truth[valid]) ** 2, weights=weights))
    persistence_mse = float(np.average((persistence[valid] - truth[valid]) ** 2, weights=weights))
    return model_mse, persistence_mse, count


def _validation(dataset: OceanDataset, origin_index: int) -> tuple[dict[str, dict[int, dict[str, float | int | None]]], tuple[int, ...], dict[str, tuple[tuple[str, float], ...]]]:
    training_end = origin_index - 74
    coefficients = train_coefficients(dataset, training_end)
    calibration_origins = (training_end, training_end + 8, training_end + 16)
    origins = (origin_index - 32, origin_index - 24)
    channels = _channels(dataset)
    candidate_weights = (0.0, 0.25, 0.5, 0.75, 1.0)
    candidates = tuple((family, weight) for family in ("trend_advection", "daily_lag") for weight in candidate_weights)
    calibration_errors = {name: {lead: {candidate: 0.0 for candidate in candidates} for lead in range(1, 25)} for name in CHANNEL_NAMES}
    for weight in candidate_weights:
        scaled = {name: (values[0] * weight, values[1] * weight) for name, values in coefficients.items()}
        for calibration_origin in calibration_origins:
            trend_frames = predict_frames(dataset, calibration_origin, scaled)
            for channel_index, name in enumerate(CHANNEL_NAMES):
                for lead in range(1, 25):
                    truth = channels[channel_index][calibration_origin + lead]
                    persistence = channels[channel_index][calibration_origin]
                    for family, predicted in (("trend_advection", trend_frames[lead - 1][channel_index]), ("daily_lag", _daily_lag_field(dataset, channel_index, calibration_origin, lead, weight))):
                        model_mse, _, count = _weighted_errors(predicted, truth, persistence, dataset.latitudes)
                        if count:
                            calibration_errors[name][lead][(family, weight)] += model_mse
    lead_models = {name: tuple(min(candidates, key=lambda candidate: calibration_errors[name][lead][candidate]) for lead in range(1, 25)) for name in CHANNEL_NAMES}
    accumulators = {(name, lead): [0.0, 0.0, 0] for name in (*CHANNEL_NAMES, "speed") for lead in VALIDATION_LEADS}
    for validation_origin in origins:
        frames = _chosen_frames(dataset, validation_origin, coefficients, lead_models)
        for channel_index, name in enumerate(CHANNEL_NAMES):
            for lead in VALIDATION_LEADS:
                model_mse, persistence_mse, count = _weighted_errors(frames[lead - 1][channel_index], channels[channel_index][validation_origin + lead], channels[channel_index][validation_origin], dataset.latitudes)
                if count:
                    accumulator = accumulators[(name, lead)]
                    accumulator[0] += model_mse * count
                    accumulator[1] += persistence_mse * count
                    accumulator[2] += count
        for lead in VALIDATION_LEADS:
            prediction = np.hypot(frames[lead - 1][2], frames[lead - 1][3])
            truth = np.hypot(channels[2][validation_origin + lead], channels[3][validation_origin + lead])
            persistence = np.hypot(channels[2][validation_origin], channels[3][validation_origin])
            model_mse, persistence_mse, count = _weighted_errors(prediction, truth, persistence, dataset.latitudes)
            if count:
                accumulator = accumulators[("speed", lead)]
                accumulator[0] += model_mse * count
                accumulator[1] += persistence_mse * count
                accumulator[2] += count
    validation = {}
    for name in (*CHANNEL_NAMES, "speed"):
        validation[name] = {}
        for lead in VALIDATION_LEADS:
            model_sum, persistence_sum, count = accumulators[(name, lead)]
            model_mse = model_sum / count if count else float("nan")
            persistence_mse = persistence_sum / count if count else float("nan")
            validation[name][lead] = {
                "cells": count,
                "rmse": float(np.sqrt(model_mse)) if count else None,
                "persistence_rmse": float(np.sqrt(persistence_mse)) if count else None,
                "mse_skill_vs_persistence": float(1.0 - model_mse / persistence_mse) if count and persistence_mse > 0 else None,
            }
    return validation, origins, lead_models


def latest_past_origin(dataset: OceanDataset, now: datetime | None = None) -> int:
    reference = now or datetime.now(timezone.utc)
    candidates = [index for index, instant in enumerate(dataset.times) if instant <= reference]
    if not candidates:
        raise ValueError("source has no frame before the current time")
    origin_index = candidates[-1]
    if origin_index < 110:
        raise ValueError("at least 110 past hourly source frames are needed for training, calibration and holdout")
    cadence_seconds = np.diff([instant.timestamp() for instant in dataset.times[:origin_index + 1]])
    if not np.allclose(cadence_seconds, 3_600, atol=1):
        raise ValueError("next-day training requires genuine hourly source frames")
    return origin_index


def build_hourly_forecast(dataset: OceanDataset, origin_index: int) -> HourlyForecast:
    if origin_index < 110 or origin_index >= len(dataset.times):
        raise ValueError("forecast origin lacks a sufficiently long past-only training window")
    validation, origins, lead_models = _validation(dataset, origin_index)
    coefficients = train_coefficients(dataset, origin_index)
    return HourlyForecast(origin_index, dataset.times[origin_index], _chosen_frames(dataset, origin_index, coefficients, lead_models), coefficients, lead_models, validation, origins, dataset.summary.checksum)


def forecast_summary(forecast: HourlyForecast, dataset: OceanDataset) -> dict[str, object]:
    hourly = []
    for lead, frame in enumerate(forecast.frames, start=1):
        wet = np.isfinite(frame[0]) & np.isfinite(frame[1]) & np.isfinite(frame[2]) & np.isfinite(frame[3])
        if not np.any(wet):
            raise ValueError("forecast contains no common wet cells")
        hourly.append({
            "lead_hours": lead,
            "valid_time": (forecast.origin_time + timedelta(hours=lead)).isoformat(),
            "mean_temperature_c": float(np.mean(frame[0][wet])),
            "mean_salinity_pss": float(np.mean(frame[1][wet])),
            "mean_speed_m_s": float(np.mean(np.hypot(frame[2][wet], frame[3][wet]))),
        })
    return {
        "dataset_id": dataset.summary.id,
        "source_checksum": forecast.source_checksum,
        "origin_index": forecast.origin_index,
        "origin_time": forecast.origin_time.isoformat(),
        "trained_through": forecast.origin_time.isoformat(),
        "method": "past-only autoregressive tendency and source-current advection, with calibrated 24-hour-lag alternatives at each lead",
        "validation_method": "earlier calibration origins select each lead's autoregressive branch; later held-out origins are scored against Copernicus product fields and persistence on common wet cells",
        "validation_origins": [dataset.times[index].isoformat() for index in forecast.validation_origins],
        "validation": forecast.validation,
        "coefficients": {name: {"trend": weights[0], "advection": weights[1]} for name, weights in forecast.coefficients.items()},
        "lead_models": {name: [{"family": family, "weight": weight} for family, weight in models] for name, models in forecast.lead_models.items()},
        "hourly": hourly,
        "limitations": ["Experimental ocean-model surrogate, not an independently verified ocean forecast.", "Holdout reference is Copernicus model output, not instrument truth; future source frames may themselves be forecasts.", "One surface level and one regional window. No explicit wind, waves, tides, vertical mixing or data assimilation.", "Do not use for navigation, search and rescue or emergency decisions."],
    }
