from dataclasses import replace
import base64

import numpy as np
import pytest

from oceanlens.disaster import _hydrograph_particle_times, _released_volume, build_plume_fields, run_flood_plume_screening
from oceanlens.models import DisasterSimulationRequest, OriginKind
from oceanlens.store import get_fixture


@pytest.fixture(scope="module")
def experiment():
    source = get_fixture()
    temperature = np.full_like(source.temperature, 28.0)
    salinity = np.full_like(source.salinity, 35.0)
    eastward = np.zeros_like(source.eastward_velocity)
    northward = np.zeros_like(source.northward_velocity)
    for field in (temperature, salinity, eastward, northward):
        field[:, ~source.wet_mask] = np.nan
    dataset = replace(source, temperature=temperature, salinity=salinity, eastward_velocity=eastward, northward_velocity=northward)
    request = DisasterSimulationRequest(
        dataset_id=dataset.summary.id, release_latitude=6.2, release_longitude=86.5,
        discharge_m3_s=1_000, flood_duration_hours=2, scenario_duration_hours=4,
        particle_count=64, displayed_particle_limit=64, release_radius_m=2_000,
        horizontal_diffusivity_m2_s=1, mixing_depth_m=10, river_temperature_c=20, river_salinity_pss=0,
    )
    return dataset, request, run_flood_plume_screening(dataset, request)


def test_every_frame_balances_water_and_is_dry_before_release(experiment):
    _, request, result = experiment
    frames = result.manifest["plume_fields"]["frames"]
    assert frames[0]["budget"]["released_volume_m3"] == 0
    assert all(value in (None, 0) for value in frames[0]["freshwater_fraction"])
    for frame in frames:
        budget = frame["budget"]
        total = sum(budget[key] for key in ("water_in_grid_m3", "coast_retained_volume_m3", "exited_volume_m3", "unresolved_volume_m3"))
        assert total == pytest.approx(budget["released_volume_m3"], abs=1e-6)
        assert budget["released_volume_m3"] <= request.discharge_m3_s * request.flood_duration_hours * 3_600


def test_observed_hydrograph_integrates_partial_intervals_and_balances(experiment):
    dataset, request, _ = experiment
    scheduled = DisasterSimulationRequest(**{**request.model_dump(), "discharge_schedule": [
        {"elapsed_hours": 0, "discharge_m3_s": 100},
        {"elapsed_hours": 2, "discharge_m3_s": 300},
        {"elapsed_hours": 3, "discharge_m3_s": 0},
    ]})
    assert _released_volume(scheduled, 3_600) == pytest.approx(540_000)
    assert _released_volume(scheduled, 10_800) == pytest.approx(1_980_000)
    assert _released_volume(scheduled, 14_400) == pytest.approx(1_980_000)
    result = run_flood_plume_screening(dataset, scheduled)
    assert result.manifest["flood_volume_m3"] == pytest.approx(1_980_000)
    frames = result.manifest["plume_fields"]["frames"]
    assert [frame["budget"]["released_volume_m3"] for frame in frames] == pytest.approx([0, 540_000, 1_440_000, 1_980_000, 1_980_000])
    assert all(abs(frame["budget"]["balance_error_m3"]) < 1e-6 for frame in frames)


def test_display_parcels_follow_discharge_volume_not_uniform_time(experiment):
    dataset, request, _ = experiment
    scheduled = DisasterSimulationRequest(**{**request.model_dump(), "discharge_schedule": [
        {"elapsed_hours": 0, "discharge_m3_s": 0},
        {"elapsed_hours": 1, "discharge_m3_s": 1_000},
        {"elapsed_hours": 2, "discharge_m3_s": 0},
    ]})
    release_times = _hydrograph_particle_times(scheduled, 900)
    assert len(release_times) == scheduled.particle_count
    assert np.all(np.diff(release_times) >= 0)
    assert np.count_nonzero((release_times > 1_800) & (release_times <= 5_400)) > scheduled.particle_count / 2
    result = run_flood_plume_screening(dataset, scheduled)
    assert [trajectory.release_elapsed_seconds for trajectory in result.trajectories] == release_times.tolist()
    assert result.manifest["release_schedule"] == "supplied per-particle release times"
    assert result.manifest["plume_fields"]["frames"][-1]["budget"]["released_volume_m3"] == pytest.approx(3_600_000)


def test_withheld_validation_location_is_inside_analysis_grid(experiment):
    dataset, request, result = experiment
    fields = build_plume_fields(dataset, request, result, validation_points={"distant": (6.5, 87.5, 1.0)})
    bounds = fields["bounds"]
    assert bounds["south"] < 6.5 < bounds["north"]
    assert bounds["west"] < 87.5 < bounds["east"]
    assert "expanded to contain withheld validation locations" in fields["domain_method"]


def test_fixed_analysis_bounds_keep_paired_grid_identical(experiment):
    dataset, request, result = experiment
    bounds = {"south": 5.5, "north": 7.0, "west": 85.5, "east": 88.0}
    fields = build_plume_fields(dataset, request, result, analysis_bounds=bounds)
    assert fields["bounds"] == bounds
    assert fields["domain_method"] == "Fixed analysis rectangle supplied for paired scientific comparison"
    with pytest.raises(ValueError, match="bounds"):
        build_plume_fields(dataset, request, result, analysis_bounds={**bounds, "east": bounds["west"]})


def test_discharge_changes_scalar_field_for_the_same_transport(experiment):
    dataset, request, result = experiment
    increased = build_plume_fields(dataset, request.model_copy(update={"discharge_m3_s": 2_000}), result)
    base = result.manifest["plume_fields"]["frames"][-1]
    changed = increased["frames"][-1]
    affected = np.asarray([value is not None and value > 0.001 for value in base["freshwater_fraction"]])
    assert affected.any()
    base_salinity = np.asarray(base["salinity_pss"], dtype=float)
    changed_salinity = np.asarray(changed["salinity_pss"], dtype=float)
    assert np.all(changed_salinity[affected] < base_salinity[affected])
    assert changed["budget"]["released_volume_m3"] == 2 * base["budget"]["released_volume_m3"]


def test_mixing_depth_dilutes_but_does_not_remove_water(experiment):
    dataset, request, result = experiment
    deeper = build_plume_fields(dataset, request.model_copy(update={"mixing_depth_m": 20}), result)
    base = result.manifest["plume_fields"]["frames"][-1]
    changed = deeper["frames"][-1]
    affected = np.asarray([value is not None and value > 0.001 for value in base["freshwater_fraction"]])
    assert np.all(np.asarray(changed["salinity_pss"], dtype=float)[affected] > np.asarray(base["salinity_pss"], dtype=float)[affected])
    assert changed["budget"] == base["budget"]


def test_display_limit_does_not_change_the_physical_field(experiment):
    dataset, request, result = experiment
    fewer = run_flood_plume_screening(dataset, request.model_copy(update={"displayed_particle_limit": 25}))
    assert len(fewer.trajectories) == 25
    assert fewer.manifest["plume_fields"] == result.manifest["plume_fields"]


def test_visual_particle_seed_and_count_do_not_change_plume_water(experiment):
    dataset, request, result = experiment
    changed = run_flood_plume_screening(dataset, request.model_copy(update={"random_seed": 9, "particle_count": 96}))
    baseline_fields = result.manifest["plume_fields"]
    changed_fields = changed.manifest["plume_fields"]
    assert changed_fields["bounds"] == baseline_fields["bounds"]
    for baseline, alternate in zip(baseline_fields["frames"], changed_fields["frames"], strict=True):
        assert alternate["freshwater_fraction"] == baseline["freshwater_fraction"]
        assert alternate["temperature_anomaly_c"] == baseline["temperature_anomaly_c"]
        assert alternate["salinity_anomaly_pss"] == baseline["salinity_anomaly_pss"]


def test_scalar_mixture_remains_between_river_and_ambient(experiment):
    _, _, result = experiment
    for frame in result.manifest["plume_fields"]["frames"]:
        for temperature, salinity in zip(frame["temperature_c"], frame["salinity_pss"], strict=True):
            if salinity is not None:
                assert 0 <= salinity <= 35
                assert 20 <= temperature <= 28


def test_parcels_start_at_different_times_during_the_pulse(experiment):
    _, _, result = experiment
    release_times = {trajectory.release_elapsed_seconds for trajectory in result.trajectories}
    assert len(release_times) > 1
    assert min(release_times) > 0
    assert max(release_times) <= 7_200
    assert all(trajectory.points[0].elapsed_seconds == trajectory.release_elapsed_seconds for trajectory in result.trajectories)


def test_resolved_water_column_balances_volume_and_reaches_deeper_layers(experiment):
    source, request, _ = experiment
    dataset = replace(
        source,
        summary=source.summary.model_copy(update={"id": "shallow-analysis-test", "origin_kind": OriginKind.ANALYSIS}),
        depths_m=source.depths_m[:4],
        temperature=source.temperature[:, :4],
        salinity=source.salinity[:, :4],
        eastward_velocity=source.eastward_velocity[:, :4],
        northward_velocity=source.northward_velocity[:, :4],
        wet_mask=source.wet_mask[:4],
    )
    result = run_flood_plume_screening(
        dataset, request.model_copy(update={"dataset_id": dataset.summary.id, "mixing_depth_m": 1}),
        validation_points={"station": (6.2, 86.5, float(dataset.depths_m[1]))},
    )
    fields = result.manifest["plume_fields"]
    assert len(fields["water_column_depths_m"]) == 4
    assert result.manifest["disaster_model_version"] == "finite-volume-column-v5"
    samples = fields["validation_samples"]["station"]
    assert len(samples) == len(fields["frames"])
    assert samples[0]["salinity_pss"] == pytest.approx(35.0)
    assert any(sample["salinity_pss"] is not None and sample["salinity_pss"] < 35 for sample in samples[1:])
    final = fields["frames"][-1]
    assert final["depth_profile"][1]["freshwater_volume_m3"] > 0
    assert fields["depth_map_depths_m"]
    assert len(final["depth_maps"]) == len(fields["depth_map_depths_m"])
    for depth_map in final["depth_maps"]:
        for variable in ("temperature", "salinity"):
            encoded = depth_map[f"{variable}_anomaly_base64"]
            assert len(base64.b64decode(encoded)) == fields["width"] * fields["height"]
    assert sum(level["freshwater_volume_m3"] for level in final["depth_profile"]) == pytest.approx(final["budget"]["water_in_grid_m3"], abs=1e-6)
    assert final["budget"]["balance_error_m3"] == pytest.approx(0, abs=1e-5)
    unmixed = run_flood_plume_screening(dataset, request.model_copy(update={"dataset_id": dataset.summary.id, "mixing_depth_m": 1, "vertical_diffusivity_m2_s": 0}))
    assert all(level["freshwater_volume_m3"] == 0 for level in unmixed.manifest["plume_fields"]["frames"][-1]["depth_profile"][1:])


def test_short_run_only_represents_water_released_inside_the_horizon(experiment):
    dataset, request, _ = experiment
    shortened = run_flood_plume_screening(dataset, request.model_copy(update={"scenario_duration_hours": 1}))
    fields = shortened.manifest["plume_fields"]
    assert fields["represented_flood_volume_m3"] == request.discharge_m3_s * 3_600
    assert fields["frames"][-1]["budget"]["released_volume_m3"] == pytest.approx(request.discharge_m3_s * 3_600)


def test_identical_river_and_ocean_properties_produce_zero_anomaly(experiment):
    dataset, request, result = experiment
    neutral = build_plume_fields(dataset, request.model_copy(update={"river_temperature_c": 28, "river_salinity_pss": 35}), result)
    for frame in neutral["frames"]:
        assert all(value in (None, 0) for value in frame["temperature_anomaly_c"])
        assert all(value in (None, 0) for value in frame["salinity_anomaly_pss"])


def test_particle_beaching_does_not_remove_the_independent_water_tracer(experiment):
    dataset, request, result = experiment
    stopped = result.model_copy(deep=True)
    for trajectory in stopped.trajectories:
        trajectory.status = "beached"
        trajectory.terminal_elapsed_seconds = 10_800
    fields = build_plume_fields(dataset, request, stopped)
    before = fields["frames"][2]["budget"]
    after = fields["frames"][3]["budget"]
    assert before["coast_retained_volume_m3"] == 0
    assert before["water_in_grid_m3"] > 0
    assert after["water_in_grid_m3"] > 0
    assert after["coast_retained_volume_m3"] == 0
    assert fields["frames"][3]["counts"]["coast_retained"] == len(stopped.trajectories)
    assert fields["frames"][2]["counts"]["coast_retained"] == 0


def test_speed_is_vector_magnitude_and_flood_response_is_unavailable(experiment):
    dataset, request, result = experiment
    eastward = np.full_like(dataset.eastward_velocity, 0.3)
    northward = np.full_like(dataset.northward_velocity, 0.4)
    moving = replace(dataset, eastward_velocity=eastward, northward_velocity=northward)
    fields = build_plume_fields(moving, request, result)
    for frame in fields["frames"]:
        values = [value for value in frame["current_speed_m_s"] if value is not None]
        assert values and np.allclose(values, 0.5)
        assert frame["current_speed_change_m_s"] is None
        assert frame["current_vectors"]
        assert all(vector["speed"] == pytest.approx(0.5) for vector in frame["current_vectors"])


def test_gridded_freshwater_moves_with_source_current_not_display_particles(experiment):
    dataset, request, result = experiment
    eastward = np.full_like(dataset.eastward_velocity, 0.3)
    moving = replace(dataset, eastward_velocity=eastward)
    transported = build_plume_fields(moving, request, result)

    def longitude_centroid(frame):
        weights = np.asarray([value or 0 for value in frame["freshwater_fraction"]]).reshape(transported["height"], transported["width"])
        longitudes = np.linspace(transported["bounds"]["west"], transported["bounds"]["east"], transported["width"], endpoint=False)
        return float(np.average(longitudes, weights=weights.sum(axis=0)))

    baseline = longitude_centroid(result.manifest["plume_fields"]["frames"][-1])
    advected = longitude_centroid(transported["frames"][-1])
    assert advected > baseline + 0.005


def test_replay_currents_interpolate_the_source_time(experiment):
    dataset, request, result = experiment
    eastward = np.zeros_like(dataset.eastward_velocity)
    northward = np.zeros_like(dataset.northward_velocity)
    for index, instant in enumerate(dataset.times):
        hours = (instant - dataset.times[0]).total_seconds() / 3_600
        eastward[index] = hours * 0.1
    changing = replace(dataset, eastward_velocity=eastward, northward_velocity=northward)
    fields = build_plume_fields(changing, request, result)
    for frame in fields["frames"]:
        expected = frame["elapsed_seconds"] / 3_600 * 0.1
        values = [value for value in frame["current_speed_m_s"] if value is not None]
        assert np.allclose(values, expected, atol=1e-5)


def test_tracer_advects_with_midpoint_current_not_hour_end(experiment, monkeypatch):
    dataset, request, result = experiment
    eastward = np.zeros_like(dataset.eastward_velocity)
    for index, instant in enumerate(dataset.times):
        hours = (instant - dataset.times[0]).total_seconds() / 3_600
        eastward[index] = hours * 0.1
    changing = replace(dataset, eastward_velocity=eastward)
    from oceanlens import disaster

    original = disaster.advance_freshwater
    sampled_speeds = []

    def record_current(water, wet, eastward_current, northward_current, *args):
        sampled_speeds.append(float(np.nanmedian(eastward_current[wet])))
        return original(water, wet, eastward_current, northward_current, *args)

    monkeypatch.setattr(disaster, "advance_freshwater", record_current)
    disaster.build_plume_fields(changing, request, result)
    assert sampled_speeds == pytest.approx([0.05, 0.15, 0.25, 0.35], abs=1e-5)


def test_future_source_gap_is_an_impermeable_unmapped_cell(experiment):
    dataset, request, result = experiment
    salinity = dataset.salinity.copy()
    latitude_index = int(np.argmin(abs(dataset.latitudes - request.release_latitude)))
    longitude_index = int(np.argmin(abs(dataset.longitudes - request.release_longitude)))
    salinity[1, 0, latitude_index, longitude_index] = np.nan
    damaged = replace(dataset, salinity=salinity)
    fields = build_plume_fields(damaged, request, result)
    longitude = request.release_longitude
    latitude = request.release_latitude
    column = round((longitude - fields["bounds"]["west"]) / (fields["bounds"]["east"] - fields["bounds"]["west"]) * fields["width"] - 0.5)
    row = round((latitude - fields["bounds"]["south"]) / (fields["bounds"]["north"] - fields["bounds"]["south"]) * fields["height"] - 0.5)
    cell_index = row * fields["width"] + column
    assert fields["frames"][-1]["freshwater_fraction"][cell_index] is None
    assert fields["frames"][-1]["budget"]["balance_error_m3"] == pytest.approx(0, abs=1e-6)


def test_missing_future_source_fails_instead_of_returning_a_blank_plume(experiment):
    dataset, request, result = experiment
    salinity = dataset.salinity.copy()
    salinity[1, 0] = np.nan
    with pytest.raises(ValueError, match="No wet plume cells"):
        build_plume_fields(replace(dataset, salinity=salinity), request, result)
