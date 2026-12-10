from __future__ import annotations

import argparse
import os
from tempfile import TemporaryDirectory
from datetime import datetime, timezone
from pathlib import Path

import copernicusmarine
import numpy as np
import xarray as xr

from oceanlens.window_lock import locked_download


def utc_time(value: str) -> datetime:
    instant = datetime.fromisoformat(value.replace("Z", "+00:00"))
    if instant.tzinfo is None:
        raise argparse.ArgumentTypeError("A timezone is required")
    return instant.astimezone(timezone.utc)


def _main() -> None:
    parser = argparse.ArgumentParser(description="Acquire hourly Copernicus surface fields or native six-hourly water-column fields")
    parser.add_argument("--start", type=utc_time, required=True)
    parser.add_argument("--end", type=utc_time, required=True)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--west", type=float, default=70)
    parser.add_argument("--east", type=float, default=90)
    parser.add_argument("--south", type=float, default=0)
    parser.add_argument("--north", type=float, default=20)
    parser.add_argument("--maximum-depth", type=float, default=1)
    arguments = parser.parse_args()
    if not 0 < (arguments.end - arguments.start).total_seconds() <= 240 * 3600:
        parser.error("Choose a positive interval of at most 240 hours")
    if not -180 <= arguments.west < arguments.east <= 180 or not -90 <= arguments.south < arguments.north <= 90:
        parser.error("Choose ordered geographic bounds inside latitude and longitude limits")
    if not 0.5 <= arguments.maximum_depth <= 500:
        parser.error("Maximum source depth must be 0.5–500 m")
    arguments.output.parent.mkdir(parents=True, exist_ok=True)
    partial_name = f"{arguments.output.stem}.download.nc"
    partial_path = arguments.output.with_name(partial_name)
    sources = [
        ("cmems_mod_glo_phy_anfc_0.083deg_PT1H-m", ["thetao", "so", "uo", "vo"])
    ] if arguments.maximum_depth <= 1 else [
        ("cmems_mod_glo_phy-thetao_anfc_0.083deg_PT6H-i", ["thetao"]),
        ("cmems_mod_glo_phy-so_anfc_0.083deg_PT6H-i", ["so"]),
        ("cmems_mod_glo_phy-cur_anfc_0.083deg_PT6H-i", ["uo", "vo"]),
    ]
    with TemporaryDirectory(prefix="oceanlens-source-", dir=arguments.output.parent) as temporary_directory:
        source_paths = []
        for index, (dataset_id, variables) in enumerate(sources):
            filename = f"source-{index}.nc"
            copernicusmarine.subset(
                dataset_id=dataset_id,
                variables=variables,
                minimum_longitude=arguments.west, maximum_longitude=arguments.east,
                minimum_latitude=arguments.south, maximum_latitude=arguments.north,
                minimum_depth=0, maximum_depth=arguments.maximum_depth,
                start_datetime=arguments.start, end_datetime=arguments.end,
                coordinates_selection_method="nearest",
                output_directory=temporary_directory,
                output_filename=filename,
                netcdf_compression_level=4,
                overwrite=True,
            )
            source_paths.append(Path(temporary_directory) / filename)
        opened = [xr.open_dataset(path) for path in source_paths]
        try:
            with xr.merge(opened, join="exact", compat="no_conflicts") as combined:
                combined.attrs["oceanlens_source_dataset_ids"] = ", ".join(dataset_id for dataset_id, _ in sources)
                combined.attrs["oceanlens_native_cadence_hours"] = 1 if arguments.maximum_depth <= 1 else 6
                combined.to_netcdf(partial_path)
        finally:
            for source in opened:
                source.close()
    with xr.open_dataset(partial_path) as source:
        times = source.time.values.astype("datetime64[s]")
        cadence_seconds = 3600 if arguments.maximum_depth <= 1 else 21600
        first = np.datetime64(arguments.start.replace(tzinfo=None), "s")
        last = np.datetime64(arguments.end.replace(tzinfo=None), "s")
        if len(times) < 2 or times[0] < first or times[0] >= first + np.timedelta64(cadence_seconds, "s") or times[-1] > last or times[-1] <= last - np.timedelta64(cadence_seconds, "s"):
            raise ValueError("Copernicus did not cover the requested source interval")
        if any((times[1:] - times[:-1]).astype("timedelta64[s]").astype(int) != cadence_seconds):
            raise ValueError("Copernicus returned gaps in the native source cadence")
        if not {"thetao", "so", "uo", "vo"}.issubset(source.data_vars):
            raise ValueError("Copernicus omitted a required physical field")
        if arguments.maximum_depth > 1 and source.depth.size < 2:
            raise ValueError("Copernicus returned no usable subsurface levels")
        if not all(bool(source[variable].notnull().any().item()) for variable in ("thetao", "so", "uo", "vo")):
            raise ValueError("Copernicus returned an empty physical field")
    os.replace(partial_path, arguments.output)
    print(f"READY {arguments.output}", flush=True)


def main() -> None:
    output_parser = argparse.ArgumentParser(add_help=False)
    output_parser.add_argument("--output", type=Path, required=True)
    output, _ = output_parser.parse_known_args()
    with locked_download(output.output):
        _main()


if __name__ == "__main__":
    main()
