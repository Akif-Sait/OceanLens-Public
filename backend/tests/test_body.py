import math
from dataclasses import replace

import numpy as np
import pytest
from pydantic import ValidationError

from oceanlens.body import describe_body, terminal_velocity_m_s, terminal_velocity_many_m_s
from oceanlens.models import SimulationRequest
from oceanlens.simulation import _source_density_many, _velocity_at_depths_many, _velocity_at_depths_time_many, _velocity_many, run_simulation
from oceanlens.store import get_fixture


def test_sphere_units_and_mass():
    result = describe_body(100, 1_025, 1_025)
    assert result["volume_m3"] == pytest.approx(math.pi / 6)
    assert result["mass_kg"] == pytest.approx(1_025 * math.pi / 6)
    assert result["buoyancy"] == "neutral"
    assert result["fully_submerged_net_downward_force_n"] == 0
    assert result["affects_trajectory"] is False


def test_density_changes_buoyancy_not_transport_claim():
    assert describe_body(10, 500, 1_000)["equilibrium_submerged_volume_fraction"] == 0.5
    assert describe_body(10, 2_000, 1_000)["buoyancy"] == "sinking tendency"


def test_terminal_velocity_direction_and_cap():
    assert terminal_velocity_m_s(1, 1_030, 1_025) > 0
    assert terminal_velocity_m_s(1, 1_020, 1_025) < 0
    assert terminal_velocity_m_s(5_000, 25_000, 1_025, maximum_speed_m_s=0.2) == pytest.approx(0.2)


def test_batched_drag_matches_scalar_drag_across_buoyancy_signs():
    water_densities = np.array([1_020.0, 1_025.0, 1_030.0])
    batched = terminal_velocity_many_m_s(0.1, 1_025, water_densities)
    expected = [terminal_velocity_m_s(0.1, 1_025, density) for density in water_densities]
    assert batched == pytest.approx(expected)
    assert np.isnan(terminal_velocity_many_m_s(0.1, 1_025, np.array([np.nan]))[0])


def test_teos_density_responds_to_source_salinity_and_depth():
    dataset = get_fixture()
    latitudes = np.array([6.2, 6.2])
    longitudes = np.array([86.5, 86.5])
    depths = np.array([1.0, 250.0])
    base = _source_density_many(dataset, 0, 0, 0, depths, latitudes, longitudes)
    saltier = replace(dataset, salinity=dataset.salinity + 2)
    changed = _source_density_many(saltier, 0, 0, 0, depths, latitudes, longitudes)
    assert np.all(changed > base)
    assert base[1] > base[0]


def test_exact_surface_depth_does_not_require_an_unsupported_deeper_layer():
    dataset = get_fixture()
    eastward = dataset.eastward_velocity.copy()
    northward = dataset.northward_velocity.copy()
    temperature = dataset.temperature.copy()
    salinity = dataset.salinity.copy()
    eastward[:, 1] = np.nan
    northward[:, 1] = np.nan
    temperature[:, 1] = np.nan
    salinity[:, 1] = np.nan
    shallow = replace(
        dataset, eastward_velocity=eastward, northward_velocity=northward,
        temperature=temperature, salinity=salinity,
    )
    depths = np.array([float(dataset.depths_m[0])])
    latitudes = np.array([6.2])
    longitudes = np.array([86.5])
    east, north = _velocity_at_depths_many(shallow, 0, depths, latitudes, longitudes)
    density = _source_density_many(shallow, 0, 0, 0, depths, latitudes, longitudes)
    assert np.isfinite(east[0])
    assert np.isfinite(north[0])
    assert np.isfinite(density[0])
    result = run_simulation(shallow, SimulationRequest(
        release_latitude=6.2, release_longitude=86.5, depth_m=float(depths[0]),
        particle_count=8, displayed_particle_limit=8, release_radius_m=100,
        duration_seconds=600, integration_dt_seconds=60, checkpoint_interval_seconds=600,
        vertical_motion_enabled=True,
    ))
    assert result.counts["active"] == 8


def test_exact_source_time_does_not_require_an_unsupported_adjacent_frame():
    dataset = get_fixture()
    eastward = dataset.eastward_velocity.copy()
    northward = dataset.northward_velocity.copy()
    temperature = dataset.temperature.copy()
    salinity = dataset.salinity.copy()
    eastward[1] = np.nan
    northward[1] = np.nan
    temperature[1] = np.nan
    salinity[1] = np.nan
    gapped = replace(
        dataset, eastward_velocity=eastward, northward_velocity=northward,
        temperature=temperature, salinity=salinity,
    )
    depths = np.array([float(dataset.depths_m[0])])
    latitudes = np.array([6.2])
    longitudes = np.array([86.5])
    east, north = _velocity_at_depths_time_many(gapped, 0, 1, 0, depths, latitudes, longitudes)
    density = _source_density_many(gapped, 0, 1, 0, depths, latitudes, longitudes)
    assert np.isfinite(east[0])
    assert np.isfinite(north[0])
    assert np.isfinite(density[0])
    interior_east, interior_north = _velocity_at_depths_time_many(gapped, 0, 1, 0.5, depths, latitudes, longitudes)
    assert np.isnan(interior_east[0])
    assert np.isnan(interior_north[0])


def test_exact_deeper_level_does_not_require_a_missing_shallower_layer():
    dataset = get_fixture()
    eastward = dataset.eastward_velocity.copy()
    northward = dataset.northward_velocity.copy()
    eastward[:, 0] = np.nan
    northward[:, 0] = np.nan
    supported = replace(dataset, eastward_velocity=eastward, northward_velocity=northward)
    east, north = _velocity_many(supported, 0, (0, 1), 1, np.array([6.2]), np.array([86.5]))
    assert np.isfinite(east[0])
    assert np.isfinite(north[0])


def test_enabled_vertical_motion_changes_depth_and_depth_sampled_transport():
    request = SimulationRequest(
        release_latitude=8, release_longitude=76, release_time_index=0, depth_m=250,
        particle_count=8, displayed_particle_limit=8, release_radius_m=500,
        duration_seconds=3_600, integration_dt_seconds=300, checkpoint_interval_seconds=3_600,
        body_diameter_cm=0.1, body_density_kg_m3=1_030, water_density_kg_m3=1_025,
        vertical_motion_enabled=True,
    )
    result = run_simulation(get_fixture(), request)
    assert result.manifest["vertical_motion"]["enabled"] is True
    assert all(256 < trajectory.points[-1].depth_m < 258 for trajectory in result.trajectories)
    assert result.manifest["body_assessment"]["affects_trajectory"] is True


def test_source_density_changes_a_neutral_reference_body_trajectory():
    request = SimulationRequest(
        release_latitude=8, release_longitude=76, release_time_index=0, depth_m=250,
        particle_count=8, displayed_particle_limit=8, release_radius_m=500,
        duration_seconds=3_600, integration_dt_seconds=300, checkpoint_interval_seconds=3_600,
        body_diameter_cm=0.1, body_density_kg_m3=1_025, water_density_kg_m3=1_025,
        vertical_motion_enabled=True,
    )
    assumed = run_simulation(get_fixture(), request)
    sourced = run_simulation(get_fixture(), request.model_copy(update={"water_density_mode": "source"}))
    assert assumed.trajectories[0].points[-1].depth_m == pytest.approx(250)
    assert sourced.trajectories[0].points[-1].depth_m > 250.2
    assert sourced.manifest["vertical_motion"]["water_density_mode"] == "source"


def test_source_density_requires_scalar_support_at_release():
    dataset = get_fixture()
    temperature = dataset.temperature.copy()
    temperature[0, 0] = np.nan
    unsupported = replace(dataset, temperature=temperature)
    request = SimulationRequest(
        release_latitude=8, release_longitude=76, release_time_index=0, depth_m=1,
        particle_count=8, displayed_particle_limit=8, release_radius_m=500,
        duration_seconds=3_600, vertical_motion_enabled=True, water_density_mode="source",
    )
    with pytest.raises(ValueError, match="source density"):
        run_simulation(unsupported, request)


@pytest.mark.parametrize("properties", [{"body_diameter_cm": 0}, {"body_diameter_cm": 5001}, {"body_density_kg_m3": float("nan")}, {"water_density_kg_m3": 0}])
def test_invalid_properties_rejected(properties):
    with pytest.raises(ValidationError):
        SimulationRequest(**properties)
