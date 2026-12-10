from __future__ import annotations

import base64

import numpy as np


def encode_flow_grid(longitudes, latitudes, eastward, northward, wet_mask, max_axis=720):
    longitudes = np.asarray(longitudes)
    longitude_step = float(longitudes[-1] - longitudes[0]) / (len(longitudes) - 1)
    periodic_longitude = float(longitudes[-1] - longitudes[0] + longitude_step) >= 359.0
    latitude_stride = max(1, int(np.ceil(len(latitudes) / max_axis)))
    longitude_stride = max(1, int(np.ceil(len(longitudes) / max_axis)))
    if periodic_longitude:
        longitudes = np.concatenate((longitudes, [float(longitudes[0]) + 360.0]))
        eastward = np.concatenate((eastward, eastward[:, :1]), axis=1)
        northward = np.concatenate((northward, northward[:, :1]), axis=1)
        wet_mask = np.concatenate((wet_mask, wet_mask[:, :1]), axis=1)
    rows = np.arange(0, len(latitudes), latitude_stride)
    columns = np.arange(0, len(longitudes), longitude_stride)
    invalid = ~(np.isfinite(eastward) & np.isfinite(northward) & wet_mask)
    integral = np.pad(invalid.astype(np.int32), ((1, 0), (1, 0))).cumsum(0, dtype=np.int32).cumsum(1, dtype=np.int32)
    south, north = rows[:-1, None], rows[1:, None] + 1
    west, east = columns[None, :-1], columns[None, 1:] + 1
    dry_count = integral[north, east] - integral[south, east] - integral[north, west] + integral[south, west]
    cells = (dry_count == 0).astype(np.uint8)
    subset = np.ix_(rows, columns)

    def encoded(values):
        return base64.b64encode(values.tobytes()).decode("ascii")

    return {
        "longitudes": np.asarray(longitudes)[columns].tolist(),
        "latitudes": np.asarray(latitudes)[rows].tolist(),
        "eastward_base64": encoded(np.asarray(eastward[subset], dtype="<f4")),
        "northward_base64": encoded(np.asarray(northward[subset], dtype="<f4")),
        "wet_cells_base64": encoded(cells),
        "source_stride": [latitude_stride, longitude_stride],
        "periodic_longitude": periodic_longitude,
        "units": "m/s",
        "purpose": "Display-only frozen-field advection; not forecast trajectories. Cells touching missing or dry source nodes are excluded.",
    }
