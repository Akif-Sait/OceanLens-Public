from datetime import datetime, timezone
from types import SimpleNamespace

import numpy as np
import xarray as xr
from fastapi.testclient import TestClient

from oceanlens.api import _interpolate_time_field, _resolve_display_time, _supports_local_correction, app
from oceanlens.ingest import ImportValidationError, load_cf_regular_grid
from oceanlens.instruments import parse_ndbc_active, parse_ndbc_realtime, parse_oceanops_csv


def test_api_contract_and_volume_payload() -> None:
    client = TestClient(app)
    datasets = client.get("/api/v1/datasets")
    assert datasets.status_code == 200
    assert any(dataset["origin_kind"] == "synthetic" for dataset in datasets.json())
    field = client.get("/api/v1/datasets/fixture-indian-ocean-v1/field-json?variable=temperature&time_index=3")
    assert field.status_code == 200
    payload = field.json()
    assert payload["shape"] == [24, 48, 64]
    assert payload["invalid_value"] == 0
    assert payload["synthetic_warning"]


def test_release_support_reports_resolved_wet_point_without_running_particles() -> None:
    client = TestClient(app)
    supported = client.get("/api/v1/datasets/fixture-indian-ocean-v1/release-support", params={"latitude": 6.2, "longitude": 86.5, "time_index": 0})
    assert supported.status_code == 200
    assert supported.json()["supported"] is True
    assert supported.json()["snap_distance_km"] == 0
    assert supported.json()["source_checksum"]
    deep = client.get("/api/v1/datasets/fixture-indian-ocean-v1/release-support", params={"latitude": 6.2, "longitude": 86.5, "time_index": 0, "depth_m": 250})
    assert deep.status_code == 200
    assert deep.json()["source_depth_m"] == 250
    assert client.get("/api/v1/datasets/fixture-indian-ocean-v1/release-support", params={"latitude": 6.2, "longitude": 86.5, "depth_m": 10_000}).status_code == 422
    unsupported = client.get("/api/v1/datasets/fixture-indian-ocean-v1/release-support", params={"latitude": 35, "longitude": -75})
    assert unsupported.status_code == 200
    assert unsupported.json()["supported"] is False
    assert "reason" in unsupported.json()
    assert client.get("/api/v1/datasets/fixture-indian-ocean-v1/release-support", params={"latitude": 6.2, "longitude": 86.5, "time_index": 50}).status_code == 422


def test_validation_evidence_keeps_drifter_skill_separate_from_flood_accuracy() -> None:
    response = TestClient(app).get("/api/v1/validation-evidence")
    assert response.status_code == 200
    evidence = response.json()
    assert "drifters" in evidence
    assert "historical_cases" in evidence
    assert "satellite_salinity" in evidence
    assert "harvey_plume" in evidence
    assert "harvey_input_sensitivity" in evidence
    assert "harvey_river_inputs" in evidence
    assert "harvey_currents" in evidence
    assert "harvey_hycom" in evidence
    assert "harvey_current_swap" in evidence
    assert "harvey_source_salinity" in evidence
    assert "harvey_dynamic_ambient" in evidence
    assert "Disaster temperature/salinity footprint" in evidence["unvalidated"]
    if evidence["satellite_salinity"]:
        satellite = evidence["satellite_salinity"]
        assert satellite["pooled_offshore_at_least_50_km"]["cells"] > 0
        assert "not OceanLens flood-plume predictions" in satellite["limitations"][0]
    if evidence["harvey_plume"]:
        pilot = evidence["harvey_plume"]
        assert pilot["pooled"]["pixels"] > 0
        assert abs(pilot["pooled"]["mae_improvement_pss"]) < 0.01
        assert "not a forecast" in " ".join(pilot["limitations"])
    if evidence["harvey_input_sensitivity"]:
        stress = evidence["harvey_input_sensitivity"]
        assert set(stress["members"]) == {"half_upstream_excess", "double_upstream_excess", "mixing_5m", "mixing_20m", "outlet_ramp_12h", "outlet_ramp_24h"}
        assert "not a probability distribution" in stress["interpretation"]
    if evidence["harvey_river_inputs"]:
        river_inputs = evidence["harvey_river_inputs"]
        by_site = {gauge["site"]: gauge for gauge in river_inputs["gauges"]}
        assert by_site["08067000"]["daily_mean_count"] == 13
        assert by_site["08066500"]["daily_mean_count"] == 22
        assert not any(gauge["usable_as_complete_unrouted_mouth_hydrograph"] for gauge in river_inputs["gauges"])
    if evidence["harvey_hycom"]:
        source_comparison = evidence["harvey_hycom"]
        assert set(source_comparison["stations"]) == {"42043", "42050"}
        for station in source_comparison["stations"].values():
            assert len(station["hycom_daily_sources"]) == 11
            assert station["hycom_2m"]["pairs"] == station["copernicus_2m"]["pairs"]
    if evidence["harvey_current_swap"]:
        source_swap = evidence["harvey_current_swap"]
        assert source_swap["common_grid"]["depth_m"] == 2.0
        assert source_swap["results"]["copernicus_daily"]["plume_bounds"] == source_swap["results"]["hycom_hourly"]["plume_bounds"]
        for station in ("42043", "42050"):
            assert source_swap["results"]["copernicus_daily"]["buoys"][station]["paired_hours"] == source_swap["results"]["hycom_hourly"]["buoys"][station]["paired_hours"]
    if evidence["harvey_source_salinity"]:
        diagnostic = evidence["harvey_source_salinity"]
        assert set(diagnostic["stations"]) == {"42043", "42050"}
        for station in diagnostic["stations"].values():
            assert station["reanalysis"]["paired_hours"] == station["frozen_source"]["paired_hours"]
            assert set(station["time_centering_sensitivity"]) == {"-12", "0", "12"}
        assert "climatological runoff" in diagnostic["source_lineage"]["river_forcing"]
        assert "not an OceanLens prediction" in " ".join(diagnostic["limitations"])
    if evidence["harvey_dynamic_ambient"]:
        paired = evidence["harvey_dynamic_ambient"]
        assert set(paired["stations"]) == {"42043", "42050"}
        assert all(item["scores"]["paired_hours"] == 241 for item in paired["stations"].values())
        assert "not a forecast" in " ".join(paired["limitations"])
    if evidence["historical_cases"]:
        historical = evidence["historical_cases"]["surface"]
        assert historical["metrics_by_lead_hours"]["72"]["platforms"] > 0
        assert "not a forecast" in " ".join(historical["uncertainty_and_limits"])
    if "surface" in evidence["drifters"]:
        measured = evidence["drifters"]["surface"]
        assert measured["metrics_by_lead_hours"]["24"]["pairs"] > 0
        assert "no future target displacement" in measured["track_eligibility"]
        assert "prior_mobile_metrics_by_lead_hours" in measured
        assert "platform_bootstrap_95_ci_km" in measured["metrics_by_lead_hours"]["24"]
        assert measured["cross_fitted_error_radius"]["by_lead_hours"]["24"]["holdout_platforms"] >= 5
        assert "comparisons" not in measured


def test_display_range_is_stable_across_source_times() -> None:
    client = TestClient(app)
    response = client.get("/api/v1/datasets/fixture-indian-ocean-v1/display-range?variable=temperature&depth_index=0")
    assert response.status_code == 200
    payload = response.json()
    assert payload["minimum"] < payload["maximum"]
    assert payload["depth_m"] >= 0
    assert "source times" in payload["method"]
    assert client.get("/api/v1/datasets/fixture-indian-ocean-v1/display-range?depth_index=999").status_code == 422


def test_native_global_grid_skips_unbounded_local_correction() -> None:
    regional = SimpleNamespace(longitudes=np.empty(241), latitudes=np.empty(241), summary=SimpleNamespace(id="fixture-indian-ocean-v1"))
    global_grid = SimpleNamespace(longitudes=np.empty(4320), latitudes=np.empty(2041), summary=SimpleNamespace(id="copernicus-glo12-global-surface"))
    hourly = SimpleNamespace(longitudes=np.empty(241), latitudes=np.empty(241), summary=SimpleNamespace(id="copernicus-glo12-indian-hourly-surface"))
    water_column = SimpleNamespace(longitudes=np.empty(73), latitudes=np.empty(73), summary=SimpleNamespace(id="copernicus-glo12-godavari-water-column-6h"))
    global_hourly = SimpleNamespace(longitudes=np.empty(360), latitudes=np.empty(171), summary=SimpleNamespace(id="copernicus-glo12-global-hourly-overview"))
    assert _supports_local_correction(regional)
    assert not _supports_local_correction(global_grid)
    assert not _supports_local_correction(hourly)
    assert not _supports_local_correction(water_column)
    assert not _supports_local_correction(global_hourly)


def test_global_hourly_overview_is_a_distinct_source(tmp_path, monkeypatch) -> None:
    import oceanlens.store as store

    path = tmp_path / "global-hourly.nc"
    coordinates = {
        "time": np.array(["2026-09-21T00:00", "2026-09-21T01:00"], dtype="datetime64[ns]"),
        "depth": np.array([0.5], dtype=np.float32),
        "latitude": np.array([-1, 0], dtype=np.float32),
        "longitude": np.array([75, 76], dtype=np.float32),
    }
    variables = {name: xr.DataArray(np.full((2, 1, 2, 2), value, dtype=np.float32), dims=tuple(coordinates), coords=coordinates) for name, value in (("thetao", 29), ("so", 35), ("uo", 0.2), ("vo", 0.1))}
    xr.Dataset(variables, attrs={"title": "Sampled Copernicus global overview"}).to_netcdf(path)
    monkeypatch.setattr(store, "DEFAULT_GLOBAL_HOURLY_PATH", path)
    store._load_global_hourly_dataset.cache_clear()
    try:
        imported = store.get_dataset("copernicus-glo12-global-hourly-overview")
        assert imported.temperature.shape == (2, 1, 2, 2)
        assert imported.summary.origin_kind.value == "forecast"
        assert imported.summary.title.startswith("Global hourly")
        assert imported.times[1] > imported.times[0]
    finally:
        store._load_global_hourly_dataset.cache_clear()


def test_current_vector_density_is_user_controllable() -> None:
    client = TestClient(app)
    sparse = client.get("/api/v1/datasets/fixture-indian-ocean-v1/vectors?time_index=3&depth_m=1&density=24")
    dense = client.get("/api/v1/datasets/fixture-indian-ocean-v1/vectors?time_index=3&depth_m=1&density=84")
    assert sparse.status_code == 200
    assert dense.status_code == 200
    assert len(dense.json()) > len(sparse.json())
    assert all("observation_confidence" in vector for vector in dense.json())


def test_hourly_display_time_interpolates_between_source_analyses() -> None:
    from oceanlens.store import get_fixture

    dataset = get_fixture()
    lower, upper, weight, target = _resolve_display_time(dataset, 0, 12)
    assert (lower, upper, weight) == (0, 1, 0.5)
    assert target.isoformat() == "2024-06-01T12:00:00+00:00"
    interpolated = _interpolate_time_field(dataset.temperature, lower, upper, weight)
    expected = (dataset.temperature[0] + dataset.temperature[1]) / 2
    np.testing.assert_allclose(interpolated, expected, equal_nan=True)
    response = TestClient(app).get("/api/v1/datasets/fixture-indian-ocean-v1/flow-grid?time_offset_hours=12")
    assert response.status_code == 200
    assert response.json()["time_interpolation"] == {"lower_index": 0, "upper_index": 1, "weight": 0.5}


def test_simulation_api_rejects_invalid_cadence() -> None:
    response = TestClient(app).post("/api/v1/simulations", json={"checkpoint_interval_seconds": 60, "integration_dt_seconds": 900})
    assert response.status_code == 422


def test_cf_adapter_discovers_standard_names(tmp_path) -> None:
    source = tmp_path / "regular.nc"
    times = np.array(["2024-06-01", "2024-06-02"], dtype="datetime64[ns]")
    depth = np.array([1, 100], dtype=np.float32)
    latitude = np.array([5, 6], dtype=np.float32)
    longitude = np.array([75, 76], dtype=np.float32)
    shape = (2, 2, 2, 2)
    coordinates = {"time": times, "depth": depth, "latitude": latitude, "longitude": longitude}
    dataset = xr.Dataset({
        "temp_custom": xr.DataArray(np.full(shape, 20, dtype=np.float32), dims=coordinates, coords=coordinates, attrs={"standard_name": "sea_water_potential_temperature", "units": "degree_Celsius"}),
        "salt_custom": xr.DataArray(np.full(shape, 35, dtype=np.float32), dims=coordinates, coords=coordinates, attrs={"standard_name": "sea_water_practical_salinity", "units": "1"}),
        "east_custom": xr.DataArray(np.full(shape, .2, dtype=np.float32), dims=coordinates, coords=coordinates, attrs={"standard_name": "eastward_sea_water_velocity", "units": "m s-1"}),
        "north_custom": xr.DataArray(np.full(shape, .1, dtype=np.float32), dims=coordinates, coords=coordinates, attrs={"standard_name": "northward_sea_water_velocity", "units": "m s-1"}),
    })
    dataset.to_netcdf(source)
    imported = load_cf_regular_grid(source)
    assert imported.temperature.shape == shape
    assert imported.summary.origin_kind.value == "reanalysis"


def test_cf_adapter_rejects_descending_coordinates(tmp_path) -> None:
    source = tmp_path / "bad.nc"
    coordinates = {"time": np.array(["2024-06-01"], dtype="datetime64[ns]"), "depth": [1], "latitude": [6, 5], "longitude": [75, 76]}
    shape = (1, 1, 2, 2)
    variables = {}
    standards = {"thetao": "sea_water_potential_temperature", "so": "sea_water_practical_salinity", "uo": "eastward_sea_water_velocity", "vo": "northward_sea_water_velocity"}
    for name, standard_name in standards.items():
        variables[name] = xr.DataArray(np.ones(shape, dtype=np.float32), dims=coordinates, coords=coordinates, attrs={"standard_name": standard_name, "units": "1"})
    xr.Dataset(variables).to_netcdf(source)
    try:
        load_cf_regular_grid(source)
    except ImportValidationError as error:
        assert "strictly increasing" in str(error)
    else:
        raise AssertionError("descending latitude should be rejected")


def test_ndbc_active_station_parser_keeps_source_capabilities() -> None:
    xml = '''<?xml version="1.0"?><stations created="2026-09-08T05:35:08UTC" count="1">
      <station id="21413" lat="30.487" lon="152.124" elev="0" name="Tsunami station" owner="NDBC" pgm="Tsunami" type="dart" met="n" currents="n" waterquality="n" dart="y"/>
    </stations>'''
    stations, updated_at = parse_ndbc_active(xml)
    assert updated_at == datetime(2026, 9, 8, 5, 35, 8, tzinfo=timezone.utc)
    assert stations[0].id == "ndbc:21413"
    assert stations[0].platform_type == "tsunami_buoy"
    assert stations[0].measurements == ["water_level"]
    assert not stations[0].history_available


def test_oceanops_parser_maps_operational_network_types() -> None:
    source = """PTF_ID,REF,WMO,STATUS,PTF_MODEL,PTF_TYPE,PTF_FAMILY,PROGRAM,COUNTRY,LAST_LOC_LAT,LAST_LOC_LON,LAST_LOC_DATE,LAST_OBS_DATE,DEPL_LAT,DEPL_LON
,,,,,,,,,,,,,,
100,6900001,6900001,OPERATIONAL,APEX,FLOAT,PF,Argo,IN,8.5,76.4,2026-09-08T00:00:00Z,2026-09-08T01:00:00Z,8.0,76.0
101,HF001,,OPERATIONAL,,HF_RADAR,RF,IOOS,US,,,,,35.0,-75.0
"""
    stations, updated_at = parse_oceanops_csv(source)
    assert [station.platform_type for station in stations] == ["argo_float", "hf_radar"]
    assert stations[0].measurements == ["temperature", "salinity", "pressure"]
    assert stations[1].longitude == -75
    assert updated_at == datetime(2026, 9, 8, 1, tzinfo=timezone.utc)


def test_ndbc_history_parser_filters_to_requested_window() -> None:
    text = """#YY MM DD hh mm WDIR WSPD WTMP
#yr mo dy hr mn degT m/s degC
2026 09 08 05 00 120 4.2 27.1
2026 09 07 01 00 130 MM 26.8
"""
    units, points = parse_ndbc_realtime(text, datetime(2026, 9, 8, tzinfo=timezone.utc))
    assert units["WSPD"] == "m/s"
    assert len(points) == 1
    assert points[0].measurements["WTMP"] == 27.1
