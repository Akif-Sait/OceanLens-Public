from __future__ import annotations

from pathlib import Path

import xarray as xr


ROOT = Path(__file__).resolve().parents[1]
SOURCE_DIR = ROOT / "data" / "copernicus"
OUTPUT_PATH = SOURCE_DIR / "oceanlens_indian_latest.nc"
DEPTH_LABELS = ("0", "266", "1062", "1942")


def load_depth_series(prefix: str, variable_names: tuple[str, ...]) -> xr.Dataset:
    parts = []
    for depth_label in DEPTH_LABELS:
        source_path = SOURCE_DIR / f"{prefix}_{depth_label}m.nc"
        if not source_path.is_file():
            raise FileNotFoundError(source_path)
        with xr.open_dataset(source_path, decode_cf=True, mask_and_scale=True) as source:
            parts.append(source[list(variable_names)].load())
    return xr.concat(parts, dim="depth").sortby("depth")


def main() -> None:
    currents = load_depth_series("currents", ("uo", "vo"))
    temperature = load_depth_series("temperature", ("thetao",))
    salinity = load_depth_series("salinity", ("so",))
    dataset = xr.merge((temperature, salinity, currents), compat="equals", join="exact")
    dataset = dataset.transpose("time", "depth", "latitude", "longitude")
    dataset.attrs.update(
        title="Copernicus Marine Global Ocean Physics Analysis and Forecast — Indian Ocean operational subset",
        source="Mercator Ocean International GLO12 via Copernicus Marine Service",
        source_url="https://doi.org/10.48670/moi-00016",
        product_id="GLOBAL_ANALYSISFORECAST_PHY_001_024",
        horizontal_resolution="1/12 degree",
        selected_depths=", ".join(f"{float(depth):.8g} m" for depth in dataset.depth.values),
        wet_mask="Finite model cells; NaN is land or below seafloor",
        license="Copernicus Marine Service terms apply",
    )
    encoding = {name: {"zlib": True, "complevel": 4, "dtype": "float32"} for name in dataset.data_vars}
    dataset.to_netcdf(OUTPUT_PATH, engine="h5netcdf", encoding=encoding)
    print(f"Wrote {OUTPUT_PATH} ({OUTPUT_PATH.stat().st_size / 1_048_576:.2f} MiB)")


if __name__ == "__main__":
    main()
