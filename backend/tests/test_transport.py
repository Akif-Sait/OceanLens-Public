import numpy as np
import pytest

from oceanlens.science import EARTH_RADIUS_M
from oceanlens.transport import advance_freshwater, advance_freshwater_column


def _grid():
    latitudes = np.linspace(-0.02, 0.02, 5)
    areas = (EARTH_RADIUS_M * np.deg2rad(0.01)) ** 2 * np.cos(np.deg2rad(latitudes))[:, None]
    wet = np.ones((5, 5), dtype=bool)
    depth = np.full((5, 5), 10.0)
    water = np.zeros((5, 5))
    water[2, 2] = 1_000_000
    return latitudes, areas, wet, depth, water


def test_tracer_advects_east_and_preserves_water():
    latitudes, areas, wet, depth, water = _grid()
    east = np.full_like(water, 0.2)
    north = np.zeros_like(water)
    transported, exited = advance_freshwater(water, wet, east, north, areas, depth, 0.01, 0.01, latitudes, 0, 3600)
    assert transported[2, 3] > 0
    assert transported[2, 1] == 0
    assert transported.sum() + exited == pytest.approx(water.sum(), abs=1e-6)


def test_tracer_diffuses_but_cannot_cross_a_dry_coast():
    latitudes, areas, wet, depth, water = _grid()
    wet[:, 3] = False
    east = np.zeros_like(water)
    north = np.zeros_like(water)
    transported, exited = advance_freshwater(water, wet, east, north, areas, depth, 0.01, 0.01, latitudes, 500, 3600)
    assert transported[2, 1] > 0
    assert not transported[:, 3:].any()
    assert exited == 0
    assert transported.sum() == pytest.approx(water.sum(), abs=1e-6)


def test_column_tracer_follows_depth_currents_and_exchanges_vertically():
    latitudes, areas, wet, _, _ = _grid()
    water = np.zeros((3, 5, 5))
    water[0, 2, 2] = 1_000_000
    mask = np.broadcast_to(wet, water.shape).copy()
    thickness = np.full_like(water, 5.0)
    eastward = np.zeros_like(water)
    eastward[0] = 0.2
    northward = np.zeros_like(water)
    transported, exited = advance_freshwater_column(
        water, mask, eastward, northward, areas, thickness, np.array([2.5, 7.5, 12.5]),
        0.01, 0.01, latitudes, 0, 0.001, 3_600,
    )
    assert transported[0, 2, 3] > 0
    assert transported[1].sum() > 0
    assert transported[2].sum() > 0
    assert transported.min() >= 0
    assert transported.sum() + exited == pytest.approx(water.sum(), abs=1e-6)


def test_column_exchange_stops_at_dry_depth():
    latitudes, areas, wet, _, _ = _grid()
    water = np.zeros((3, 5, 5))
    water[0, 2, 2] = 1_000_000
    mask = np.broadcast_to(wet, water.shape).copy()
    mask[1, 2, 2] = False
    thickness = np.full_like(water, 5.0)
    thickness[1, 2, 2] = 0
    zeros = np.zeros_like(water)
    transported, exited = advance_freshwater_column(
        water, mask, zeros, zeros, areas, thickness, np.array([2.5, 7.5, 12.5]),
        0.01, 0.01, latitudes, 0, 0.001, 3_600,
    )
    assert transported[1:, 2, 2].sum() == 0
    assert transported.sum() + exited == pytest.approx(water.sum(), abs=1e-6)
