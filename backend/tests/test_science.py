from dataclasses import replace
from datetime import timedelta

import numpy as np

from oceanlens.assimilation import ObservationRecord, build_observation_profiles, correct_scalar
from oceanlens.disaster import run_flood_plume_screening
from oceanlens.models import DisasterSimulationRequest, SimulationRequest
from oceanlens.science import EARTH_RADIUS_M, _bounds, compare_profile, sample_field
from oceanlens.simulation import _has_velocity_support, _resolve_release_point, _time_bracket, run_simulation
from oceanlens.store import get_fixture


def test_fixture_is_deterministic_and_masked() -> None:
    dataset = get_fixture()
    assert dataset.temperature.shape == (8, 24, 48, 64)
    assert np.isnan(dataset.temperature[:, ~dataset.wet_mask]).all()
    assert dataset.summary.origin_kind.value == "synthetic"
    assert dataset.summary.synthetic_warning


def test_nonuniform_depth_interpolation() -> None:
    dataset = get_fixture()
    value = sample_field(dataset.temperature, dataset, 3, 250, 6.2, 86.5)
    assert 5 < value < 30


def test_coordinate_bounds_accept_display_rounding_at_surface() -> None:
    lower, upper, weight = _bounds(np.array([0.494025, 266.0403]), 0.494)
    assert (lower, upper, weight) == (0, 1, 0.0)


def test_comparison_has_real_calculated_residuals() -> None:
    comparison = compare_profile(get_fixture(), "demo-argo-01")
    assert comparison.accepted_samples > 0
    assert comparison.temperature_residual.values != [0] * len(comparison.temperature_residual.values)


def test_simulation_accounting_and_repeatability() -> None:
    request = SimulationRequest(particle_count=24, duration_seconds=7200, integration_dt_seconds=600, checkpoint_interval_seconds=1800, displayed_particle_limit=12)
    first = run_simulation(get_fixture(), request)
    second = run_simulation(get_fixture(), request)
    assert sum(first.counts.values()) == first.total_particles
    assert first.trajectories[0].points == second.trajectories[0].points


def test_single_snapshot_simulation_is_explicitly_time_frozen() -> None:
    fixture = get_fixture()
    dataset = replace(
        fixture,
        times=fixture.times[:1],
        temperature=fixture.temperature[:1],
        salinity=fixture.salinity[:1],
        eastward_velocity=fixture.eastward_velocity[:1],
        northward_velocity=fixture.northward_velocity[:1],
    )
    request = SimulationRequest(
        release_radius_m=5_000,
        particle_count=12,
        duration_seconds=3_600,
        integration_dt_seconds=600,
        checkpoint_interval_seconds=1_800,
        displayed_particle_limit=12,
    )

    result = run_simulation(dataset, request)

    assert result.manifest["time_frozen_velocity"] is True
    assert result.manifest["release_radius_m"] == 5_000
    assert sum(result.counts.values()) == 12


def test_zero_velocity_keeps_particles_stationary() -> None:
    fixture = get_fixture()
    zero_eastward = np.zeros_like(fixture.eastward_velocity)
    zero_northward = np.zeros_like(fixture.northward_velocity)
    zero_eastward[:, ~fixture.wet_mask] = np.nan
    zero_northward[:, ~fixture.wet_mask] = np.nan
    dataset = replace(fixture, eastward_velocity=zero_eastward, northward_velocity=zero_northward)
    request = SimulationRequest(
        release_radius_m=100,
        particle_count=16,
        duration_seconds=7_200,
        integration_dt_seconds=600,
        checkpoint_interval_seconds=1_800,
        displayed_particle_limit=16,
    )

    result = run_simulation(dataset, request)

    assert result.counts == {"active": 16, "beached": 0, "exited": 0, "invalid": 0}
    for trajectory in result.trajectories:
        assert abs(trajectory.points[-1].latitude - trajectory.points[0].latitude) < 1e-12
        assert abs(trajectory.points[-1].longitude - trajectory.points[0].longitude) < 1e-12


def test_rounded_surface_depth_remains_supported_throughout_simulation() -> None:
    fixture = get_fixture()
    depth = np.array([0.49402499198913574], dtype=np.float32)
    dataset = replace(
        fixture,
        depths_m=depth,
        temperature=fixture.temperature[:, :1],
        salinity=fixture.salinity[:, :1],
        eastward_velocity=fixture.eastward_velocity[:, :1],
        northward_velocity=fixture.northward_velocity[:, :1],
        wet_mask=fixture.wet_mask[:1],
    )
    request = SimulationRequest(
        release_latitude=6, release_longitude=75, depth_m=0.494025,
        release_radius_m=100, particle_count=8, displayed_particle_limit=8,
        duration_seconds=3_600, integration_dt_seconds=900,
        checkpoint_interval_seconds=3_600, observation_corrected=False,
    )

    result = run_simulation(dataset, request)

    assert result.counts["invalid"] == 0
    assert result.manifest["resolved_depth_m"] == float(depth[0])
    assert all(point.depth_m == float(depth[0]) for trajectory in result.trajectories for point in trajectory.points)


def test_constant_eastward_velocity_matches_spherical_displacement() -> None:
    fixture = get_fixture()
    eastward_speed = 0.25
    eastward = np.full_like(fixture.eastward_velocity, eastward_speed)
    northward = np.zeros_like(fixture.northward_velocity)
    eastward[:, ~fixture.wet_mask] = np.nan
    northward[:, ~fixture.wet_mask] = np.nan
    dataset = replace(fixture, eastward_velocity=eastward, northward_velocity=northward)
    duration_seconds = 10_800
    request = SimulationRequest(
        release_radius_m=100,
        particle_count=16,
        duration_seconds=duration_seconds,
        integration_dt_seconds=900,
        checkpoint_interval_seconds=1_800,
        displayed_particle_limit=16,
    )

    result = run_simulation(dataset, request)

    assert result.counts == {"active": 16, "beached": 0, "exited": 0, "invalid": 0}
    for trajectory in result.trajectories:
        start = trajectory.points[0]
        end = trajectory.points[-1]
        expected_delta_longitude = np.rad2deg(
            eastward_speed * duration_seconds / (EARTH_RADIUS_M * np.cos(np.deg2rad(start.latitude)))
        )
        assert abs(end.latitude - start.latitude) < 1e-12
        assert abs((end.longitude - start.longitude) - expected_delta_longitude) < 1e-10


def test_global_periodic_grid_crosses_dateline_without_exiting() -> None:
    fixture = get_fixture()
    global_longitudes = np.linspace(-180.0, 180.0, len(fixture.longitudes), endpoint=False, dtype=np.float32)
    eastward = np.full_like(fixture.eastward_velocity, 2.0)
    northward = np.zeros_like(fixture.northward_velocity)
    dataset = replace(
        fixture,
        longitudes=global_longitudes,
        eastward_velocity=eastward,
        northward_velocity=northward,
        wet_mask=np.ones_like(fixture.wet_mask, dtype=bool),
    )
    request = SimulationRequest(
        release_latitude=0.0,
        release_longitude=179.8,
        release_radius_m=100,
        particle_count=8,
        duration_seconds=86_400,
        integration_dt_seconds=900,
        checkpoint_interval_seconds=3_600,
        displayed_particle_limit=8,
        observation_corrected=False,
    )

    result = run_simulation(dataset, request)

    assert result.manifest["global_longitude_wrap"] is True
    assert result.counts == {"active": 8, "beached": 0, "exited": 0, "invalid": 0}
    assert all(trajectory.points[-1].longitude < -178 for trajectory in result.trajectories)


def test_release_point_snaps_from_land_to_supported_water() -> None:
    dataset = get_fixture()
    depth_m = 250.0
    requested_latitude = 12.0
    requested_longitude = 76.0

    latitude, longitude, distance_km = _resolve_release_point(
        dataset, 0, depth_m, requested_latitude, requested_longitude, None
    )

    assert distance_km > 0
    assert distance_km <= 150
    assert _has_velocity_support(dataset, 0, depth_m, latitude, longitude)


def test_time_bracket_uses_actual_irregular_timestamps() -> None:
    fixture = get_fixture()
    times = [fixture.times[0], fixture.times[0] + timedelta(hours=6), fixture.times[0] + timedelta(hours=30)]
    dataset = replace(
        fixture,
        times=times,
        temperature=fixture.temperature[:3],
        salinity=fixture.salinity[:3],
        eastward_velocity=fixture.eastward_velocity[:3],
        northward_velocity=fixture.northward_velocity[:3],
    )

    lower, upper, weight = _time_bracket(dataset, 0, 3 * 3_600)

    assert (lower, upper) == (0, 1)
    assert weight == 0.5


def test_flood_plume_screening_conserves_volume_and_starts_without_freshwater() -> None:
    dataset = get_fixture()
    request = DisasterSimulationRequest(
        dataset_id=dataset.summary.id,
        release_latitude=6.2,
        release_longitude=86.5,
        discharge_m3_s=1_000,
        flood_duration_hours=6,
        scenario_duration_hours=12,
        particle_count=25,
        displayed_particle_limit=25,
        release_radius_m=1_000,
        horizontal_diffusivity_m2_s=20,
    )

    result = run_flood_plume_screening(dataset, request)
    checkpoints = result.manifest["plume_checkpoints"]

    assert result.run_id.startswith("flood-")
    assert result.manifest["flood_volume_m3"] == 21_600_000
    assert checkpoints[-1]["released_volume_m3"] == 21_600_000
    assert checkpoints[0]["salinity_anomaly_pss"] == 0
    assert checkpoints[0]["released_volume_m3"] == 0
    assert checkpoints[-1]["salinity_anomaly_pss"] < 0
    assert abs(checkpoints[-1]["balance_error_m3"]) < 1e-5


def test_disaster_request_supports_full_fourteen_day_source_window() -> None:
    request = DisasterSimulationRequest(scenario_duration_hours=336)
    solver_request = SimulationRequest(duration_seconds=int(request.scenario_duration_hours * 3_600))

    assert solver_request.duration_seconds == 1_209_600


def test_five_day_particle_run_uses_batched_solver_path() -> None:
    dataset = get_fixture()
    request = SimulationRequest(
        dataset_id=dataset.summary.id,
        release_latitude=6.2,
        release_longitude=86.5,
        release_radius_m=2_000,
        particle_count=300,
        duration_seconds=5 * 86_400,
        integration_dt_seconds=900,
        checkpoint_interval_seconds=3_600,
        displayed_particle_limit=300,
        diffusivity_m2_s=5,
    )

    result = run_simulation(dataset, request)

    assert result.status == "completed"
    assert len(result.trajectories[0].points) == 121
    assert sum(result.counts.values()) == 300
    assert result.runtime_ms < 5_000


def test_observation_correction_moves_supported_water_toward_measurement() -> None:
    dataset = get_fixture()
    time_index = 3
    depth_index = 0
    latitude_index, longitude_index = np.argwhere(dataset.wet_mask[depth_index])[0]
    base_value = float(dataset.temperature[time_index, depth_index, latitude_index, longitude_index])
    observation = ObservationRecord(
        platform_code="test-platform",
        platform_type="moored buoy",
        observed_at=dataset.times[time_index],
        latitude=float(dataset.latitudes[latitude_index]),
        longitude=float(dataset.longitudes[longitude_index]),
        depth_m=float(dataset.depths_m[depth_index]),
        temperature=base_value + 1.0,
    )

    result = correct_scalar(dataset, [observation], time_index, depth_index, "temperature")

    assert result.used_observations == 1
    assert result.rejected_observations == 0
    assert result.values[latitude_index, longitude_index] > base_value
    assert result.confidence[latitude_index, longitude_index] > 0
    assert np.isnan(result.values[~dataset.wet_mask[depth_index]]).all()


def test_observation_correction_does_not_call_depth_mismatch_rejected() -> None:
    dataset = get_fixture()
    observation = ObservationRecord(
        platform_code="deep-platform",
        platform_type="profiling float",
        observed_at=dataset.times[3],
        latitude=float(dataset.latitudes[len(dataset.latitudes) // 2]),
        longitude=float(dataset.longitudes[len(dataset.longitudes) // 2]),
        depth_m=900.0,
        temperature=5.0,
    )

    result = correct_scalar(dataset, [observation], 3, 0, "temperature")

    assert result.used_observations == 0
    assert result.rejected_observations == 0


def test_osmc_records_build_a_range_screened_profile() -> None:
    dataset = get_fixture()
    observed_at = dataset.times[3]
    records = [
        ObservationRecord("5900001", "PROFILING FLOATS AND GLIDERS", observed_at, 6.2, 86.5, depth, temperature=temperature, salinity=salinity)
        for depth, temperature, salinity in ((1, 28, 34.5), (10, 27, 34.6), (100, 20, 34.8), (300, 12, 35.0), (500, 50, 35.2))
    ]

    profiles = build_observation_profiles(dataset, records, observed_at)

    assert len(profiles) == 1
    assert profiles[0]["summary"].id.startswith("osmc-5900001-")
    assert profiles[0]["summary"].platform_type == "argo"
    assert profiles[0]["depth_m"].tolist() == [1, 10, 100, 300]
