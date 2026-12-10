"""Export OceanLens surface forcing for independent GNOME integration checks."""

import argparse
import json
from pathlib import Path

import numpy as np
import xarray as xr

from oceanlens.store import get_dataset


def export_forcing(dataset_id: str, destination: Path) -> dict:
    source = get_dataset(dataset_id)
    if len(source.times) < 2:
        raise ValueError("Choose a time series: one snapshot is not time-varying spill forcing.")
    if source.depths_m[0] > 2:
        raise ValueError("Surface forcing export requires a source level within 2 m of the surface.")
    if destination.exists() or destination.with_suffix(".json").exists():
        raise FileExistsError("Choose a new export path; existing evidence is not overwritten.")
    wet = source.wet_mask[0]
    current = xr.Dataset(
        data_vars={
            "water_u": (("time", "lat", "lon"), np.where(wet, source.eastward_velocity[:, 0], np.nan), {"standard_name": "eastward_sea_water_velocity", "long_name": "eastward surface sea water velocity", "units": "m s-1"}),
            "water_v": (("time", "lat", "lon"), np.where(wet, source.northward_velocity[:, 0], np.nan), {"standard_name": "northward_sea_water_velocity", "long_name": "northward surface sea water velocity", "units": "m s-1"}),
        },
        coords={
            "time": ("time", np.asarray([instant.timestamp() for instant in source.times]), {"standard_name": "time", "units": "seconds since 1970-01-01 00:00:00", "calendar": "standard", "axis": "T"}),
            "lat": ("lat", source.latitudes, {"standard_name": "latitude", "units": "degrees_north", "axis": "Y"}),
            "lon": ("lon", source.longitudes, {"standard_name": "longitude", "units": "degrees_east", "axis": "X"}),
        },
        attrs={"Conventions": "CF-1.8", "title": source.summary.title, "source": source.summary.source_name, "source_checksum": source.summary.checksum, "source_depth_m": float(source.depths_m[0]), "license": source.summary.license, "comment": "Prescribed currents only. No wind, wave, oil weathering or hydrodynamic feedback. GNOME execution must be validated separately."},
    )
    destination.parent.mkdir(parents=True, exist_ok=True)
    current.to_netcdf(destination, engine="scipy", format="NETCDF3_64BIT", encoding={name: {"dtype": "float32", "_FillValue": -9999.0} for name in ("water_u", "water_v")})
    with xr.open_dataset(destination) as restored:
        for variable in ("water_u", "water_v"):
            np.testing.assert_allclose(restored[variable].values, current[variable].values, rtol=1e-6, equal_nan=True)
    report = {"dataset_id": dataset_id, "source_checksum": source.summary.checksum, "source_depth_m": float(source.depths_m[0]), "origin_kind": source.summary.origin_kind.value, "times": [instant.isoformat() for instant in source.times], "file": str(destination.resolve()), "roundtrip": "passed", "gnome_execution": "not executed", "limitations": ["Uncorrected source currents only; not an oil spill model.", "Independent GNOME loading and trajectory agreement are still required.", "Do not extend forcing beyond the last timestamp."]}
    destination.with_suffix(".json").write_text(json.dumps(report, indent=2), encoding="utf-8")
    return report


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dataset", default="copernicus-glo12-indian-history-15d")
    parser.add_argument("--output", type=Path, required=True)
    arguments = parser.parse_args()
    print(json.dumps(export_forcing(arguments.dataset, arguments.output), indent=2))
