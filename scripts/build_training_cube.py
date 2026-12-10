from __future__ import annotations

import hashlib
import json
from pathlib import Path

import xarray as xr

from oceanlens.bathymetry import derive_bathymetry_features


ROOT = Path(__file__).resolve().parents[1]
SOURCE_DIR = ROOT / "data" / "training" / "copernicus"
OUTPUT_PATH = SOURCE_DIR / "oceanlens_training_cube.nc"
GEBCO_PATH = ROOT / "data" / "bathymetry" / "gebco_2025_indian_ocean.nc"
DEPTH_LABELS = ("0m", "266m")


def load_depth_series(prefix: str, variables: tuple[str, ...]) -> xr.Dataset:
    depth_parts = []
    for label in DEPTH_LABELS:
        source_path = SOURCE_DIR / f"{prefix}_{label}.nc"
        with xr.open_dataset(source_path, decode_cf=True, mask_and_scale=True) as source:
            depth_parts.append(source[list(variables)].load())
    return xr.concat(depth_parts, dim="depth").sortby("depth")


def main() -> None:
    cube = xr.merge((
        load_depth_series("temperature", ("thetao",)),
        load_depth_series("salinity", ("so",)),
        load_depth_series("currents", ("uo", "vo")),
    ), compat="equals", join="exact").transpose("time", "depth", "latitude", "longitude")
    if not GEBCO_PATH.exists():
        raise FileNotFoundError(f"GEBCO subset missing: run scripts/download_gebco_subset.py first ({GEBCO_PATH})")
    bathymetry = derive_bathymetry_features(GEBCO_PATH, cube.latitude.values, cube.longitude.values)
    cube = xr.merge((cube, bathymetry), compat="equals", join="exact")
    cube.attrs.update(
        title="OceanLens Copernicus GLO12 sequential training window",
        source="Copernicus Marine GLOBAL_ANALYSISFORECAST_PHY_001_024",
        source_url="https://doi.org/10.48670/moi-00016",
        purpose="Short-window GPU pipeline validation; not a trained production forecast model",
        split_policy="Chronological only; normalization statistics must be fitted on the training split",
        bathymetry_source=bathymetry.attrs["bathymetry_source"],
        bathymetry_source_doi=bathymetry.attrs["bathymetry_source_doi"],
        bathymetry_constraint=bathymetry.attrs["bathymetry_constraint"],
    )
    encoding = {name: {"zlib": True, "complevel": 4, "dtype": "float32"} for name in cube.data_vars}
    cube.to_netcdf(OUTPUT_PATH, engine="h5netcdf", encoding=encoding)
    digest = hashlib.sha256(OUTPUT_PATH.read_bytes()).hexdigest()
    manifest = {
        "path": str(OUTPUT_PATH.relative_to(ROOT)),
        "sha256": digest,
        "shape": {dimension: int(size) for dimension, size in cube.sizes.items()},
        "times": [str(value) for value in cube.time.values[[0, -1]]],
        "depths_m": [float(value) for value in cube.depth.values],
        "variables": list(cube.data_vars),
        "static_features": [name for name in bathymetry.data_vars if name not in {"bathymetry_elevation_m", "bathymetry_depth_m", "coast_distance_km"}],
        "source_url": cube.attrs["source_url"],
        "bathymetry_source_doi": cube.attrs["bathymetry_source_doi"],
    }
    OUTPUT_PATH.with_suffix(".manifest.json").write_text(json.dumps(manifest, indent=2), encoding="utf-8")
    print(f"Wrote {OUTPUT_PATH} ({OUTPUT_PATH.stat().st_size / 1_048_576:.2f} MiB)")
    print(json.dumps(manifest, indent=2))


if __name__ == "__main__":
    main()
