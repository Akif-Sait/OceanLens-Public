import base64

import numpy as np

from oceanlens.flow_display import encode_flow_grid


def test_velocity_precision_and_dry_cell_mask():
    eastward = np.full((4, 4), 0.123456, dtype=np.float32)
    northward = np.full((4, 4), -0.75, dtype=np.float32)
    wet = np.ones((4, 4), dtype=bool)
    wet[1, 1] = False
    result = encode_flow_grid(np.arange(4), np.arange(4), eastward, northward, wet)
    np.testing.assert_array_equal(np.frombuffer(base64.b64decode(result["eastward_base64"]), dtype="<f4"), eastward.ravel())
    cells = np.frombuffer(base64.b64decode(result["wet_cells_base64"]), dtype=np.uint8).reshape(3, 3)
    np.testing.assert_array_equal(cells, [[0, 0, 1], [0, 0, 1], [1, 1, 1]])


def test_downsampling_does_not_skip_small_islands_or_missing_data():
    velocity = np.ones((9, 9), dtype=np.float32)
    wet = np.ones_like(velocity, dtype=bool)
    wet[1, 1] = False
    velocity[4, 4] = np.nan
    result = encode_flow_grid(np.arange(9), np.arange(9), velocity, velocity, wet, max_axis=3)
    assert result["source_stride"] == [3, 3]
    assert result["longitudes"] == [0, 3, 6]
    assert list(base64.b64decode(result["wet_cells_base64"])) == [0, 1, 1, 0]


def test_global_velocity_grid_contains_wet_checked_dateline_cell():
    longitudes = np.arange(-179.5, 180, 1, dtype=np.float32)
    latitudes = np.array([-1, 0, 1], dtype=np.float32)
    eastward = np.ones((3, len(longitudes)), dtype=np.float32)
    northward = np.zeros_like(eastward)
    wet = np.ones_like(eastward, dtype=bool)
    wet[1, 0] = False
    result = encode_flow_grid(longitudes, latitudes, eastward, northward, wet)
    assert result["periodic_longitude"]
    assert result["longitudes"][-1] == 180.5
    assert len(result["longitudes"]) == len(longitudes) + 1
    cells = np.frombuffer(base64.b64decode(result["wet_cells_base64"]), dtype=np.uint8).reshape(2, len(longitudes))
    assert cells[0, -1] == 0
    assert cells[1, -1] == 0
    assert cells[0, -2] == 1
