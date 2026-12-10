from __future__ import annotations

from datetime import datetime, timezone
from enum import StrEnum
from typing import Literal

from pydantic import BaseModel, Field, model_validator


class OriginKind(StrEnum):
    SYNTHETIC = "synthetic"
    REANALYSIS = "reanalysis"
    ANALYSIS = "analysis"
    FORECAST = "forecast"
    UPLOAD = "upload"


class VariableMetadata(BaseModel):
    id: str
    label: str
    quantity: str
    units: str
    valid_min: float
    valid_max: float
    palette: str


class DatasetSummary(BaseModel):
    id: str
    title: str
    origin_kind: OriginKind
    source_name: str
    source_url: str | None = None
    license: str
    checksum: str
    retrieved_at: datetime
    longitude_range: tuple[float, float]
    latitude_range: tuple[float, float]
    depth_range_m: tuple[float, float]
    times: list[datetime]
    variables: list[VariableMetadata]
    synthetic_warning: str | None = None


class ObservationSummary(BaseModel):
    id: str
    platform_type: Literal["argo", "glider", "ctd", "bgc"]
    latitude: float
    longitude: float
    observed_at: datetime
    max_depth_m: float
    data_mode: str
    qc_status: str
    source_name: str
    source_url: str | None = None


class InstrumentSummary(BaseModel):
    id: str
    network_id: str
    name: str
    platform_type: str
    latitude: float = Field(ge=-90, le=90)
    longitude: float = Field(ge=-180, le=180)
    status: str
    latest_observation_at: datetime | None = None
    metadata_updated_at: datetime | None = None
    elevation_m: float | None = None
    water_depth_m: float | None = None
    measurements: list[str] = Field(default_factory=list)
    owner: str | None = None
    program: str | None = None
    country: str | None = None
    model: str | None = None
    source_name: str
    source_url: str
    history_available: bool = False


class InstrumentSourceSummary(BaseModel):
    id: str
    label: str
    source_url: str
    status: Literal["live", "cached", "unavailable"]
    count: int
    updated_at: datetime | None = None
    note: str


class InstrumentCatalog(BaseModel):
    generated_at: datetime
    total: int
    by_type: dict[str, int]
    sources: list[InstrumentSourceSummary]
    instruments: list[InstrumentSummary]


class InstrumentHistoryPoint(BaseModel):
    observed_at: datetime
    measurements: dict[str, float | None]


class InstrumentHistory(BaseModel):
    instrument_id: str
    source_name: str
    units: dict[str, str]
    points: list[InstrumentHistoryPoint]
    source_urls: list[str]
    source_errors: dict[str, str] = Field(default_factory=dict)


class ProfileSeries(BaseModel):
    depth_m: list[float]
    values: list[float | None]
    units: str
    quantity: str


class ProfileComparison(BaseModel):
    observation: ObservationSummary
    model_time: datetime
    distance_km: float
    time_offset_hours: float
    accepted_samples: int
    rejected_samples: int
    independence_status: str
    observed_temperature: ProfileSeries
    model_temperature: ProfileSeries
    temperature_residual: ProfileSeries
    observed_salinity: ProfileSeries
    model_salinity: ProfileSeries
    salinity_residual: ProfileSeries


class SimulationRequest(BaseModel):
    dataset_id: str = "fixture-indian-ocean-v1"
    release_latitude: float = Field(8.0, ge=-90, le=90)
    release_longitude: float = Field(76.0, ge=-180, le=180)
    release_time_index: int = Field(0, ge=0)
    depth_m: float = Field(250, ge=0)
    release_radius_m: float = Field(2_000, ge=100, le=100_000)
    particle_count: int = Field(1000, ge=1, le=100_000)
    duration_seconds: int = Field(86_400, ge=60, le=1_209_600)
    integration_dt_seconds: int = Field(900, ge=10, le=21_600)
    checkpoint_interval_seconds: int = Field(3_600, ge=60, le=86_400)
    diffusivity_m2_s: float = Field(0, ge=0, le=10_000)
    random_seed: int = 42
    device_request: Literal["auto", "cpu", "cuda"] = "auto"
    observation_corrected: bool = True
    displayed_particle_limit: int = Field(500, ge=1, le=5_000)
    current_preview_density: int = Field(36, ge=12, le=72)
    body_diameter_cm: float = Field(1, gt=0, le=5_000, allow_inf_nan=False)
    body_density_kg_m3: float = Field(1_025, gt=0, le=25_000, allow_inf_nan=False)
    water_density_kg_m3: float = Field(1_025, ge=950, le=1_100, allow_inf_nan=False)
    water_density_mode: Literal["assumed", "source"] = "assumed"
    vertical_motion_enabled: bool = False
    vertical_diffusivity_m2_s: float = Field(0, ge=0, le=1, allow_inf_nan=False)
    maximum_vertical_speed_m_s: float = Field(0.5, gt=0, le=2, allow_inf_nan=False)

    @model_validator(mode="after")
    def validate_cadence(self) -> "SimulationRequest":
        if self.checkpoint_interval_seconds < self.integration_dt_seconds:
            raise ValueError("checkpoint interval must be at least one integration step")
        return self


class DischargeKnot(BaseModel):
    elapsed_hours: float = Field(ge=0, le=336, allow_inf_nan=False)
    discharge_m3_s: float = Field(ge=0, le=250_000, allow_inf_nan=False)


class DisasterSimulationRequest(BaseModel):
    dataset_id: str = "copernicus-glo12-indian-operational"
    release_latitude: float = Field(16.75, ge=-90, le=90)
    release_longitude: float = Field(82.35, ge=-180, le=180)
    release_time_index: int = Field(0, ge=0)
    discharge_m3_s: float = Field(8_000, ge=1, le=250_000)
    discharge_schedule: list[DischargeKnot] | None = Field(default=None, min_length=2, max_length=40)
    flood_duration_hours: float = Field(24, ge=1, le=240)
    scenario_duration_hours: float = Field(72, ge=1, le=336)
    river_temperature_c: float = Field(24, ge=-2, le=45)
    river_salinity_pss: float = Field(0.2, ge=0, le=45)
    release_radius_m: float = Field(8_000, ge=500, le=100_000)
    horizontal_diffusivity_m2_s: float = Field(25, ge=0.1, le=10_000)
    vertical_diffusivity_m2_s: float = Field(0.001, ge=0, le=0.1)
    mixing_depth_m: float = Field(10, ge=0.5, le=200)
    particle_count: int = Field(300, ge=25, le=5_000)
    random_seed: int = 42
    displayed_particle_limit: int = Field(300, ge=25, le=2_000)

    @model_validator(mode="after")
    def validate_discharge_schedule(self) -> "DisasterSimulationRequest":
        if self.discharge_schedule is not None:
            hours = [knot.elapsed_hours for knot in self.discharge_schedule]
            if hours[0] != 0 or hours[-1] > self.scenario_duration_hours or any(next_hour <= hour for hour, next_hour in zip(hours, hours[1:])):
                raise ValueError("discharge schedule must start at zero, rise strictly in time, and end within the scenario")
        return self


class TrajectoryPoint(BaseModel):
    elapsed_seconds: int
    latitude: float
    longitude: float
    depth_m: float | None = None


class ParticleTrajectory(BaseModel):
    particle_id: int
    status: Literal["active", "beached", "exited", "invalid"]
    points: list[TrajectoryPoint]
    release_elapsed_seconds: int = 0
    terminal_elapsed_seconds: int | None = None


class SimulationResult(BaseModel):
    run_id: str
    status: Literal["completed", "cancelled", "failed"]
    dataset_id: str
    solver: str = "RK2 midpoint"
    resolved_device: str = "cpu"
    created_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))
    runtime_ms: float
    total_particles: int
    displayed_particles: int
    counts: dict[str, int]
    trajectories: list[ParticleTrajectory]
    manifest: dict[str, object]
