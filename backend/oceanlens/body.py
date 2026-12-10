from __future__ import annotations

from math import pi

import numpy as np


def terminal_velocity_m_s(diameter_cm: float, density_kg_m3: float, water_density_kg_m3: float, kinematic_viscosity_m2_s: float = 1.05e-6, maximum_speed_m_s: float = 0.5) -> float:
    """Equivalent-sphere terminal speed; positive is downward.

    Uses a Schiller-Naumann drag iteration and caps the result because shape,
    orientation and high-Re drag are not represented by the UI inputs.
    """
    diameter_m = diameter_cm / 100
    relative_density = abs(density_kg_m3 - water_density_kg_m3) / water_density_kg_m3
    if diameter_m <= 0 or relative_density < 1e-12:
        return 0.0
    speed = min(maximum_speed_m_s, (relative_density * 9.80665 * diameter_m**2 / (18 * kinematic_viscosity_m2_s)))
    for _ in range(12):
        reynolds = max(1e-12, speed * diameter_m / kinematic_viscosity_m2_s)
        drag = 24 / reynolds * (1 + 0.15 * reynolds**0.687) if reynolds < 1_000 else 0.44
        speed = min(maximum_speed_m_s, (4 * relative_density * 9.80665 * diameter_m / (3 * drag)) ** 0.5)
    return speed if density_kg_m3 > water_density_kg_m3 else -speed


def terminal_velocity_many_m_s(diameter_cm: float, density_kg_m3: float, water_density_kg_m3: np.ndarray, maximum_speed_m_s: float = 0.5) -> np.ndarray:
    water_density = np.asarray(water_density_kg_m3, dtype=np.float64)
    relative_density = np.abs(density_kg_m3 - water_density) / water_density
    diameter_m = diameter_cm / 100
    speed = np.minimum(maximum_speed_m_s, relative_density * 9.80665 * diameter_m**2 / (18 * 1.05e-6))
    for _ in range(12):
        reynolds = np.maximum(1e-12, speed * diameter_m / 1.05e-6)
        drag = np.where(reynolds < 1_000, 24 / reynolds * (1 + 0.15 * reynolds**0.687), 0.44)
        speed = np.minimum(maximum_speed_m_s, np.sqrt(4 * relative_density * 9.80665 * diameter_m / (3 * drag)))
    signed_speed = np.where(density_kg_m3 > water_density, speed, np.where(density_kg_m3 < water_density, -speed, 0.0))
    return np.where(np.isfinite(water_density) & (water_density > 0), signed_speed, np.nan)


def describe_body(diameter_cm: float, density_kg_m3: float, water_density_kg_m3: float, vertical_motion_enabled: bool = False, maximum_vertical_speed_m_s: float = 0.5) -> dict[str, object]:
    diameter_m = diameter_cm / 100
    volume_m3 = pi * diameter_m**3 / 6
    difference = density_kg_m3 - water_density_kg_m3
    return {
        "shape_assumption": "homogeneous equivalent sphere",
        "diameter_cm": diameter_cm,
        "density_kg_m3": density_kg_m3,
        "assumed_water_density_kg_m3": water_density_kg_m3,
        "volume_m3": volume_m3,
        "mass_kg": volume_m3 * density_kg_m3,
        "fully_submerged_net_downward_force_n": difference * volume_m3 * 9.80665,
        "buoyancy": "neutral" if abs(difference) < 1e-6 else "sinking tendency" if difference > 0 else "floating tendency",
        "equilibrium_submerged_volume_fraction": min(1.0, density_kg_m3 / water_density_kg_m3),
        "terminal_vertical_velocity_m_s": terminal_velocity_m_s(diameter_cm, density_kg_m3, water_density_kg_m3, maximum_speed_m_s=maximum_vertical_speed_m_s),
        "affects_trajectory": vertical_motion_enabled,
        "limitations": "When enabled, vertical motion uses an equivalent-sphere terminal-speed approximation plus optional vertical diffusion. No vertical ocean velocity, waves, windage, shape/orientation, biofouling or oil weathering. Not a vessel or rescue forecast.",
    }
