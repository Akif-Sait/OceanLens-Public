from __future__ import annotations

import os
from pathlib import Path
from tempfile import TemporaryDirectory

import copernicusmarine
import numpy as np
import xarray as xr


ROOT = Path(__file__).resolve().parents[1]
OUTPUT = ROOT / "data/copernicus/oceanlens_harvey_brazos_20170820_20170910.nc"
DATASET_ID = "cmems_mod_glo_phy_my_0.083deg_P1D-m"


def main() -> None:
    OUTPUT.parent.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory(prefix="oceanlens-harvey-", dir=OUTPUT.parent) as directory:
        copernicusmarine.subset(
            dataset_id=DATASET_ID,
            variables=["thetao", "so", "uo", "vo"],
            minimum_longitude=-97,
            maximum_longitude=-92,
            minimum_latitude=27,
            maximum_latitude=31,
            minimum_depth=0,
            maximum_depth=50,
            start_datetime="2017-08-20T00:00:00Z",
            end_datetime="2017-09-10T23:59:59Z",
            coordinates_selection_method="nearest",
            output_directory=directory,
            output_filename="source.nc",
            netcdf_compression_level=4,
            overwrite=True,
        )
        with xr.open_dataset(Path(directory) / "source.nc") as source:
            if not {"thetao", "so", "uo", "vo"}.issubset(source.data_vars):
                raise ValueError("Reanalysis omitted a required physical field")
            if source.depth.size < 3 or source.time.size < 15:
                raise ValueError("Reanalysis lacks the required depth or time coverage")
            times = source.time.values.astype("datetime64[s]")
            if not np.all(np.diff(times) == np.timedelta64(1, "D")):
                raise ValueError("Reanalysis has a gap in daily coverage")
            source.attrs["oceanlens_source_dataset_ids"] = DATASET_ID
            source.attrs["oceanlens_case"] = "Hurricane Harvey 2017, Brazos River coastal plume screening"
            source.to_netcdf(Path(directory) / "verified.nc")
        os.replace(Path(directory) / "verified.nc", OUTPUT)
    print(f"READY {OUTPUT}", flush=True)


if __name__ == "__main__":
    main()
