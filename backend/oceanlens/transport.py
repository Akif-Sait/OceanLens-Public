from __future__ import annotations

import numpy as np

from .science import EARTH_RADIUS_M


def advance_freshwater(
    water_m3: np.ndarray,
    wet: np.ndarray,
    eastward_m_s: np.ndarray,
    northward_m_s: np.ndarray,
    cell_areas_m2: np.ndarray,
    mixing_depth_m: np.ndarray,
    latitude_step_degrees: float,
    longitude_step_degrees: float,
    latitudes_degrees: np.ndarray,
    diffusivity_m2_s: float,
    seconds: float,
) -> tuple[np.ndarray, float]:
    """Transport a river-water tracer with wet-face finite-volume fluxes."""
    water = np.where(wet, water_m3, 0.0).astype(np.float64, copy=True)
    eastward = np.where(np.isfinite(eastward_m_s), eastward_m_s, 0.0)
    northward = np.where(np.isfinite(northward_m_s), northward_m_s, 0.0)
    longitude_width = EARTH_RADIUS_M * np.cos(np.deg2rad(latitudes_degrees))[:, None] * np.deg2rad(longitude_step_degrees)
    latitude_height = EARTH_RADIUS_M * np.deg2rad(latitude_step_degrees)
    capacity = cell_areas_m2 * mixing_depth_m
    face_east = wet[:, :-1] & wet[:, 1:]
    face_north = wet[:-1, :] & wet[1:, :]
    east_velocity = (eastward[:, :-1] + eastward[:, 1:]) * 0.5
    north_velocity = (northward[:-1, :] + northward[1:, :]) * 0.5
    east_depth = np.minimum(mixing_depth_m[:, :-1], mixing_depth_m[:, 1:])
    north_depth = np.minimum(mixing_depth_m[:-1, :], mixing_depth_m[1:, :])
    min_width = float(np.min(longitude_width))
    max_rate = float(np.max(np.abs(east_velocity))) / min_width + float(np.max(np.abs(north_velocity))) / latitude_height
    max_rate += 2 * diffusivity_m2_s * (min_width**-2 + latitude_height**-2)
    steps = max(1, int(np.ceil(seconds * max_rate / 0.4)))
    step_seconds = seconds / steps
    exited = 0.0

    for _ in range(steps):
        concentration = np.divide(water, capacity, out=np.zeros_like(water), where=capacity > 0)
        east_face_area = latitude_height * east_depth
        north_face_area = longitude_width[:-1] * north_depth
        east_flux = step_seconds * east_face_area * (
            np.maximum(east_velocity, 0) * concentration[:, :-1]
            + np.minimum(east_velocity, 0) * concentration[:, 1:]
            + diffusivity_m2_s * (concentration[:, :-1] - concentration[:, 1:]) / longitude_width
        )
        north_flux = step_seconds * north_face_area * (
            np.maximum(north_velocity, 0) * concentration[:-1, :]
            + np.minimum(north_velocity, 0) * concentration[1:, :]
            + diffusivity_m2_s * (concentration[:-1, :] - concentration[1:, :]) / latitude_height
        )
        east_flux = np.where(face_east, east_flux, 0.0)
        north_flux = np.where(face_north, north_flux, 0.0)
        change = np.zeros_like(water)
        change[:, :-1] -= east_flux
        change[:, 1:] += east_flux
        change[:-1, :] -= north_flux
        change[1:, :] += north_flux
        water += change

        edge_east = np.maximum(eastward[:, -1], 0) * step_seconds / longitude_width[:, 0] * water[:, -1]
        edge_west = np.maximum(-eastward[:, 0], 0) * step_seconds / longitude_width[:, 0] * water[:, 0]
        edge_north = np.maximum(northward[-1], 0) * step_seconds / latitude_height * water[-1]
        edge_south = np.maximum(-northward[0], 0) * step_seconds / latitude_height * water[0]
        np.minimum(edge_east, water[:, -1], out=edge_east)
        np.minimum(edge_west, water[:, 0], out=edge_west)
        np.minimum(edge_north, water[-1], out=edge_north)
        np.minimum(edge_south, water[0], out=edge_south)
        water[:, -1] -= edge_east
        water[:, 0] -= edge_west
        water[-1] -= edge_north
        water[0] -= edge_south
        exited += float(edge_east.sum() + edge_west.sum() + edge_north.sum() + edge_south.sum())
        water = np.maximum(water, 0.0)

    return water, exited


def advance_freshwater_column(
    water_m3: np.ndarray,
    wet: np.ndarray,
    eastward_m_s: np.ndarray,
    northward_m_s: np.ndarray,
    cell_areas_m2: np.ndarray,
    layer_thickness_m: np.ndarray,
    depth_centres_m: np.ndarray,
    latitude_step_degrees: float,
    longitude_step_degrees: float,
    latitudes_degrees: np.ndarray,
    horizontal_diffusivity_m2_s: float,
    vertical_diffusivity_m2_s: float,
    seconds: float,
) -> tuple[np.ndarray, float]:
    if water_m3.shape != wet.shape or water_m3.shape != layer_thickness_m.shape:
        raise ValueError("Column water, wet mask and thickness must share a grid")
    if water_m3.shape != eastward_m_s.shape or water_m3.shape != northward_m_s.shape:
        raise ValueError("Column currents must share the water grid")
    if water_m3.shape[0] != len(depth_centres_m) or np.any(np.diff(depth_centres_m) <= 0):
        raise ValueError("Column depth centres must increase downward")
    if vertical_diffusivity_m2_s < 0:
        raise ValueError("Vertical diffusivity cannot be negative")
    water = np.empty_like(water_m3, dtype=np.float64)
    exited = 0.0
    for depth_index in range(len(depth_centres_m)):
        water[depth_index], layer_exit = advance_freshwater(
            water_m3[depth_index], wet[depth_index], eastward_m_s[depth_index],
            northward_m_s[depth_index], cell_areas_m2, layer_thickness_m[depth_index],
            latitude_step_degrees, longitude_step_degrees, latitudes_degrees,
            horizontal_diffusivity_m2_s, seconds,
        )
        exited += layer_exit
    if vertical_diffusivity_m2_s == 0 or len(depth_centres_m) < 2:
        return water, exited

    capacities = cell_areas_m2[None, :, :] * layer_thickness_m
    interfaces = list(range(len(depth_centres_m) - 1))
    for sweep in (interfaces, interfaces[::-1]):
        for depth_index in sweep:
            upper_capacity = capacities[depth_index]
            lower_capacity = capacities[depth_index + 1]
            shared = wet[depth_index] & wet[depth_index + 1] & (upper_capacity > 0) & (lower_capacity > 0)
            reciprocal_capacity = np.divide(1, upper_capacity, out=np.zeros_like(upper_capacity), where=shared)
            reciprocal_capacity += np.divide(1, lower_capacity, out=np.zeros_like(lower_capacity), where=shared)
            conductance = vertical_diffusivity_m2_s * cell_areas_m2 * seconds / (2 * (depth_centres_m[depth_index + 1] - depth_centres_m[depth_index]))
            relaxation = -np.expm1(-conductance * reciprocal_capacity)
            upper_fraction = np.divide(water[depth_index], upper_capacity, out=np.zeros_like(upper_capacity), where=shared)
            lower_fraction = np.divide(water[depth_index + 1], lower_capacity, out=np.zeros_like(lower_capacity), where=shared)
            exchange = np.divide((upper_fraction - lower_fraction) * relaxation, reciprocal_capacity, out=np.zeros_like(upper_capacity), where=shared)
            water[depth_index] -= exchange
            water[depth_index + 1] += exchange
    return water, exited
