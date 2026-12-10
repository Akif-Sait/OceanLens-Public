from __future__ import annotations

import argparse
import os
from datetime import datetime, timezone
from pathlib import Path

import copernicusmarine
import netCDF4
import numpy as np

from oceanlens.window_lock import locked_download


DATASET_ID = "cmems_mod_glo_phy_anfc_0.083deg_PT1H-m"
VARIABLES = ("thetao", "so", "uo", "vo")
ROOT = Path(__file__).resolve().parents[1]
OUTPUT = ROOT / "data" / "copernicus" / "oceanlens_global_hourly_overview.nc"


def parse_time(value: str) -> datetime:
    parsed = datetime.fromisoformat(value.replace("Z", "+00:00"))
    if parsed.tzinfo is None:
        raise argparse.ArgumentTypeError("Times must include a UTC offset or Z")
    return parsed.astimezone(timezone.utc)


def open_source(start: datetime, end: datetime):
    return copernicusmarine.open_dataset(
        dataset_id=DATASET_ID,
        variables=list(VARIABLES),
        minimum_longitude=-179.95,
        maximum_longitude=179.95,
        minimum_latitude=-80,
        maximum_latitude=90,
        minimum_depth=0,
        maximum_depth=1,
        start_datetime=start.isoformat(),
        end_datetime=end.isoformat(),
    )


def _main() -> None:
    parser = argparse.ArgumentParser(description="Download sampled global Copernicus hourly surface fields")
    parser.add_argument("--start", type=parse_time, required=True)
    parser.add_argument("--end", type=parse_time, required=True)
    parser.add_argument("--step", type=int, default=12, help="Native 1/12-degree cells per output cell")
    parser.add_argument("--output", type=Path, default=OUTPUT)
    args = parser.parse_args()
    hours = (args.end - args.start).total_seconds() / 3600
    if not 1 <= hours <= 240 or hours != int(hours) or args.step not in (3, 6, 12):
        parser.error("Choose a positive window up to 240 hours and a step of 3, 6 or 12")

    source = open_source(args.start, args.end)
    overview = source.isel(latitude=slice(None, None, args.step), longitude=slice(None, None, args.step))
    if not overview.sizes.get("time"):
        raise RuntimeError("Copernicus returned no hourly fields in this interval")
    times = np.asarray(overview.time.values, dtype="datetime64[s]")
    requested_start = np.datetime64(args.start.replace(tzinfo=None), "s")
    requested_end = np.datetime64(args.end.replace(tzinfo=None), "s")
    if times[0] != requested_start or times[-1] != requested_end or not np.all(np.diff(times) == np.timedelta64(1, "h")):
        raise RuntimeError("Copernicus did not return the complete requested hourly interval")
    latitude = np.asarray(overview.latitude.values, dtype=np.float32)
    longitude = np.asarray(overview.longitude.values, dtype=np.float32)
    depth = np.asarray(overview.depth.values, dtype=np.float32)
    units = {name: str(source[name].attrs.get("units", "unknown")) for name in VARIABLES}
    source.close()
    args.output.parent.mkdir(parents=True, exist_ok=True)
    partial = args.output.with_suffix(".partial.nc")
    mode = "a" if partial.is_file() else "w"
    with netCDF4.Dataset(partial, mode) as destination:
        if mode == "w":
            destination.createDimension("time", None)
            destination.createDimension("depth", 1)
            destination.createDimension("latitude", len(latitude))
            destination.createDimension("longitude", len(longitude))
            destination.createVariable("time", "f8", ("time",))
            destination.createVariable("completed", "i1", ("time",), fill_value=0)
            destination.createVariable("depth", "f4", ("depth",))[:] = depth
            destination.createVariable("latitude", "f4", ("latitude",))[:] = latitude
            destination.createVariable("longitude", "f4", ("longitude",))[:] = longitude
            destination.variables["time"].units = "seconds since 1970-01-01 00:00:00 UTC"
            destination.variables["time"].calendar = "standard"
            destination.variables["depth"].units = "m"
            destination.variables["latitude"].units = "degrees_north"
            destination.variables["longitude"].units = "degrees_east"
            for name in VARIABLES:
                variable = destination.createVariable(name, "f4", ("time", "depth", "latitude", "longitude"), zlib=True, complevel=3, fill_value=np.nan)
                variable.units = units[name]
            destination.title = "Copernicus GLO12 hourly surface, sampled global overview"
            destination.source_dataset_id = DATASET_ID
            destination.source_url = "https://doi.org/10.48670/moi-00016"
            destination.spatial_sampling = f"Every {args.step}th native grid cell; no new model solution"
            destination.license = "Copernicus Marine Service terms apply"
        else:
            if not np.array_equal(destination.variables["latitude"][:], latitude) or not np.array_equal(destination.variables["longitude"][:], longitude):
                raise RuntimeError("Partial file has a different spatial resolution")
            if len(destination.dimensions["time"]) > len(times):
                raise RuntimeError("Partial file contains more hours than the requested window")
            completed = np.asarray(destination.variables["completed"][:].filled(0), dtype=np.int8)
            first = int(np.count_nonzero(completed))
            if not np.array_equal(completed, np.r_[np.ones(first, dtype=np.int8), np.zeros(len(completed) - first, dtype=np.int8)]):
                raise RuntimeError("Partial file has noncontiguous completed hours")
            existing = np.asarray(destination.variables["time"][:first], dtype=np.int64)
            if not np.array_equal(existing, times[:first].astype(np.int64)):
                raise RuntimeError("Partial file belongs to a different time window")

        first = 0 if mode == "w" else first
        for chunk_start in range(first, len(times), 6):
            chunk_end = min(len(times), chunk_start + 6)
            first_time = datetime.fromtimestamp(int(times[chunk_start].astype(np.int64)), tz=timezone.utc)
            last_time = datetime.fromtimestamp(int(times[chunk_end - 1].astype(np.int64)), tz=timezone.utc)
            chunk_source = open_source(first_time, last_time)
            try:
                chunk = chunk_source.isel(latitude=slice(None, None, args.step), longitude=slice(None, None, args.step))
                if not np.array_equal(np.asarray(chunk.time.values, dtype="datetime64[s]"), times[chunk_start:chunk_end]):
                    raise RuntimeError("Copernicus returned a different hourly time range")
                for index in range(chunk_start, chunk_end):
                    frame = chunk.isel(time=index - chunk_start).load()
                    for name in VARIABLES:
                        values = np.asarray(frame[name].values, dtype=np.float32)
                        destination.variables[name][index, 0, :, :] = values.reshape(len(latitude), len(longitude))
                    destination.variables["time"][index] = int(times[index].astype(np.int64))
                    destination.variables["completed"][index] = 1
                    destination.sync()
                    print(f"{index + 1}/{len(times)} {times[index]} complete", flush=True)
            finally:
                chunk_source.close()
    os.replace(partial, args.output)
    print(args.output, flush=True)


def main() -> None:
    output_parser = argparse.ArgumentParser(add_help=False)
    output_parser.add_argument("--output", type=Path, default=OUTPUT)
    output, _ = output_parser.parse_known_args()
    with locked_download(output.output):
        _main()


if __name__ == "__main__":
    main()
