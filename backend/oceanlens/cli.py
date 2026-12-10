from __future__ import annotations

import argparse
import json

import uvicorn

from .store import get_fixture
from .ingest import load_argo_profiles, load_cf_regular_grid


def main() -> None:
    parser = argparse.ArgumentParser(prog="oceanlens")
    subcommands = parser.add_subparsers(dest="command", required=True)
    api_parser = subcommands.add_parser("api", help="run the OceanLens API")
    api_parser.add_argument("--host", default="127.0.0.1")
    api_parser.add_argument("--port", type=int, default=8000)
    subcommands.add_parser("doctor", help="inspect the local fixture and runtime")
    inspect_parser = subcommands.add_parser("inspect", help="validate and inspect a CF NetCDF source")
    inspect_parser.add_argument("path")
    inspect_parser.add_argument("--argo")
    arguments = parser.parse_args()
    if arguments.command == "api":
        uvicorn.run("oceanlens.api:app", host=arguments.host, port=arguments.port, reload=False)
    elif arguments.command == "doctor":
        dataset = get_fixture()
        print(json.dumps({"status": "ok", "dataset": dataset.summary.model_dump(mode="json"), "shape": list(dataset.temperature.shape)}, indent=2))
    else:
        dataset = load_cf_regular_grid(arguments.path)
        observations = load_argo_profiles(arguments.argo) if arguments.argo else []
        print(json.dumps({"status": "valid", "dataset": dataset.summary.model_dump(mode="json"), "shape": list(dataset.temperature.shape), "argo_profiles": len(observations)}, indent=2))


if __name__ == "__main__":
    main()
