import json
import os
from functools import lru_cache
from pathlib import Path

from .fixture import OceanDataset, build_fixture
from .ingest import load_argo_profiles, load_cf_regular_grid, load_copernicus_global_surface, summarize_cf_regular_grid, summarize_copernicus_global_surface
from .models import DatasetSummary, OriginKind
from .source_windows import WINDOW_DIRECTORY, window_path


PROJECT_ROOT = Path(__file__).resolve().parents[2]
DEFAULT_OPERATIONAL_PATH = PROJECT_ROOT / "data" / "copernicus" / "oceanlens_indian_latest.nc"
DEFAULT_HISTORY_PATH = PROJECT_ROOT / "data" / "training" / "copernicus" / "oceanlens_training_cube.nc"
DEFAULT_HOURLY_PATH = PROJECT_ROOT / "data" / "copernicus" / "oceanlens_indian_hourly_surface.nc"
DEFAULT_GLOBAL_HOURLY_PATH = PROJECT_ROOT / "data" / "copernicus" / "oceanlens_global_hourly_overview.nc"
DEFAULT_GODAVARI_WATER_COLUMN_PATH = PROJECT_ROOT / "data" / "copernicus" / "oceanlens_godavari_6hour_0_50m_20260921_20260924.nc"
GLOBAL_SURFACE_PATHS = (
    PROJECT_ROOT / "data" / "copernicus" / "global_surface_currents_native.nc",
    PROJECT_ROOT / "data" / "copernicus" / "global_surface_temperature_native.nc",
    PROJECT_ROOT / "data" / "copernicus" / "global_surface_salinity_native.nc",
)
SUMMARY_CACHE_PATH = PROJECT_ROOT / "data" / "cache" / "dataset_summaries.json"


@lru_cache(maxsize=1)
def get_fixture() -> OceanDataset:
    return build_fixture()


@lru_cache(maxsize=1)
def get_real_dataset() -> OceanDataset | None:
    configured_path = os.getenv("OCEANLENS_DATASET_PATH")
    path = Path(configured_path).expanduser() if configured_path else DEFAULT_OPERATIONAL_PATH
    if not path.is_file():
        return None
    is_operational = path.resolve() == DEFAULT_OPERATIONAL_PATH.resolve()
    dataset = load_cf_regular_grid(
        path,
        dataset_id="copernicus-glo12-indian-operational" if is_operational else "uploaded-cf-grid",
        title="Indian Ocean operational analysis — surface to 1,942 m" if is_operational else path.stem,
        source_url="https://doi.org/10.48670/moi-00016" if is_operational else None,
        license_text="Copernicus Marine Service terms apply" if is_operational else "See source dataset license",
        origin_kind=OriginKind.ANALYSIS if is_operational else OriginKind.UPLOAD,
    )
    argo_path = os.getenv("OCEANLENS_ARGO_PATH")
    if argo_path:
        dataset.observations.extend(load_argo_profiles(argo_path))
    return dataset


@lru_cache(maxsize=1)
def get_historical_dataset() -> OceanDataset | None:
    if not DEFAULT_HISTORY_PATH.is_file():
        return None
    return load_cf_regular_grid(
        DEFAULT_HISTORY_PATH,
        dataset_id="copernicus-glo12-indian-history-15d",
        title="Indian Ocean GLO12 daily history — 25 Aug to 8 Sep 2026",
        source_url="https://doi.org/10.48670/moi-00016",
        license_text="Copernicus Marine Service terms apply",
        origin_kind=OriginKind.REANALYSIS,
    )


@lru_cache(maxsize=1)
def get_hourly_dataset() -> OceanDataset | None:
    if not DEFAULT_HOURLY_PATH.is_file():
        return None
    return load_cf_regular_grid(
        DEFAULT_HOURLY_PATH,
        dataset_id="copernicus-glo12-indian-hourly-surface",
        title="Indian Ocean hourly surface window — analysis and forecast",
        source_url="https://doi.org/10.48670/moi-00016",
        license_text="Copernicus Marine Service terms apply",
        origin_kind=OriginKind.FORECAST,
    )


@lru_cache(maxsize=1)
def get_godavari_water_column() -> OceanDataset | None:
    if not DEFAULT_GODAVARI_WATER_COLUMN_PATH.is_file():
        return None
    return load_cf_regular_grid(
        DEFAULT_GODAVARI_WATER_COLUMN_PATH,
        dataset_id="copernicus-glo12-godavari-water-column-6h",
        title="Godavari shelf water column — 6-hour source, 0.5–47 m",
        source_url="https://doi.org/10.48670/moi-00016",
        license_text="Copernicus Marine Service terms apply",
        origin_kind=OriginKind.ANALYSIS,
    )


@lru_cache(maxsize=1)
def get_global_surface_dataset() -> OceanDataset | None:
    if not all(path.is_file() for path in GLOBAL_SURFACE_PATHS):
        return None
    return load_copernicus_global_surface(*GLOBAL_SURFACE_PATHS)


@lru_cache(maxsize=1)
def _load_global_hourly_dataset(path: Path, size: int, mtime_ns: int) -> OceanDataset:
    return load_cf_regular_grid(
        path,
        dataset_id="copernicus-glo12-global-hourly-overview",
        title="Global hourly surface overview — sampled 1° GLO12 grid",
        source_url="https://doi.org/10.48670/moi-00016",
        license_text="Copernicus Marine Service terms apply",
        origin_kind=OriginKind.FORECAST,
    )


def get_global_hourly_dataset() -> OceanDataset | None:
    if not DEFAULT_GLOBAL_HOURLY_PATH.is_file():
        return None
    stat = DEFAULT_GLOBAL_HOURLY_PATH.stat()
    return _load_global_hourly_dataset(DEFAULT_GLOBAL_HOURLY_PATH, stat.st_size, stat.st_mtime_ns)


@lru_cache(maxsize=4)
def _load_window_dataset(path: Path, size: int, mtime_ns: int) -> OceanDataset:
    region = "global" if path.stem.startswith("window-global-") else "indian"
    return load_cf_regular_grid(
        path,
        dataset_id=path.stem,
        title=f"{'Global sampled 1°' if region == 'global' else 'Indian Ocean native 1/12°'} hourly source window",
        source_url="https://doi.org/10.48670/moi-00016",
        license_text="Copernicus Marine Service terms apply",
        origin_kind=OriginKind.FORECAST,
    )


def get_window_dataset(dataset_id: str) -> OceanDataset | None:
    try:
        path = window_path(dataset_id)
    except ValueError:
        return None
    if not path.is_file():
        return None
    stat = path.stat()
    return _load_window_dataset(path, stat.st_size, stat.st_mtime_ns)


def summarize_window_dataset(path: Path) -> DatasetSummary:
    region = "global" if path.stem.startswith("window-global-") else "indian"
    return summarize_cf_regular_grid(
        path,
        dataset_id=path.stem,
        title=f"{'Global sampled 1°' if region == 'global' else 'Indian Ocean native 1/12°'} hourly source window",
        source_url="https://doi.org/10.48670/moi-00016",
        license_text="Copernicus Marine Service terms apply",
        origin_kind=OriginKind.FORECAST,
    )


def list_dataset_summaries() -> list[DatasetSummary]:
    configured_path = os.getenv("OCEANLENS_DATASET_PATH")
    real_path = Path(configured_path).expanduser() if configured_path else DEFAULT_OPERATIONAL_PATH
    window_files = sorted(WINDOW_DIRECTORY.glob("window-*.nc")) if WINDOW_DIRECTORY.is_dir() else []
    source_paths = [real_path, DEFAULT_HISTORY_PATH, DEFAULT_HOURLY_PATH, DEFAULT_GLOBAL_HOURLY_PATH, DEFAULT_GODAVARI_WATER_COLUMN_PATH, *GLOBAL_SURFACE_PATHS, *window_files]
    signature = [{"path": str(path.resolve()), "size": path.stat().st_size, "mtime_ns": path.stat().st_mtime_ns} for path in source_paths if path.is_file()]
    if SUMMARY_CACHE_PATH.is_file():
        try:
            cached = json.loads(SUMMARY_CACHE_PATH.read_text(encoding="utf-8"))
            if cached.get("signature") == signature:
                return [DatasetSummary.model_validate(item) for item in cached["summaries"]]
        except (OSError, ValueError, KeyError):
            pass
    summaries: list[DatasetSummary] = []
    if real_path.is_file():
        is_operational = real_path.resolve() == DEFAULT_OPERATIONAL_PATH.resolve()
        summaries.append(summarize_cf_regular_grid(real_path, dataset_id="copernicus-glo12-indian-operational" if is_operational else "uploaded-cf-grid", title="Indian Ocean operational analysis — surface to 1,942 m" if is_operational else real_path.stem, source_url="https://doi.org/10.48670/moi-00016" if is_operational else None, license_text="Copernicus Marine Service terms apply" if is_operational else "See source dataset license", origin_kind=OriginKind.ANALYSIS if is_operational else OriginKind.UPLOAD))
    if DEFAULT_HISTORY_PATH.is_file():
        summaries.append(summarize_cf_regular_grid(DEFAULT_HISTORY_PATH, dataset_id="copernicus-glo12-indian-history-15d", title="Indian Ocean GLO12 daily history — 25 Aug to 8 Sep 2026", source_url="https://doi.org/10.48670/moi-00016", license_text="Copernicus Marine Service terms apply", origin_kind=OriginKind.REANALYSIS))
    if DEFAULT_HOURLY_PATH.is_file():
        summaries.append(summarize_cf_regular_grid(DEFAULT_HOURLY_PATH, dataset_id="copernicus-glo12-indian-hourly-surface", title="Indian Ocean hourly surface window — analysis and forecast", source_url="https://doi.org/10.48670/moi-00016", license_text="Copernicus Marine Service terms apply", origin_kind=OriginKind.FORECAST))
    if DEFAULT_GODAVARI_WATER_COLUMN_PATH.is_file():
        summaries.append(summarize_cf_regular_grid(DEFAULT_GODAVARI_WATER_COLUMN_PATH, dataset_id="copernicus-glo12-godavari-water-column-6h", title="Godavari shelf water column — 6-hour source, 0.5–47 m", source_url="https://doi.org/10.48670/moi-00016", license_text="Copernicus Marine Service terms apply", origin_kind=OriginKind.ANALYSIS))
    if DEFAULT_GLOBAL_HOURLY_PATH.is_file():
        summaries.append(summarize_cf_regular_grid(DEFAULT_GLOBAL_HOURLY_PATH, dataset_id="copernicus-glo12-global-hourly-overview", title="Global hourly surface overview — sampled 1° GLO12 grid", source_url="https://doi.org/10.48670/moi-00016", license_text="Copernicus Marine Service terms apply", origin_kind=OriginKind.FORECAST))
    for path in window_files:
        summaries.append(summarize_window_dataset(path))
    if all(path.is_file() for path in GLOBAL_SURFACE_PATHS):
        summaries.append(summarize_copernicus_global_surface(*GLOBAL_SURFACE_PATHS))
    summaries.append(get_fixture().summary)
    SUMMARY_CACHE_PATH.parent.mkdir(parents=True, exist_ok=True)
    temporary_path = SUMMARY_CACHE_PATH.with_suffix(".tmp")
    temporary_path.write_text(json.dumps({"signature": signature, "summaries": [summary.model_dump(mode="json") for summary in summaries]}, indent=2), encoding="utf-8")
    temporary_path.replace(SUMMARY_CACHE_PATH)
    return summaries


def list_datasets() -> list[OceanDataset]:
    real = get_real_dataset()
    historical = get_historical_dataset()
    hourly = get_hourly_dataset()
    godavari_water_column = get_godavari_water_column()
    global_surface = get_global_surface_dataset()
    global_hourly = get_global_hourly_dataset()
    return ([real] if real else []) + ([historical] if historical else []) + ([hourly] if hourly else []) + ([godavari_water_column] if godavari_water_column else []) + ([global_hourly] if global_hourly else []) + ([global_surface] if global_surface else []) + [get_fixture()]


def get_dataset(dataset_id: str) -> OceanDataset:
    if dataset_id.startswith("window-"):
        dataset = get_window_dataset(dataset_id)
        if dataset is not None:
            return dataset
        raise KeyError(dataset_id)
    loaders = {
        "copernicus-glo12-indian-operational": get_real_dataset,
        "uploaded-cf-grid": get_real_dataset,
        "copernicus-glo12-indian-history-15d": get_historical_dataset,
        "copernicus-glo12-indian-hourly-surface": get_hourly_dataset,
        "copernicus-glo12-godavari-water-column-6h": get_godavari_water_column,
        "copernicus-glo12-global-hourly-overview": get_global_hourly_dataset,
        "copernicus-glo12-global-surface": get_global_surface_dataset,
        "fixture-indian-ocean-v1": get_fixture,
    }
    loader = loaders.get(dataset_id)
    if loader:
        dataset = loader()
        if dataset is not None:
            return dataset
    raise KeyError(dataset_id)
