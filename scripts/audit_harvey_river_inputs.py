from __future__ import annotations

import hashlib
import json
from datetime import date, timedelta
from pathlib import Path

import httpx
import numpy as np


ROOT = Path(__file__).resolve().parents[1]
OUTPUT = ROOT / "data/validation"
START = date(2017, 8, 20)
END = date(2017, 9, 10)
EVENT_START = date(2017, 8, 25)
FEET3_TO_M3 = 0.028316846592
GAUGES = {
    "08116650": "Brazos near Rosharon, original single-river forcing gauge",
    "08066500": "Trinity at Romayor, upstream proxy with complete daily record",
    "08067000": "Trinity at Liberty, nearer-coast gauge with missing pre-event days",
    "08068090": "West Fork San Jacinto above Lake Houston, upstream proxy",
    "08070200": "East Fork San Jacinto near New Caney, upstream proxy",
    "08069500": "West Fork San Jacinto near Humble, no daily values in this window",
    "08072050": "San Jacinto near Sheldon, no daily discharge series in this window",
}


def source_url(site: str) -> str:
    return (
        "https://waterservices.usgs.gov/nwis/dv/?format=json"
        f"&sites={site}&startDT={START.isoformat()}&endDT={END.isoformat()}&parameterCd=00060"
    )


def summarize_discharge(payload: dict, site: str) -> dict:
    series = [
        item for item in payload.get("value", {}).get("timeSeries", [])
        if item.get("name", "").endswith(":00003")
        and item.get("sourceInfo", {}).get("siteCode", [{}])[0].get("value") == site
    ]
    if len(series) > 1:
        raise ValueError(f"Multiple daily mean discharge series for USGS {site}")
    daily = {}
    qualifiers = set()
    name = series[0]["sourceInfo"]["siteName"] if series else None
    if series:
        if series[0]["variable"]["unit"]["unitCode"] != "ft3/s":
            raise ValueError(f"Unexpected discharge unit for USGS {site}")
        for row in series[0].get("values", [{}])[0].get("value", []):
            day = date.fromisoformat(row["dateTime"][:10])
            value = float(row["value"])
            if not np.isfinite(value) or value < 0 or day in daily:
                raise ValueError(f"Invalid or duplicate discharge on {day} at USGS {site}")
            if START <= day <= END:
                daily[day] = value
                qualifiers.update(row.get("qualifiers", []))
    expected = [START + timedelta(days=offset) for offset in range((END - START).days + 1)]
    pre_event = [daily[day] for day in expected if day < EVENT_START and day in daily]
    baseline = float(np.median(pre_event)) if len(pre_event) == (EVENT_START - START).days else None
    complete_event = all(day in daily for day in expected if day >= EVENT_START)
    excess_volume = (
        sum(max(0, daily[day] - baseline) * FEET3_TO_M3 * 86_400 for day in expected if day >= EVENT_START)
        if baseline is not None and complete_event else None
    )
    peak_day = max(daily, key=daily.get) if daily else None
    return {
        "site": site,
        "name": name,
        "role": GAUGES[site],
        "unit": "ft3/s",
        "daily_mean_count": len(daily),
        "expected_day_count": len(expected),
        "missing_days": [day.isoformat() for day in expected if day not in daily],
        "qualifiers": sorted(qualifiers),
        "peak_daily_mean_ft3_s": daily[peak_day] if peak_day else None,
        "peak_day_local_calendar": peak_day.isoformat() if peak_day else None,
        "pre_event_median_ft3_s": baseline,
        "gauge_local_excess_volume_m3": excess_volume,
        "usable_as_complete_unrouted_mouth_hydrograph": False,
    }


def main() -> None:
    OUTPUT.mkdir(parents=True, exist_ok=True)
    audits = []
    with httpx.Client(timeout=60, follow_redirects=True) as client:
        for site in GAUGES:
            cached = OUTPUT / f"usgs_{site}_harvey_daily_2017.json"
            if cached.is_file():
                raw = cached.read_bytes()
            else:
                response = client.get(source_url(site))
                response.raise_for_status()
                raw = response.content
                payload = json.loads(raw)
                summarize_discharge(payload, site)
                cached.write_bytes(raw)
            audit = summarize_discharge(json.loads(raw), site)
            audit["source_url"] = source_url(site)
            audit["source_sha256"] = hashlib.sha256(raw).hexdigest()
            audits.append(audit)
            print(f"USGS {site}: {audit['daily_mean_count']}/{audit['expected_day_count']} days; peak {audit['peak_daily_mean_ft3_s']} ft3/s", flush=True)
    report = {
        "case": "Harvey 2017 river-forcing availability, not a routed estuary inflow",
        "window": {"start": START.isoformat(), "end": END.isoformat()},
        "gauges": audits,
        "limitations": [
            "USGS daily means are gauge-local calendar-day summaries. Do not treat their dates as UTC hours or resolve subdaily travel time from them.",
            "Trinity Romayor and Liberty are successive gauges on the same river and must never be summed as independent tributaries.",
            "Upstream San Jacinto gauges do not account for reservoir routing or all downstream inflows. None is a measured Gulf outlet hydrograph.",
            "A gauge-local excess integral is descriptive at that gauge, not a volume injected into the coastal model.",
        ],
    }
    destination = OUTPUT / "harvey_2017_river_input_audit.json"
    destination.write_text(json.dumps(report, indent=2), encoding="utf-8")
    print(destination, flush=True)


if __name__ == "__main__":
    main()
