from __future__ import annotations

import argparse
import json
from pathlib import Path

from oceanlens.ml.training import TrainingConfig, train_from_netcdf


def main() -> None:
    parser = argparse.ArgumentParser(description="Train the OceanLens masked residual forecast pilot")
    parser.add_argument("--data", type=Path, default=Path("data/training/copernicus/oceanlens_training_cube.nc"))
    parser.add_argument("--output", type=Path, default=Path("data/models/ocean-residual-pilot"))
    parser.add_argument("--epochs", type=int, default=4)
    parser.add_argument("--batch-size", type=int, default=8)
    parser.add_argument("--patch-size", type=int, default=64)
    parser.add_argument("--width", type=int, default=32)
    parser.add_argument("--device", choices=("auto", "cpu", "cuda"), default="auto")
    arguments = parser.parse_args()
    config = TrainingConfig(
        epochs=arguments.epochs,
        batch_size=arguments.batch_size,
        patch_size=arguments.patch_size,
        width=arguments.width,
        requested_device=arguments.device,
    )
    manifest = train_from_netcdf(arguments.data, arguments.output, config)
    print(json.dumps(manifest, indent=2))


if __name__ == "__main__":
    main()
