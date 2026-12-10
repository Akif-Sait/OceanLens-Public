from __future__ import annotations

import argparse
import hashlib
import json
from pathlib import Path

import netCDF4
import numpy as np


ROOT = Path(__file__).resolve().parents[1]
SOURCE_URL = (
    "https://dap.ceda.ac.uk/thredds/dodsC/bodc/gebco/global/gebco_2025/"
    "ice_surface_elevation/netcdf/GEBCO_2025.nc"
)
DOI_URL = "https://doi.org/10.5285/37c52e96-24ea-67ce-e063-7086abc05f29"


def coordinate_slice(values: netCDF4.Variable, minimum: float, maximum: float, stride: int) -> slice:
    first = float(values[0])
    step = float(values[1] - values[0])
    start = max(0, int(np.ceil((minimum - first) / step)))
    stop = min(len(values), int(np.floor((maximum - first) / step)) + 1)
    if start >= stop:
        raise ValueError(f"requested interval {minimum}..{maximum} does not overlap the source grid")
    return slice(start, stop, stride)


def download_subset(
    output_path: Path,
    west: float,
    east: float,
    south: float,
    north: float,
    rows_per_request: int,
    stride: int,
) -> dict[str, object]:
    output_path.parent.mkdir(parents=True, exist_ok=True)
    temporary_path = output_path.with_suffix(output_path.suffix + ".partial")
    with netCDF4.Dataset(SOURCE_URL) as source:
        longitude_slice = coordinate_slice(source.variables["lon"], west, east, stride)
        latitude_slice = coordinate_slice(source.variables["lat"], south, north, stride)
        longitudes = np.asarray(source.variables["lon"][longitude_slice], dtype=np.float64)
        latitudes = np.asarray(source.variables["lat"][latitude_slice], dtype=np.float64)
        with netCDF4.Dataset(temporary_path, "w", format="NETCDF4") as target:
            target.createDimension("lat", len(latitudes))
            target.createDimension("lon", len(longitudes))
            latitude_variable = target.createVariable("lat", "f8", ("lat",))
            longitude_variable = target.createVariable("lon", "f8", ("lon",))
            elevation_variable = target.createVariable(
                "elevation",
                "i2",
                ("lat", "lon"),
                zlib=True,
                complevel=4,
                shuffle=True,
                chunksizes=(min(512, len(latitudes)), min(512, len(longitudes))),
            )
            latitude_variable[:] = latitudes
            longitude_variable[:] = longitudes
            latitude_variable.setncatts({"standard_name": "latitude", "units": "degrees_north"})
            longitude_variable.setncatts({"standard_name": "longitude", "units": "degrees_east"})
            elevation_variable.setncatts({
                "standard_name": "height_above_mean_sea_level",
                "long_name": "Elevation relative to sea level",
                "units": "m",
            })
            target.setncatts({
                "title": "OceanLens regional subset of the GEBCO_2025 Grid",
                "source": SOURCE_URL,
                "source_doi": DOI_URL,
                "geospatial_lon_min": float(longitudes[0]),
                "geospatial_lon_max": float(longitudes[-1]),
                "geospatial_lat_min": float(latitudes[0]),
                "geospatial_lat_max": float(latitudes[-1]),
                "purpose": "Bathymetric boundary conditions and static machine-learning features; not for navigation",
            })
            source_elevation = source.variables["elevation"]
            for output_start in range(0, len(latitudes), rows_per_request):
                output_stop = min(output_start + rows_per_request, len(latitudes))
                source_start = latitude_slice.start + output_start * stride
                source_stop = min(latitude_slice.stop, latitude_slice.start + output_stop * stride)
                elevation_variable[output_start:output_stop] = source_elevation[
                    source_start:source_stop:stride,
                    longitude_slice,
                ]
                print(f"downloaded rows {output_stop:,}/{len(latitudes):,}", flush=True)
    temporary_path.replace(output_path)
    checksum = hashlib.sha256(output_path.read_bytes()).hexdigest()
    manifest = {
        "path": str(output_path.relative_to(ROOT)),
        "sha256": checksum,
        "source": SOURCE_URL,
        "source_doi": DOI_URL,
        "source_resolution_arc_seconds": 15,
        "subset_resolution_arc_seconds": 15 * stride,
        "shape": {"latitude": len(latitudes), "longitude": len(longitudes)},
        "bounds": {
            "west": float(longitudes[0]),
            "east": float(longitudes[-1]),
            "south": float(latitudes[0]),
            "north": float(latitudes[-1]),
        },
        "limitations": [
            "GEBCO is a heterogeneous global compilation and is not a navigation product.",
            "A shallow cell is not proof of coral reef habitat; reef classification needs a separate source.",
        ],
    }
    output_path.with_suffix(".manifest.json").write_text(json.dumps(manifest, indent=2), encoding="utf-8")
    return manifest


def main() -> None:
    parser = argparse.ArgumentParser(description="Download a bounded native-resolution GEBCO_2025 elevation grid")
    parser.add_argument("--west", type=float, default=60.0)
    parser.add_argument("--east", type=float, default=100.0)
    parser.add_argument("--south", type=float, default=-10.0)
    parser.add_argument("--north", type=float, default=30.0)
    parser.add_argument("--rows-per-request", type=int, default=400)
    parser.add_argument("--stride", type=int, default=4, help="Sample every N native 15 arc-second cells; 4 gives a 1 arc-minute regional grid")
    parser.add_argument("--output", type=Path, default=ROOT / "data" / "bathymetry" / "gebco_2025_indian_ocean.nc")
    arguments = parser.parse_args()
    manifest = download_subset(
        arguments.output,
        arguments.west,
        arguments.east,
        arguments.south,
        arguments.north,
        arguments.rows_per_request,
        arguments.stride,
    )
    print(json.dumps(manifest, indent=2))


if __name__ == "__main__":
    main()
