from __future__ import annotations

import hashlib
from datetime import datetime, timezone
from pathlib import Path
from typing import Iterable

import numpy as np
import xarray as xr

from .fixture import OceanDataset
from .models import DatasetSummary, ObservationSummary, OriginKind, VariableMetadata


VARIABLE_ALIASES = {
    "temperature": ("sea_water_potential_temperature", "thetao", "temperature", "temp"),
    "salinity": ("sea_water_practical_salinity", "so", "salinity", "psal"),
    "eastward_velocity": ("eastward_sea_water_velocity", "uo", "u", "vozocrtx"),
    "northward_velocity": ("northward_sea_water_velocity", "vo", "v", "vomecrty"),
}
COORDINATE_ALIASES = {
    "longitude": ("longitude", "lon", "x"),
    "latitude": ("latitude", "lat", "y"),
    "depth": ("depth", "deptht", "lev", "z"),
    "time": ("time", "valid_time"),
}


class ImportValidationError(ValueError):
    pass


def _find_name(dataset: xr.Dataset, aliases: Iterable[str], *, coordinate: bool = False) -> str:
    collection = dataset.coords if coordinate else dataset.data_vars
    for name, variable in collection.items():
        standard_name = str(variable.attrs.get("standard_name", "")).lower()
        if standard_name in aliases or name.lower() in aliases:
            return name
    raise ImportValidationError(f"No supported {'coordinate' if coordinate else 'variable'} found for {tuple(aliases)}")


def _sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as source:
        for chunk in iter(lambda: source.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def _sha256_many(paths: Iterable[Path]) -> str:
    digest = hashlib.sha256()
    for path in paths:
        digest.update(_sha256(path).encode("ascii"))
    return digest.hexdigest()


def _metadata_range(variable: xr.DataArray, default_min: float, default_max: float) -> tuple[float, float]:
    return float(variable.attrs.get("valid_min", default_min)), float(variable.attrs.get("valid_max", default_max))


def summarize_cf_regular_grid(
    path: str | Path,
    *,
    dataset_id: str,
    title: str,
    source_url: str | None,
    license_text: str,
    origin_kind: OriginKind,
) -> DatasetSummary:
    source_path = Path(path).resolve()
    with xr.open_dataset(source_path, decode_cf=True, mask_and_scale=True) as dataset:
        coord_names = {key: _find_name(dataset, aliases, coordinate=True) for key, aliases in COORDINATE_ALIASES.items()}
        variable_names = {key: _find_name(dataset, aliases) for key, aliases in VARIABLE_ALIASES.items()}
        longitudes = dataset[coord_names["longitude"]]
        latitudes = dataset[coord_names["latitude"]]
        depths = dataset[coord_names["depth"]]
        times = [np.datetime64(value).astype("datetime64[ms]").astype(datetime).replace(tzinfo=timezone.utc) for value in dataset[coord_names["time"]].values]
        temperature = dataset[variable_names["temperature"]]
        salinity = dataset[variable_names["salinity"]]
        eastward = dataset[variable_names["eastward_velocity"]]
        northward = dataset[variable_names["northward_velocity"]]
        temperature_range = _metadata_range(temperature, -10, 40)
        salinity_range = _metadata_range(salinity, 0, 50)
        eastward_range = _metadata_range(eastward, -5, 5)
        northward_range = _metadata_range(northward, -5, 5)
        speed_max = float(np.hypot(max(map(abs, eastward_range)), max(map(abs, northward_range))))
        summary = DatasetSummary(
            id=dataset_id, title=title, origin_kind=origin_kind,
            source_name=str(dataset.attrs.get("title", "CF-compliant NetCDF source")), source_url=source_url,
            license=str(dataset.attrs.get("license", license_text)), checksum=_sha256(source_path),
            retrieved_at=datetime.fromtimestamp(source_path.stat().st_mtime, tz=timezone.utc),
            longitude_range=(float(longitudes.values[0]), float(longitudes.values[-1])),
            latitude_range=(float(latitudes.values[0]), float(latitudes.values[-1])),
            depth_range_m=(float(depths.values[0]), float(depths.values[-1])), times=times,
            variables=[
                VariableMetadata(id="temperature", label="Potential temperature", quantity=str(temperature.attrs.get("standard_name", "sea_water_potential_temperature")), units=str(temperature.attrs.get("units", "unknown")), valid_min=temperature_range[0], valid_max=temperature_range[1], palette="thermal"),
                VariableMetadata(id="salinity", label="Practical salinity", quantity=str(salinity.attrs.get("standard_name", "sea_water_practical_salinity")), units=str(salinity.attrs.get("units", "unknown")), valid_min=salinity_range[0], valid_max=salinity_range[1], palette="haline"),
                VariableMetadata(id="speed", label="Current speed", quantity="sea_water_speed", units="m s-1", valid_min=0, valid_max=speed_max, palette="viridis"),
            ],
        )
    return summary


def summarize_copernicus_global_surface(currents_path: str | Path, temperature_path: str | Path, salinity_path: str | Path) -> DatasetSummary:
    source_paths = tuple(Path(path).resolve() for path in (currents_path, temperature_path, salinity_path))
    with (
        xr.open_dataset(source_paths[0], decode_cf=True, mask_and_scale=True) as currents,
        xr.open_dataset(source_paths[1], decode_cf=True, mask_and_scale=True) as temperature_source,
        xr.open_dataset(source_paths[2], decode_cf=True, mask_and_scale=True) as salinity_source,
    ):
        longitude_name = _find_name(currents, COORDINATE_ALIASES["longitude"], coordinate=True)
        latitude_name = _find_name(currents, COORDINATE_ALIASES["latitude"], coordinate=True)
        depth_name = _find_name(currents, COORDINATE_ALIASES["depth"], coordinate=True)
        time_name = _find_name(currents, COORDINATE_ALIASES["time"], coordinate=True)
        longitudes, latitudes, depths = currents[longitude_name], currents[latitude_name], currents[depth_name]
        times = [np.datetime64(value).astype("datetime64[ms]").astype(datetime).replace(tzinfo=timezone.utc) for value in currents[time_name].values]
        temperature, salinity, eastward, northward = temperature_source["thetao"], salinity_source["so"], currents["uo"], currents["vo"]
        temperature_range = _metadata_range(temperature, -10, 40)
        salinity_range = _metadata_range(salinity, 0, 50)
        eastward_range = _metadata_range(eastward, -5, 5)
        northward_range = _metadata_range(northward, -5, 5)
        speed_max = float(np.hypot(max(map(abs, eastward_range)), max(map(abs, northward_range))))
        return DatasetSummary(
            id="copernicus-glo12-global-surface", title="Global GLO12 surface analysis - native 1/12 degree grid", origin_kind=OriginKind.ANALYSIS,
            source_name="Copernicus Marine Global Ocean Physics Analysis and Forecast", source_url="https://doi.org/10.48670/moi-00016", license="Copernicus Marine Service terms apply",
            checksum=_sha256_many(source_paths), retrieved_at=datetime.fromtimestamp(max(path.stat().st_mtime for path in source_paths), tz=timezone.utc),
            longitude_range=(float(longitudes.values[0]), float(longitudes.values[-1])), latitude_range=(float(latitudes.values[0]), float(latitudes.values[-1])), depth_range_m=(float(depths.values[0]), float(depths.values[-1])), times=times,
            variables=[
                VariableMetadata(id="temperature", label="Potential temperature", quantity="sea_water_potential_temperature", units=str(temperature.attrs.get("units", "degrees_C")), valid_min=temperature_range[0], valid_max=temperature_range[1], palette="thermal"),
                VariableMetadata(id="salinity", label="Practical salinity", quantity="sea_water_practical_salinity", units=str(salinity.attrs.get("units", "1e-3")), valid_min=salinity_range[0], valid_max=salinity_range[1], palette="haline"),
                VariableMetadata(id="speed", label="Current speed", quantity="sea_water_speed", units="m s-1", valid_min=0, valid_max=speed_max, palette="viridis"),
            ],
        )


def load_copernicus_global_surface(
    currents_path: str | Path,
    temperature_path: str | Path,
    salinity_path: str | Path,
) -> OceanDataset:
    source_paths = tuple(Path(path).resolve() for path in (currents_path, temperature_path, salinity_path))
    if missing := [path for path in source_paths if not path.is_file()]:
        raise ImportValidationError(f"Global surface source missing: {missing}")

    with (
        xr.open_dataset(source_paths[0], decode_cf=True, mask_and_scale=True) as currents,
        xr.open_dataset(source_paths[1], decode_cf=True, mask_and_scale=True) as temperature_source,
        xr.open_dataset(source_paths[2], decode_cf=True, mask_and_scale=True) as salinity_source,
    ):
        longitude_name = _find_name(currents, COORDINATE_ALIASES["longitude"], coordinate=True)
        latitude_name = _find_name(currents, COORDINATE_ALIASES["latitude"], coordinate=True)
        depth_name = _find_name(currents, COORDINATE_ALIASES["depth"], coordinate=True)
        time_name = _find_name(currents, COORDINATE_ALIASES["time"], coordinate=True)
        expected_dims = (time_name, depth_name, latitude_name, longitude_name)
        longitudes = np.asarray(currents[longitude_name].values, dtype=np.float32)
        latitudes = np.asarray(currents[latitude_name].values, dtype=np.float32)
        depths = np.asarray(currents[depth_name].values, dtype=np.float32)

        def loaded(source: xr.Dataset, variable: str) -> np.ndarray:
            values = np.asarray(source[variable].transpose(*expected_dims).values, dtype=np.float32)
            values[~np.isfinite(values)] = np.nan
            return values

        eastward = loaded(currents, "uo")
        northward = loaded(currents, "vo")
        temperature = loaded(temperature_source, "thetao")
        salinity = loaded(salinity_source, "so")
        times = [
            np.datetime64(value).astype("datetime64[ms]").astype(datetime).replace(tzinfo=timezone.utc)
            for value in currents[time_name].values
        ]

    if not (temperature.shape == salinity.shape == eastward.shape == northward.shape):
        raise ImportValidationError("Global surface fields do not share one grid")
    wet_mask = (
        np.all(np.isfinite(temperature), axis=0)
        & np.all(np.isfinite(salinity), axis=0)
        & np.all(np.isfinite(eastward), axis=0)
        & np.all(np.isfinite(northward), axis=0)
    )
    summary = DatasetSummary(
        id="copernicus-glo12-global-surface",
        title="Global GLO12 surface analysis - native 1/12 degree grid",
        origin_kind=OriginKind.ANALYSIS,
        source_name="Copernicus Marine Global Ocean Physics Analysis and Forecast",
        source_url="https://doi.org/10.48670/moi-00016",
        license="Copernicus Marine Service terms apply",
        checksum=_sha256_many(source_paths),
        retrieved_at=datetime.fromtimestamp(max(path.stat().st_mtime for path in source_paths), tz=timezone.utc),
        longitude_range=(float(longitudes[0]), float(longitudes[-1])),
        latitude_range=(float(latitudes[0]), float(latitudes[-1])),
        depth_range_m=(float(depths[0]), float(depths[-1])),
        times=times,
        variables=[
            VariableMetadata(id="temperature", label="Potential temperature", quantity="sea_water_potential_temperature", units="degrees_C", valid_min=float(np.nanmin(temperature)), valid_max=float(np.nanmax(temperature)), palette="thermal"),
            VariableMetadata(id="salinity", label="Practical salinity", quantity="sea_water_practical_salinity", units="1e-3", valid_min=float(np.nanmin(salinity)), valid_max=float(np.nanmax(salinity)), palette="haline"),
            VariableMetadata(id="speed", label="Current speed", quantity="sea_water_speed", units="m s-1", valid_min=0, valid_max=float(np.nanmax(np.hypot(eastward, northward))), palette="viridis"),
        ],
    )
    return OceanDataset(summary, longitudes, latitudes, depths, times, temperature, salinity, eastward, northward, wet_mask, [])


def load_cf_regular_grid(
    path: str | Path,
    *,
    dataset_id: str = "glorys-indian-ocean-2024-06",
    title: str = "GLORYS Indian Ocean subset",
    source_url: str | None = None,
    license_text: str = "See source dataset license",
    origin_kind: OriginKind = OriginKind.REANALYSIS,
) -> OceanDataset:
    source_path = Path(path).resolve()
    if not source_path.is_file():
        raise ImportValidationError(f"NetCDF source not found: {source_path}")
    dataset = xr.open_dataset(source_path, decode_cf=True, mask_and_scale=True)
    coord_names = {key: _find_name(dataset, aliases, coordinate=True) for key, aliases in COORDINATE_ALIASES.items()}
    variable_names = {key: _find_name(dataset, aliases) for key, aliases in VARIABLE_ALIASES.items()}
    longitudes = np.asarray(dataset[coord_names["longitude"]].values, dtype=np.float32)
    latitudes = np.asarray(dataset[coord_names["latitude"]].values, dtype=np.float32)
    depths = np.asarray(dataset[coord_names["depth"]].values, dtype=np.float32)
    if any(values.ndim != 1 for values in (longitudes, latitudes, depths)):
        raise ImportValidationError("Only regular one-dimensional longitude/latitude/depth grids are supported")
    if not all(np.all(np.diff(values) > 0) for values in (longitudes, latitudes, depths)):
        raise ImportValidationError("Coordinates must be strictly increasing; normalize explicitly before import")
    expected_dims = (coord_names["time"], coord_names["depth"], coord_names["latitude"], coord_names["longitude"])

    def field(name: str) -> np.ndarray:
        variable = dataset[variable_names[name]]
        missing = set(expected_dims) - set(variable.dims)
        if missing:
            raise ImportValidationError(f"{variable.name} is missing dimensions {sorted(missing)}")
        values = np.asarray(variable.transpose(*expected_dims).values, dtype=np.float32)
        values[~np.isfinite(values)] = np.nan
        return values

    temperature = field("temperature")
    salinity = field("salinity")
    eastward = field("eastward_velocity")
    northward = field("northward_velocity")
    if not (temperature.shape == salinity.shape == eastward.shape == northward.shape):
        raise ImportValidationError("Core field shapes differ; staggered grids require a dedicated adapter")
    wet_mask = np.any(np.isfinite(temperature), axis=0)
    times = [np.datetime64(value).astype("datetime64[ms]").astype(datetime).replace(tzinfo=timezone.utc) for value in dataset[coord_names["time"]].values]
    checksum = _sha256(source_path)
    summary = DatasetSummary(
        id=dataset_id, title=title, origin_kind=origin_kind,
        source_name=str(dataset.attrs.get("title", "CF-compliant NetCDF source")), source_url=source_url,
        license=str(dataset.attrs.get("license", license_text)), checksum=checksum,
        retrieved_at=datetime.fromtimestamp(source_path.stat().st_mtime, tz=timezone.utc),
        longitude_range=(float(longitudes[0]), float(longitudes[-1])),
        latitude_range=(float(latitudes[0]), float(latitudes[-1])), depth_range_m=(float(depths[0]), float(depths[-1])), times=times,
        variables=[
            VariableMetadata(id="temperature", label="Potential temperature", quantity=str(dataset[variable_names["temperature"]].attrs.get("standard_name", "sea_water_potential_temperature")), units=str(dataset[variable_names["temperature"]].attrs.get("units", "unknown")), valid_min=float(np.nanmin(temperature)), valid_max=float(np.nanmax(temperature)), palette="thermal"),
            VariableMetadata(id="salinity", label="Practical salinity", quantity=str(dataset[variable_names["salinity"]].attrs.get("standard_name", "sea_water_practical_salinity")), units=str(dataset[variable_names["salinity"]].attrs.get("units", "unknown")), valid_min=float(np.nanmin(salinity)), valid_max=float(np.nanmax(salinity)), palette="haline"),
            VariableMetadata(id="speed", label="Current speed", quantity="sea_water_speed", units="m s-1", valid_min=0, valid_max=float(np.nanmax(np.hypot(eastward, northward))), palette="viridis"),
        ],
    )
    return OceanDataset(summary, longitudes, latitudes, depths, times, temperature, salinity, eastward, northward, wet_mask, [])


def load_argo_profiles(path: str | Path) -> list[dict[str, object]]:
    source_path = Path(path).resolve()
    dataset = xr.open_dataset(source_path, decode_cf=True, mask_and_scale=True)
    required = ("LATITUDE", "LONGITUDE", "JULD", "PRES", "TEMP", "PSAL")
    missing = [name for name in required if name not in dataset]
    if missing:
        raise ImportValidationError(f"Argo file is missing {missing}")
    observations: list[dict[str, object]] = []
    profile_count = int(dataset.sizes.get("N_PROF", 1))
    for profile_index in range(profile_count):
        def profile_values(name: str) -> np.ndarray:
            values = dataset[name]
            if "N_PROF" in values.dims:
                values = values.isel(N_PROF=profile_index)
            return np.asarray(values.values)
        pressure = profile_values("PRES").astype(np.float64)
        temperature = profile_values("TEMP").astype(np.float64)
        salinity = profile_values("PSAL").astype(np.float64)
        valid = np.isfinite(pressure) & np.isfinite(temperature) & np.isfinite(salinity)
        for variable_name in ("PRES_QC", "TEMP_QC", "PSAL_QC"):
            if variable_name in dataset:
                qc = np.char.strip(profile_values(variable_name).astype(str))
                valid &= qc == "1"
        if not np.any(valid):
            continue
        latitude = float(np.ravel(profile_values("LATITUDE"))[0])
        longitude = float(np.ravel(profile_values("LONGITUDE"))[0])
        # GSW may replace this documented approximation when the science extra is installed.
        depth_m = pressure[valid] * (1 - 5.92e-3 * np.sin(np.deg2rad(latitude)) ** 2)
        observed_at = np.datetime64(np.ravel(profile_values("JULD"))[0]).astype("datetime64[ms]").astype(datetime).replace(tzinfo=timezone.utc)
        platform = "unknown"
        if "PLATFORM_NUMBER" in dataset:
            platform = "".join(np.ravel(profile_values("PLATFORM_NUMBER")).astype(str)).strip()
        observations.append({
            "summary": ObservationSummary(id=f"argo-{platform or profile_index}", platform_type="argo", latitude=latitude, longitude=longitude, observed_at=observed_at, max_depth_m=float(np.max(depth_m)), data_mode="source", qc_status="core variables QC=1", source_name=str(dataset.attrs.get("title", source_path.name)), source_url=None),
            "depth_m": depth_m.astype(np.float32), "temperature": temperature[valid].astype(np.float32), "salinity": salinity[valid].astype(np.float32),
        })
    return observations
