from __future__ import annotations

import argparse
import copy
import hashlib
import json
from pathlib import Path

import numpy as np
import torch
import xarray as xr

from oceanlens.ml.model import OceanResidualNet
from oceanlens.ml.training import _load_dynamic_cube


def supported_horizons(times: np.ndarray, requested: list[int]) -> tuple[list[int], list[int], float]:
    intervals = np.diff(times.astype("datetime64[s]").astype(np.int64)) / 3_600
    if not len(intervals) or np.any(intervals <= 0) or not np.allclose(intervals, intervals[0]):
        raise ValueError("Evaluation requires a strictly increasing regular time grid")
    cadence = float(intervals[0])
    supported = [hour for hour in requested if hour > 0 and np.isclose(hour / cadence, round(hour / cadence))]
    return supported, [hour for hour in requested if hour not in supported], cadence


def channel_metrics(prediction: np.ndarray, truth: np.ndarray, reference: np.ndarray, latitudes: np.ndarray) -> list[dict]:
    results = []
    for channel in range(len(truth)):
        valid = np.isfinite(prediction[channel]) & np.isfinite(truth[channel]) & np.isfinite(reference[channel])
        weights = np.broadcast_to(np.cos(np.deg2rad(latitudes))[:, None], valid.shape)[valid]
        if not weights.size or weights.sum() <= 0:
            results.append({"samples": 0})
            continue
        error = prediction[channel][valid] - truth[channel][valid]
        baseline_error = reference[channel][valid] - truth[channel][valid]
        mse = float(np.average(error**2, weights=weights))
        baseline_mse = float(np.average(baseline_error**2, weights=weights))
        results.append({"samples": int(valid.sum()), "mae": float(np.average(abs(error), weights=weights)), "rmse": mse**0.5, "bias": float(np.average(error, weights=weights)), "persistence_rmse": baseline_mse**0.5, "mse_skill_vs_persistence": 1 - mse / baseline_mse if baseline_mse else None})
    return results


def main() -> None:
    parser = argparse.ArgumentParser(description="Frozen and test-before-update OceanLens forecast audits")
    parser.add_argument("--data", type=Path, default=Path("data/training/copernicus/oceanlens_training_cube.nc"))
    parser.add_argument("--checkpoint", type=Path, default=Path("data/models/ocean-residual-pilot/ocean_residual_pilot.pt"))
    parser.add_argument("--output", type=Path, default=Path("docs/forecast_cases"))
    parser.add_argument("--hours", type=int, nargs="+", default=[1, 2, 3, 4, 5, 7, 24, 48, 72])
    parser.add_argument("--adapt", action="store_true")
    arguments = parser.parse_args()
    torch.manual_seed(26067)
    torch.set_num_threads(4)
    dynamic, static, latitudes, metadata = _load_dynamic_cube(arguments.data)
    with xr.open_dataset(arguments.data) as dataset:
        times = dataset.time.values.copy()
    supported, unsupported, cadence = supported_horizons(times, arguments.hours)
    manifest_path = arguments.checkpoint.with_suffix(".manifest.json")
    original_manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    data_hash = hashlib.sha256(arguments.data.read_bytes()).hexdigest()
    if original_manifest["data_sha256"] != data_hash:
        raise ValueError("This legacy checkpoint requires its exact training cube to reconstruct the split safely")
    checkpoint = torch.load(arguments.checkpoint, map_location="cpu", weights_only=False)
    device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
    frozen = OceanResidualNet(dynamic.shape[1], static.shape[0], checkpoint["config"]["width"]).to(device)
    frozen.load_state_dict(checkpoint["model_state"])
    frozen.eval()
    candidate = copy.deepcopy(frozen)
    optimizer = torch.optim.AdamW(candidate.parameters(), lr=1e-5)
    means = np.asarray(checkpoint["means"], dtype=np.float32)[:, None, None]
    deviations = np.asarray(checkpoint["standard_deviations"], dtype=np.float32)[:, None, None]
    latitude_feature = np.broadcast_to(np.sin(np.deg2rad(latitudes))[:, None], dynamic.shape[-2:])[None]
    height, width = dynamic.shape[-2:]

    def inputs_for(field: np.ndarray) -> torch.Tensor:
        mask = np.isfinite(field)
        values = np.concatenate((np.where(mask, (field - means) / deviations, 0), mask, static, latitude_feature)).astype(np.float32)
        tensor = torch.from_numpy(values)[None].to(device)
        return torch.nn.functional.pad(tensor, (0, width % 2, 0, height % 2), mode="replicate")

    def forecast(model: OceanResidualNet, initial: np.ndarray, steps: int) -> np.ndarray:
        current = initial.copy()
        model.eval()
        with torch.no_grad():
            for _ in range(steps):
                output, _ = model(inputs_for(current))
                values = output[0, :, :height, :width].cpu().numpy() * deviations + means
                current = np.where(np.isfinite(current), values, np.nan)
        return current

    split = max(1, min(len(times) - 2, int((len(times) - 1) * 0.8)))
    cases = []
    for origin in range(split, len(times) - 1):
        for hour in supported:
            steps = round(hour / cadence)
            target = origin + steps
            if target >= len(times):
                continue
            for name, model in (("frozen", frozen), ("prequential_candidate", candidate)):
                if name == "prequential_candidate" and not arguments.adapt:
                    continue
                prediction = forecast(model, dynamic[origin], steps)
                metrics = channel_metrics(prediction, dynamic[target], dynamic[origin], latitudes)
                cases.append({"model": name, "origin": str(times[origin]), "target": str(times[target]), "lead_hours": hour, "channels": dict(zip(metadata["channel_names"], metrics, strict=True))})
        if arguments.adapt:
            candidate.train()
            optimizer.zero_grad(set_to_none=True)
            prediction, _ = candidate(inputs_for(dynamic[origin]))
            prediction = prediction[0, :, :height, :width]
            mask = np.isfinite(dynamic[origin]) & np.isfinite(dynamic[origin + 1])
            target_values = np.where(mask, (dynamic[origin + 1] - means) / deviations, 0)
            target_tensor = torch.from_numpy(target_values.astype(np.float32)).to(device)
            mask_tensor = torch.from_numpy(mask.astype(np.float32)).to(device)
            loss = (torch.nn.functional.smooth_l1_loss(prediction, target_tensor, reduction="none") * mask_tensor).sum() / mask_tensor.sum().clamp_min(1)
            loss.backward()
            torch.nn.utils.clip_grad_norm_(candidate.parameters(), 1)
            optimizer.step()
    arguments.output.mkdir(parents=True, exist_ok=True)
    candidate_path = arguments.output / "prequential_candidate.pt"
    if arguments.adapt:
        saved = {**checkpoint, "model_state": {name: value.detach().cpu() for name, value in candidate.state_dict().items()}, "adaptation": "one supervised step after each revealed outcome; research only"}
        torch.save(saved, candidate_path)
        restored = torch.load(candidate_path, map_location="cpu", weights_only=False)
        assert all(torch.equal(restored["model_state"][name], value.detach().cpu()) for name, value in candidate.state_dict().items())
    report = {
        "data_sha256": data_hash, "checkpoint_sha256": hashlib.sha256(arguments.checkpoint.read_bytes()).hexdigest(),
        "device": str(device), "source_last_time": str(times[-1]), "cadence_hours": cadence,
        "training_last_target": str(times[split]), "requested_hours": arguments.hours,
        "unsupported_hours": unsupported, "candidate_saved_and_reload_verified": arguments.adapt,
        "candidate_path": str(candidate_path) if arguments.adapt else None,
        "status": "Retrospective diagnostic on the original validation tail; NOT a new independent test set",
        "warnings": ["No hourly truth exists here; hourly interpolation is not hourly validation.", "Reference targets are Copernicus analysis, not independent instrument truth.", "Legacy training used joint input/target availability masks; new training removes target availability from model inputs.", "Validation tail was previously monitored during training; external dates and regions are still required.", "Prequential learning is supervised, not reinforcement learning; target is revealed only after its origin forecast has been stored.", "Checkpoint consumes one state, not a multi-frame history encoder. No weights are promoted into the operational map."],
        "cases": cases,
    }
    (arguments.output / "results.json").write_text(json.dumps(report, indent=2, allow_nan=False), encoding="utf-8")
    lines = ["OCEANLENS - TWO REPRODUCIBLE MODEL CASE STUDIES", "", report["status"], f"Latest available truth: {times[-1]}; native cadence: {cadence:g} hours.", f"Unsupported requested leads: {unsupported} hours (NOT interpolated into fake truth).", "", "CASE 1: Frozen checkpoint versus persistence", "CASE 2: Predict first, then supervised update when the next observation arrives", "", "Skill = 1 - model MSE / persistence MSE; negative means worse than persistence.", "Errors use physical units and cosine-latitude area weights, with identical valid cells.", ""]
    for case in cases:
        lines.append(f"{case['model']} | {case['origin']} -> +{case['lead_hours']} h")
        for channel, metric in case["channels"].items():
            if metric["samples"]:
                skill = metric["mse_skill_vs_persistence"]
                skill_text = f"{skill:.4f}" if skill is not None else "undefined (zero baseline error)"
                lines.append(f"  {channel}: MAE={metric['mae']:.5f}, RMSE={metric['rmse']:.5f}, persistence RMSE={metric['persistence_rmse']:.5f}, skill={skill_text}, cells={metric['samples']}")
    lines.extend(["", *report["warnings"], "", "Candidate checkpoint reload was verified; the original remains unchanged." if arguments.adapt else "No training was requested."])
    (arguments.output / "CASE_STUDIES.txt").write_text("\n".join(lines) + "\n", encoding="utf-8")
    print(json.dumps({key: value for key, value in report.items() if key != "cases"}, indent=2))
    print(f"Recorded {len(cases)} origin/lead/model evaluations.")


if __name__ == "__main__":
    main()
