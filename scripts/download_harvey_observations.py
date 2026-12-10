from __future__ import annotations

import json
from pathlib import Path

import httpx
import xarray as xr


ROOT = Path(__file__).resolve().parents[1]
OUTPUT = ROOT / "data/validation"
USGS_URL = (
    "https://waterservices.usgs.gov/nwis/dv/?format=json&sites=08116650"
    "&startDT=2017-08-20&endDT=2017-09-10&parameterCd=00060"
)
SMAP_URL = (
    "https://coastwatch.noaa.gov/erddap/griddap/noaacwSMAPsssDaily.nc?"
    "sss[(2017-08-20T12:00:00Z):1:(2017-09-10T12:00:00Z)][(0.0)][(27):1:(31)][(-97):1:(-92)],"
    "l2_time[(2017-08-20T12:00:00Z):1:(2017-09-10T12:00:00Z)][(0.0)][(27):1:(31)][(-97):1:(-92)]"
)


def main() -> None:
    OUTPUT.mkdir(parents=True, exist_ok=True)
    usgs_path = OUTPUT / "usgs_brazos_rosharon_08116650_harvey_2017.json"
    if not usgs_path.is_file():
        response = httpx.get(USGS_URL, timeout=60, follow_redirects=True)
        response.raise_for_status()
        payload = response.json()
        if not any(series.get("name", "").endswith(":00003") for series in payload.get("value", {}).get("timeSeries", [])):
            raise ValueError("USGS daily mean discharge series is missing")
        usgs_path.write_text(json.dumps(payload, indent=2), encoding="utf-8")
    smap_path = OUTPUT / "smap_gulf_harvey_20170820_20170910.nc"
    if not smap_path.is_file():
        response = httpx.get(SMAP_URL, timeout=120, follow_redirects=True)
        response.raise_for_status()
        if not response.content.startswith((b"CDF", b"\x89HDF")):
            raise ValueError("NOAA did not return NetCDF data")
        smap_path.write_bytes(response.content)
    with xr.open_dataset(smap_path) as satellite:
        if not {"sss", "l2_time"}.issubset(satellite.data_vars) or satellite.time.size < 10:
            raise ValueError("SMAP returned insufficient salinity or observation-time coverage")
        valid = int(satellite.sss.notnull().sum().item())
        if valid == 0:
            raise ValueError("SMAP returned no salinity pixels")
    print(f"READY {usgs_path}; {smap_path}; {valid} nonmissing SMAP pixels", flush=True)


if __name__ == "__main__":
    main()
