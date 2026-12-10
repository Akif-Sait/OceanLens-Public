from datetime import datetime, timedelta, timezone

import numpy as np
from fastapi.testclient import TestClient

from oceanlens import api
from oceanlens.fixture import OceanDataset, build_fixture
from oceanlens.hourly_forecast import build_hourly_forecast, forecast_summary, latest_past_origin
from oceanlens.models import OriginKind


def hourly_dataset() -> OceanDataset:
    hours = 150
    times = [datetime(2026, 1, 1, tzinfo=timezone.utc) + timedelta(hours=index) for index in range(hours)]
    latitudes = np.linspace(4, 9, 6, dtype=np.float32)
    longitudes = np.linspace(72, 77, 6, dtype=np.float32)
    time_grid = np.arange(hours, dtype=np.float32)[:, None, None]
    latitude_grid = latitudes[None, :, None]
    longitude_grid = longitudes[None, None, :]
    temperature = np.broadcast_to(25 + 0.01 * time_grid + 0.3 * np.sin(time_grid * np.pi / 12) + latitude_grid * 0.02 + longitude_grid * 0.01, (hours, 6, 6)).copy()
    salinity = np.broadcast_to(34 + 0.002 * time_grid + latitude_grid * 0.01 + longitude_grid * 0.01, (hours, 6, 6)).copy()
    eastward = np.broadcast_to(0.12 + 0.01 * np.sin(time_grid * np.pi / 12), (hours, 6, 6)).copy()
    northward = np.broadcast_to(0.05 + 0.01 * np.cos(time_grid * np.pi / 12), (hours, 6, 6)).copy()
    arrays = [temperature, salinity, eastward, northward]
    for values in arrays:
        values[:, 0, 0] = np.nan
    summary = build_fixture().summary.model_copy(update={"id": "hourly-test", "times": times, "checksum": "hourly-test-checksum"})
    return OceanDataset(summary, longitudes, latitudes, np.array([0.5], dtype=np.float32), times, *(values[:, None].astype(np.float32) for values in arrays), np.isfinite(temperature[0])[None], [])


def test_forecast_never_reads_outcomes_after_issue_time():
    source = hourly_dataset()
    origin_index = 125
    original = build_hourly_forecast(source, origin_index)
    altered_temperature = source.temperature.copy()
    altered_temperature[origin_index + 1:] += 15
    altered = OceanDataset(source.summary, source.longitudes, source.latitudes, source.depths_m, source.times, altered_temperature, source.salinity, source.eastward_velocity, source.northward_velocity, source.wet_mask, [])
    repeated = build_hourly_forecast(altered, origin_index)
    for lead in (0, 5, 11, 23):
        np.testing.assert_allclose(original.frames[lead][0], repeated.frames[lead][0], equal_nan=True)
    assert original.validation == repeated.validation
    assert all(source.times.index(datetime.fromisoformat(instant)) < origin_index for instant in forecast_summary(original, source)["validation_origins"])


def test_forecast_has_24_hours_and_explicit_skill():
    source = hourly_dataset()
    forecast = build_hourly_forecast(source, 125)
    summary = forecast_summary(forecast, source)
    assert len(summary["hourly"]) == 24
    assert summary["hourly"][0]["valid_time"] == source.times[126].isoformat()
    assert summary["hourly"][-1]["valid_time"] == source.times[149].isoformat()
    assert set(summary["validation"]["speed"]) == {1, 6, 12, 24}
    assert summary["validation"]["temperature"][24]["cells"] > 0
    assert np.isnan(forecast.frames[0][0][0, 0])


def test_latest_origin_refuses_future_and_insufficient_history():
    source = hourly_dataset()
    assert latest_past_origin(source, source.times[125] + timedelta(minutes=30)) == 125
    try:
        latest_past_origin(source, source.times[70])
    except ValueError as error:
        assert "110" in str(error)
    else:
        raise AssertionError("short training window was accepted")


def test_future_product_does_not_query_future_observations():
    source = hourly_dataset()
    now = datetime.now(timezone.utc)
    times = [now - timedelta(hours=1), now, now + timedelta(hours=1)]
    summary = source.summary.model_copy(update={"origin_kind": OriginKind.FORECAST, "times": times})
    forecast_source = OceanDataset(summary, source.longitudes, source.latitudes, source.depths_m, times, source.temperature[:3], source.salinity[:3], source.eastward_velocity[:3], source.northward_velocity[:3], source.wet_mask, [])
    assert api._observation_reference_time(forecast_source) == times[1]


def test_forecast_api_returns_source_labeled_field(monkeypatch):
    source = hourly_dataset()
    monkeypatch.setattr(api, "get_dataset", lambda dataset_id: source)
    api._hourly_forecast.cache_clear()
    client = TestClient(api.app)
    summary_response = client.get("/api/v1/forecast/next-day")
    assert summary_response.status_code == 200
    summary = summary_response.json()
    assert summary["source_checksum"] == source.summary.checksum
    field_response = client.get("/api/v1/forecast/next-day/field", params={"origin_index": summary["origin_index"], "lead_hours": 24, "variable": "temperature"})
    assert field_response.status_code == 200
    assert field_response.json()["origin_kind"] == "forecast"
    assert field_response.json()["shape"] == [1, 6, 6]
    assert client.get("/api/v1/forecast/next-day/field", params={"origin_index": 149, "lead_hours": 25}).status_code == 422
    api._hourly_forecast.cache_clear()
