from __future__ import annotations

import hashlib
import json
import random
from dataclasses import asdict, dataclass
from datetime import datetime, timezone
from pathlib import Path

import numpy as np
import torch
import xarray as xr
from torch import nn
from torch.utils.data import DataLoader, Dataset

from .model import OceanResidualNet
from ..bathymetry import STATIC_FEATURE_NAMES


VARIABLES = ("thetao", "so", "uo", "vo")


@dataclass(frozen=True)
class TrainingConfig:
    epochs: int = 4
    batch_size: int = 8
    patch_size: int = 64
    width: int = 32
    learning_rate: float = 2e-4
    weight_decay: float = 1e-5
    divergence_weight: float = 0.015
    coast_leakage_weight: float = 0.025
    tendency_smoothness_weight: float = 0.002
    seed: int = 26067
    requested_device: str = "auto"


class OceanSequenceDataset(Dataset[tuple[torch.Tensor, torch.Tensor, torch.Tensor]]):
    def __init__(
        self,
        dynamic: np.ndarray,
        static: np.ndarray,
        latitudes: np.ndarray,
        pair_indices: list[int],
        means: np.ndarray,
        standard_deviations: np.ndarray,
        patch_size: int,
    ) -> None:
        self.dynamic = dynamic
        self.static = static
        self.means = means[:, None, None]
        self.standard_deviations = standard_deviations[:, None, None]
        self.patch_size = patch_size
        self.coriolis = np.sin(np.deg2rad(latitudes)).astype(np.float32)
        self.samples: list[tuple[int, int, int]] = []
        latitude_count = dynamic.shape[-2]
        longitude_count = dynamic.shape[-1]
        latitude_starts = list(range(0, max(1, latitude_count - patch_size + 1), patch_size // 2))
        longitude_starts = list(range(0, max(1, longitude_count - patch_size + 1), patch_size // 2))
        if latitude_starts[-1] != latitude_count - patch_size:
            latitude_starts.append(latitude_count - patch_size)
        if longitude_starts[-1] != longitude_count - patch_size:
            longitude_starts.append(longitude_count - patch_size)
        for time_index in pair_indices:
            pair_mask = np.isfinite(dynamic[time_index]) & np.isfinite(dynamic[time_index + 1])
            for latitude_start in latitude_starts:
                for longitude_start in longitude_starts:
                    patch_mask = pair_mask[:, latitude_start:latitude_start + patch_size, longitude_start:longitude_start + patch_size]
                    if patch_mask.mean() >= 0.2:
                        self.samples.append((time_index, latitude_start, longitude_start))

    def __len__(self) -> int:
        return len(self.samples)

    def __getitem__(self, index: int) -> tuple[torch.Tensor, torch.Tensor, torch.Tensor]:
        time_index, latitude_start, longitude_start = self.samples[index]
        latitude_slice = slice(latitude_start, latitude_start + self.patch_size)
        longitude_slice = slice(longitude_start, longitude_start + self.patch_size)
        inputs = self.dynamic[time_index, :, latitude_slice, longitude_slice]
        targets = self.dynamic[time_index + 1, :, latitude_slice, longitude_slice]
        input_mask = np.isfinite(inputs)
        mask = input_mask & np.isfinite(targets)
        normalized_inputs = np.where(input_mask, (inputs - self.means) / self.standard_deviations, 0).astype(np.float32)
        normalized_targets = np.where(mask, (targets - self.means) / self.standard_deviations, 0).astype(np.float32)
        latitude_feature = self.coriolis[latitude_slice, None]
        latitude_feature = np.broadcast_to(latitude_feature, (self.patch_size, self.patch_size))[None]
        static_features = self.static[:, latitude_slice, longitude_slice]
        model_inputs = np.concatenate((normalized_inputs, input_mask.astype(np.float32), static_features, latitude_feature), axis=0)
        return torch.from_numpy(model_inputs.copy()), torch.from_numpy(normalized_targets), torch.from_numpy(mask.astype(np.float32))


def _load_dynamic_cube(path: Path) -> tuple[np.ndarray, np.ndarray, np.ndarray, dict[str, object]]:
    with xr.open_dataset(path, decode_cf=True, mask_and_scale=True) as dataset:
        missing = [name for name in VARIABLES if name not in dataset]
        if missing:
            raise ValueError(f"training cube is missing variables: {', '.join(missing)}")
        if dataset.sizes.get("time", 0) < 3:
            raise ValueError("at least three sequential timesteps are required")
        if dataset.sizes.get("depth", 0) != 2:
            raise ValueError("this pilot expects exactly two selected depths")
        missing_static = [name for name in STATIC_FEATURE_NAMES if name not in dataset]
        if missing_static:
            raise ValueError(f"training cube is missing bathymetry features: {', '.join(missing_static)}")
        channels = []
        channel_names = []
        for depth_index, depth in enumerate(dataset.depth.values):
            for variable in VARIABLES:
                channels.append(dataset[variable].isel(depth=depth_index).values.astype(np.float32))
                channel_names.append(f"{variable}@{float(depth):.3f}m")
        dynamic = np.stack(channels, axis=1)
        static = np.stack([dataset[name].values.astype(np.float32) for name in STATIC_FEATURE_NAMES], axis=0)
        metadata = {
            "channel_names": channel_names,
            "times": [str(value) for value in dataset.time.values],
            "latitudes": [float(dataset.latitude.values[0]), float(dataset.latitude.values[-1])],
            "longitudes": [float(dataset.longitude.values[0]), float(dataset.longitude.values[-1])],
            "depths_m": [float(value) for value in dataset.depth.values],
            "static_feature_names": list(STATIC_FEATURE_NAMES),
            "bathymetry_source": dataset.attrs.get("bathymetry_source"),
            "bathymetry_source_doi": dataset.attrs.get("bathymetry_source_doi"),
            "source": dataset.attrs.get("source"),
            "source_url": dataset.attrs.get("source_url"),
        }
        return dynamic, static, dataset.latitude.values.astype(np.float32), metadata


def _resolve_device(requested: str) -> torch.device:
    if requested == "cuda" and not torch.cuda.is_available():
        raise RuntimeError("CUDA was requested but PyTorch cannot access it")
    if requested == "cpu":
        return torch.device("cpu")
    return torch.device("cuda" if torch.cuda.is_available() else "cpu")


def _masked_mean(values: torch.Tensor, mask: torch.Tensor) -> torch.Tensor:
    return (values * mask).sum() / mask.sum().clamp_min(1)


def _loss(
    prediction: torch.Tensor,
    raw_residual: torch.Tensor,
    target: torch.Tensor,
    mask: torch.Tensor,
    standard_deviations: torch.Tensor,
    config: TrainingConfig,
) -> tuple[torch.Tensor, dict[str, float]]:
    data_loss = _masked_mean(nn.functional.smooth_l1_loss(prediction, target, reduction="none"), mask)
    coast_leakage = _masked_mean(raw_residual.abs(), 1 - mask)
    physical_prediction = prediction * standard_deviations[None, :, None, None]
    divergence_terms = []
    for eastward_index, northward_index in ((2, 3), (6, 7)):
        eastward = physical_prediction[:, eastward_index]
        northward = physical_prediction[:, northward_index]
        divergence = (
            eastward[:, 1:-1, 2:] - eastward[:, 1:-1, :-2]
            + northward[:, 2:, 1:-1] - northward[:, :-2, 1:-1]
        )
        velocity_mask = mask[:, eastward_index, 1:-1, 1:-1] * mask[:, northward_index, 1:-1, 1:-1]
        divergence_terms.append(_masked_mean(divergence.square(), velocity_mask))
    divergence_loss = torch.stack(divergence_terms).mean()
    smoothness = (
        (raw_residual[:, :, :, 1:] - raw_residual[:, :, :, :-1]).square().mean()
        + (raw_residual[:, :, 1:, :] - raw_residual[:, :, :-1, :]).square().mean()
    )
    total = (
        data_loss
        + config.divergence_weight * divergence_loss
        + config.coast_leakage_weight * coast_leakage
        + config.tendency_smoothness_weight * smoothness
    )
    metrics = {
        "total": float(total.detach()),
        "data": float(data_loss.detach()),
        "divergence": float(divergence_loss.detach()),
        "coast_leakage": float(coast_leakage.detach()),
        "tendency_smoothness": float(smoothness.detach()),
    }
    return total, metrics


def train_from_netcdf(data_path: Path, output_dir: Path, config: TrainingConfig) -> dict[str, object]:
    random.seed(config.seed)
    np.random.seed(config.seed)
    torch.manual_seed(config.seed)
    dynamic, static, latitudes, metadata = _load_dynamic_cube(data_path)
    pair_count = dynamic.shape[0] - 1
    split_index = max(1, min(pair_count - 1, int(pair_count * 0.8)))
    train_pairs = list(range(split_index))
    validation_pairs = list(range(split_index, pair_count))
    training_values = dynamic[:split_index + 1]
    means = np.nanmean(training_values, axis=(0, 2, 3)).astype(np.float32)
    standard_deviations = np.nanstd(training_values, axis=(0, 2, 3)).astype(np.float32)
    standard_deviations = np.maximum(standard_deviations, 1e-5)
    train_dataset = OceanSequenceDataset(dynamic, static, latitudes, train_pairs, means, standard_deviations, config.patch_size)
    validation_dataset = OceanSequenceDataset(dynamic, static, latitudes, validation_pairs, means, standard_deviations, config.patch_size)
    if not train_dataset or not validation_dataset:
        raise ValueError("the selected training cube does not produce wet train and validation patches")
    device = _resolve_device(config.requested_device)
    model = OceanResidualNet(dynamic_channels=dynamic.shape[1], static_channels=static.shape[0], width=config.width).to(device)
    optimizer = torch.optim.AdamW(model.parameters(), lr=config.learning_rate, weight_decay=config.weight_decay)
    scaler = torch.amp.GradScaler("cuda", enabled=device.type == "cuda")
    train_loader = DataLoader(train_dataset, batch_size=config.batch_size, shuffle=True, num_workers=0, pin_memory=device.type == "cuda")
    validation_loader = DataLoader(validation_dataset, batch_size=config.batch_size, shuffle=False, num_workers=0, pin_memory=device.type == "cuda")
    deviations_tensor = torch.from_numpy(standard_deviations).to(device)
    history: list[dict[str, object]] = []
    for epoch in range(config.epochs):
        model.train()
        train_totals: list[float] = []
        for inputs, targets, mask in train_loader:
            inputs = inputs.to(device, non_blocking=True)
            targets = targets.to(device, non_blocking=True)
            mask = mask.to(device, non_blocking=True)
            optimizer.zero_grad(set_to_none=True)
            with torch.amp.autocast(device_type=device.type, enabled=device.type == "cuda"):
                prediction, raw_residual = model(inputs)
                loss, metrics = _loss(prediction, raw_residual, targets, mask, deviations_tensor, config)
            scaler.scale(loss).backward()
            scaler.unscale_(optimizer)
            nn.utils.clip_grad_norm_(model.parameters(), 1.0)
            scaler.step(optimizer)
            scaler.update()
            train_totals.append(metrics["total"])
        model.eval()
        validation_totals: list[float] = []
        with torch.no_grad():
            for inputs, targets, mask in validation_loader:
                inputs = inputs.to(device, non_blocking=True)
                targets = targets.to(device, non_blocking=True)
                mask = mask.to(device, non_blocking=True)
                with torch.amp.autocast(device_type=device.type, enabled=device.type == "cuda"):
                    prediction, raw_residual = model(inputs)
                    _, metrics = _loss(prediction, raw_residual, targets, mask, deviations_tensor, config)
                validation_totals.append(metrics["total"])
        epoch_metrics = {
            "epoch": epoch + 1,
            "train_loss": float(np.mean(train_totals)),
            "validation_loss": float(np.mean(validation_totals)),
        }
        history.append(epoch_metrics)
        print(json.dumps(epoch_metrics), flush=True)
    output_dir.mkdir(parents=True, exist_ok=True)
    checkpoint_path = output_dir / "ocean_residual_pilot.pt"
    torch.save({
        "model_state": model.state_dict(),
        "means": means,
        "standard_deviations": standard_deviations,
        "channel_names": metadata["channel_names"],
        "static_feature_names": metadata["static_feature_names"],
        "config": asdict(config),
    }, checkpoint_path)
    manifest = {
        "created_at": datetime.now(timezone.utc).isoformat(),
        "status": "pipeline-validation checkpoint; not production forecast skill",
        "model": "masked residual U-Net",
        "resolved_device": str(device),
        "gpu_name": torch.cuda.get_device_name(0) if device.type == "cuda" else None,
        "data_path": str(data_path),
        "data_sha256": hashlib.sha256(data_path.read_bytes()).hexdigest(),
        "metadata": metadata,
        "normalization": {"means": means.tolist(), "standard_deviations": standard_deviations.tolist()},
        "config": asdict(config),
        "samples": {"train_patches": len(train_dataset), "validation_patches": len(validation_dataset)},
        "history": history,
        "limitations": [
            "Short operational window validates software and GPU execution only.",
            "Divergence loss is a discrete kinematic regularizer, not a complete primitive-equation ocean model.",
            "Paper-grade claims require multi-year hindcasts, independent observations, ablations, uncertainty, and baseline comparison.",
        ],
    }
    manifest_path = output_dir / "ocean_residual_pilot.manifest.json"
    manifest_path.write_text(json.dumps(manifest, indent=2), encoding="utf-8")
    return manifest
