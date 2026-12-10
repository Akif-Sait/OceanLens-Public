from __future__ import annotations

import asyncio
import csv
import io
import json
import math
import xml.etree.ElementTree as ET
from collections import Counter
from datetime import datetime, timedelta, timezone
from pathlib import Path
from time import monotonic

import httpx

from .models import (
    InstrumentCatalog,
    InstrumentHistory,
    InstrumentHistoryPoint,
    InstrumentSourceSummary,
    InstrumentSummary,
)


NDBC_ACTIVE_URL = "https://www.ndbc.noaa.gov/activestations.xml"
NDBC_REALTIME_ROOT = "https://www.ndbc.noaa.gov/data/realtime2"
OCEANOPS_SOURCE_URL = "https://osmc.noaa.gov/erddap/info/OceanOPS_platform_metadata/index.html"
OCEANOPS_QUERY_URL = (
    "https://osmc.noaa.gov/erddap/tabledap/OceanOPS_platform_metadata.csv?"
    "PTF_ID%2CREF%2CWMO%2CSTATUS%2CPTF_MODEL%2CPTF_TYPE%2CPTF_FAMILY%2C"
    "PROGRAM%2CCOUNTRY%2CLAST_LOC_LAT%2CLAST_LOC_LON%2CLAST_LOC_DATE%2C"
    "LAST_OBS_DATE%2CDEPL_LAT%2CDEPL_LON&STATUS%3D%22OPERATIONAL%22"
)

_CACHE_TTL_SECONDS = 15 * 60
_CACHE_PATH = Path(__file__).resolve().parents[2] / "data" / "cache" / "instrument_catalog.json"
_catalog_cache: InstrumentCatalog | None = None
_catalog_expires_at = 0.0
_catalog_lock = asyncio.Lock()


def _parse_datetime(value: str | None) -> datetime | None:
    if not value:
        return None
    normalized = value.strip().replace("UTC", "+00:00").replace("Z", "+00:00")
    if not normalized:
        return None
    try:
        parsed = datetime.fromisoformat(normalized)
    except ValueError:
        return None
    return parsed.replace(tzinfo=parsed.tzinfo or timezone.utc).astimezone(timezone.utc)


def _safe_float(value: str | None) -> float | None:
    try:
        parsed = float(value or "")
    except ValueError:
        return None
    return parsed if math.isfinite(parsed) else None


def _ndbc_platform_type(raw_type: str, is_dart: bool) -> str:
    if is_dart or raw_type == "dart":
        return "tsunami_buoy"
    return {
        "buoy": "moored_buoy",
        "tao": "tropical_mooring",
        "fixed": "coastal_station",
        "oilrig": "fixed_platform",
        "usv": "autonomous_surface_vehicle",
    }.get(raw_type, "other")


def parse_ndbc_active(xml_text: str) -> tuple[list[InstrumentSummary], datetime | None]:
    root = ET.fromstring(xml_text)
    updated_at = _parse_datetime(root.attrib.get("created"))
    instruments: list[InstrumentSummary] = []
    for station in root.findall("station"):
        latitude = _safe_float(station.attrib.get("lat"))
        longitude = _safe_float(station.attrib.get("lon"))
        station_id = station.attrib.get("id", "").strip().upper()
        if not station_id or latitude is None or longitude is None:
            continue
        raw_type = station.attrib.get("type", "other").strip().lower()
        recent_flags = {
            "meteorology": station.attrib.get("met") == "y",
            "currents": station.attrib.get("currents") == "y",
            "water_quality": station.attrib.get("waterquality") == "y",
            "water_level": station.attrib.get("dart") == "y" or raw_type == "dart",
        }
        measurements = [name for name, available in recent_flags.items() if available]
        platform_type = _ndbc_platform_type(raw_type, recent_flags["water_level"])
        instruments.append(InstrumentSummary(
            id=f"ndbc:{station_id}",
            network_id=station_id,
            name=station.attrib.get("name") or f"NDBC station {station_id}",
            platform_type=platform_type,
            latitude=latitude,
            longitude=longitude,
            status="active",
            latest_observation_at=updated_at if measurements else None,
            metadata_updated_at=updated_at,
            elevation_m=_safe_float(station.attrib.get("elev")),
            measurements=measurements,
            owner=station.attrib.get("owner") or None,
            program=station.attrib.get("pgm") or None,
            source_name="NOAA National Data Buoy Center",
            source_url=f"https://www.ndbc.noaa.gov/station_page.php?station={station_id.lower()}",
            history_available=platform_type != "tsunami_buoy" and raw_type != "tao",
        ))
    return instruments, updated_at


def _oceanops_platform_type(raw_type: str) -> str:
    normalized = raw_type.strip().upper()
    if normalized in {"FLOAT", "FLOAT_DEEP", "FLOAT_COASTAL"}:
        return "argo_float"
    return {
        "SVP": "drifting_buoy",
        "MET_MB": "moored_buoy",
        "TROPICAL_MB": "tropical_mooring",
        "WAVE_MB": "wave_buoy",
        "TSUNAMETER": "tsunami_buoy",
        "TIDE_GAUGE": "tide_gauge",
        "HF_RADAR": "hf_radar",
        "GLIDER": "glider",
        "ICEBUOY": "ice_buoy",
        "SAILDRONE": "autonomous_surface_vehicle",
        "VOS_MWS": "research_vessel",
        "VOS_AWS": "research_vessel",
        "TSG": "research_vessel",
        "SUB_M": "subsurface_mooring",
        "FIXED": "coastal_station",
        "TAGGED ANIMAL": "animal_borne_sensor",
    }.get(normalized, "other")


def _measurements_for_oceanops(platform_type: str) -> list[str]:
    return {
        "argo_float": ["temperature", "salinity", "pressure"],
        "drifting_buoy": ["surface_temperature", "position", "drift_velocity"],
        "moored_buoy": ["meteorology", "waves", "water_temperature"],
        "tropical_mooring": ["meteorology", "temperature_profile", "currents"],
        "wave_buoy": ["wave_height", "wave_period", "wave_direction"],
        "tsunami_buoy": ["water_column_height", "pressure"],
        "tide_gauge": ["sea_level"],
        "hf_radar": ["surface_currents"],
        "glider": ["temperature", "salinity", "pressure", "position"],
        "ice_buoy": ["ice_position", "meteorology"],
        "autonomous_surface_vehicle": ["meteorology", "surface_ocean"],
        "research_vessel": ["meteorology", "surface_ocean"],
        "subsurface_mooring": ["temperature", "salinity", "currents"],
        "coastal_station": ["meteorology", "water_level"],
        "animal_borne_sensor": ["temperature", "pressure", "position"],
    }.get(platform_type, [])


def parse_oceanops_csv(csv_text: str) -> tuple[list[InstrumentSummary], datetime | None]:
    rows = csv.DictReader(io.StringIO(csv_text))
    instruments_by_id: dict[str, InstrumentSummary] = {}
    latest_metadata: datetime | None = None
    for row in rows:
        platform_id = (row.get("PTF_ID") or "").strip()
        if not platform_id.isdigit():
            continue
        latitude = _safe_float(row.get("LAST_LOC_LAT"))
        longitude = _safe_float(row.get("LAST_LOC_LON"))
        if latitude is None:
            latitude = _safe_float(row.get("DEPL_LAT"))
        if longitude is None:
            longitude = _safe_float(row.get("DEPL_LON"))
        if latitude is None or longitude is None or not (-90 <= latitude <= 90 and -180 <= longitude <= 180):
            continue
        observed_at = _parse_datetime(row.get("LAST_OBS_DATE")) or _parse_datetime(row.get("LAST_LOC_DATE"))
        latest_metadata = max(filter(None, [latest_metadata, observed_at]), default=latest_metadata)
        raw_type = row.get("PTF_TYPE") or ""
        platform_type = _oceanops_platform_type(raw_type)
        network_id = (row.get("WMO") or row.get("REF") or platform_id).strip()
        existing = instruments_by_id.get(platform_id)
        if existing:
            existing.measurements = sorted(set(existing.measurements + _measurements_for_oceanops(platform_type)))
            continue
        instruments_by_id[platform_id] = InstrumentSummary(
            id=f"oceanops:{platform_id}",
            network_id=network_id,
            name=f"{platform_type.replace('_', ' ').title()} {network_id}",
            platform_type=platform_type,
            latitude=latitude,
            longitude=longitude,
            status=(row.get("STATUS") or "operational").lower(),
            latest_observation_at=observed_at,
            metadata_updated_at=observed_at,
            measurements=_measurements_for_oceanops(platform_type),
            program=(row.get("PROGRAM") or None),
            country=(row.get("COUNTRY") or None),
            model=(row.get("PTF_MODEL") or None),
            source_name="OceanOPS via NOAA OSMC ERDDAP",
            source_url=f"https://www.ocean-ops.org/board/wa/Platform?ref={network_id}",
            history_available=False,
        )
    return list(instruments_by_id.values()), latest_metadata


async def _fetch_sources() -> InstrumentCatalog:
    headers = {"User-Agent": "OceanLens/0.1 (scientific visualization prototype)"}
    async with httpx.AsyncClient(headers=headers, timeout=httpx.Timeout(45.0)) as client:
        results = await asyncio.gather(
            client.get(NDBC_ACTIVE_URL, follow_redirects=True),
            client.get(OCEANOPS_QUERY_URL, follow_redirects=True),
            return_exceptions=True,
        )
    instruments: list[InstrumentSummary] = []
    sources: list[InstrumentSourceSummary] = []
    source_specs = [
        ("ndbc", "NOAA NDBC active stations", NDBC_ACTIVE_URL, parse_ndbc_active, "Refreshed by NDBC about every five minutes; recent-data flags are retained."),
        ("oceanops", "OceanOPS operational platforms", OCEANOPS_SOURCE_URL, parse_oceanops_csv, "Operational global platform metadata served by NOAA OSMC ERDDAP."),
    ]
    for result, (source_id, label, source_url, parser, note) in zip(results, source_specs, strict=True):
        if isinstance(result, Exception):
            sources.append(InstrumentSourceSummary(id=source_id, label=label, source_url=source_url, status="unavailable", count=0, note=f"{note} Fetch failed: {result}"))
            continue
        try:
            result.raise_for_status()
            parsed, updated_at = parser(result.text)
        except Exception as error:
            sources.append(InstrumentSourceSummary(id=source_id, label=label, source_url=source_url, status="unavailable", count=0, note=f"{note} Parse failed: {error}"))
            continue
        instruments.extend(parsed)
        sources.append(InstrumentSourceSummary(id=source_id, label=label, source_url=source_url, status="live", count=len(parsed), updated_at=updated_at, note=note))
    if not instruments:
        raise RuntimeError("all instrument sources are unavailable")
    generated_at = datetime.now(timezone.utc)
    return InstrumentCatalog(
        generated_at=generated_at,
        total=len(instruments),
        by_type=dict(sorted(Counter(item.platform_type for item in instruments).items())),
        sources=sources,
        instruments=instruments,
    )


def _read_disk_cache() -> InstrumentCatalog | None:
    try:
        catalog = InstrumentCatalog.model_validate_json(_CACHE_PATH.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None
    for source in catalog.sources:
        source.status = "cached"
    return catalog


def _write_disk_cache(catalog: InstrumentCatalog) -> None:
    _CACHE_PATH.parent.mkdir(parents=True, exist_ok=True)
    temporary = _CACHE_PATH.with_suffix(".tmp")
    temporary.write_text(catalog.model_dump_json(), encoding="utf-8")
    temporary.replace(_CACHE_PATH)


async def get_instrument_catalog(force_refresh: bool = False) -> InstrumentCatalog:
    global _catalog_cache, _catalog_expires_at
    if not force_refresh and _catalog_cache is not None and monotonic() < _catalog_expires_at:
        return _catalog_cache
    async with _catalog_lock:
        if not force_refresh and _catalog_cache is not None and monotonic() < _catalog_expires_at:
            return _catalog_cache
        try:
            catalog = await _fetch_sources()
            _write_disk_cache(catalog)
        except Exception:
            catalog = _read_disk_cache()
            if catalog is None:
                raise
        _catalog_cache = catalog
        _catalog_expires_at = monotonic() + _CACHE_TTL_SECONDS
        return catalog


def parse_ndbc_realtime(text: str, since: datetime) -> tuple[dict[str, str], list[InstrumentHistoryPoint]]:
    lines = [line.strip() for line in text.splitlines() if line.strip()]
    if len(lines) < 3:
        return {}, []
    headers = lines[0].lstrip("#").split()
    units_values = lines[1].lstrip("#").split()
    units = dict(zip(headers, units_values, strict=False))
    points: list[InstrumentHistoryPoint] = []
    for line in lines[2:]:
        values = line.split()
        row = dict(zip(headers, values, strict=False))
        try:
            year = int(row.get("YY", "0"))
            year += 2000 if year < 100 else 0
            observed_at = datetime(year, int(row["MM"]), int(row["DD"]), int(row["hh"]), int(row.get("mm", "0")), tzinfo=timezone.utc)
        except (KeyError, ValueError):
            continue
        if observed_at < since:
            continue
        measurements: dict[str, float | None] = {}
        for name, value in row.items():
            if name in {"YY", "MM", "DD", "hh", "mm"}:
                continue
            parsed = _safe_float(value)
            measurements[name] = parsed if value not in {"MM", "999", "9999", "99999"} else None
        points.append(InstrumentHistoryPoint(observed_at=observed_at, measurements=measurements))
    return units, points


async def get_ndbc_history(station_id: str, hours: int = 24) -> InstrumentHistory:
    normalized_id = station_id.removeprefix("ndbc:").strip().lower()
    if not normalized_id or not normalized_id.replace("_", "").isalnum():
        raise ValueError("invalid NDBC station id")
    since = datetime.now(timezone.utc) - timedelta(hours=hours)
    urls = [f"{NDBC_REALTIME_ROOT}/{normalized_id}{suffix}" for suffix in (".txt", ".ocean", ".adcp", ".dart")]
    headers = {"User-Agent": "OceanLens/0.1 (scientific visualization prototype)"}
    async with httpx.AsyncClient(headers=headers, timeout=httpx.Timeout(25.0)) as client:
        results = await asyncio.gather(*(client.get(url, follow_redirects=True) for url in urls), return_exceptions=True)
    units: dict[str, str] = {}
    points_by_time: dict[datetime, InstrumentHistoryPoint] = {}
    used_urls: list[str] = []
    source_errors: dict[str, str] = {}
    for url, result in zip(urls, results, strict=True):
        if isinstance(result, Exception):
            source_errors[url] = str(result)
            continue
        if result.status_code != 200:
            source_errors[url] = f"HTTP {result.status_code}"
            continue
        parsed_units, points = parse_ndbc_realtime(result.text, since)
        units.update(parsed_units)
        used_urls.append(url)
        for point in points:
            existing = points_by_time.get(point.observed_at)
            if existing:
                existing.measurements.update(point.measurements)
            else:
                points_by_time[point.observed_at] = point
    return InstrumentHistory(
        instrument_id=f"ndbc:{normalized_id.upper()}",
        source_name="NOAA National Data Buoy Center",
        units=units,
        points=sorted(points_by_time.values(), key=lambda point: point.observed_at),
        source_urls=used_urls,
        source_errors=source_errors,
    )
