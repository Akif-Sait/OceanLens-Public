from dataclasses import replace
from datetime import datetime, timezone
import subprocess
import sys
import time

import pytest
from fastapi.testclient import TestClient

from oceanlens.api import app
from oceanlens import source_windows
from oceanlens.source_windows import window_id, window_path
from oceanlens.store import get_fixture
from oceanlens.models import SimulationRequest
from oceanlens.simulation import run_simulation


def test_source_window_ids_are_deterministic_and_path_safe() -> None:
    start = datetime(2025, 6, 1, tzinfo=timezone.utc)
    end = datetime(2025, 6, 1, 2, tzinfo=timezone.utc)
    dataset_id = window_id("indian", start, end)
    assert dataset_id == window_id("indian", start, end)
    assert window_path(dataset_id).name == f"{dataset_id}.nc"
    with pytest.raises(ValueError, match="invalid source-window ID"):
        window_path("window-indian-../../secret")


def test_download_status_survives_api_process_restart(tmp_path, monkeypatch) -> None:
    monkeypatch.setattr(source_windows, "WINDOW_DIRECTORY", tmp_path)
    dataset_id = window_id("indian", datetime(2025, 6, 1, tzinfo=timezone.utc), datetime(2025, 6, 1, 2, tzinfo=timezone.utc))
    output = window_path(dataset_id)
    marker = tmp_path / "lock-held"
    output.with_suffix(".log").write_text("download started\n3/5 2025-06-01T02:00:00 complete\n", encoding="utf-8")
    child = subprocess.Popen(
        [sys.executable, "-c", "from pathlib import Path; import sys, time; from oceanlens.window_lock import locked_download; output=Path(sys.argv[1]); marker=Path(sys.argv[2]);\nwith locked_download(output):\n marker.write_text('ready'); time.sleep(20)", str(output), str(marker)],
        stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, creationflags=subprocess.CREATE_NO_WINDOW if sys.platform == "win32" else 0,
    )
    try:
        for _ in range(100):
            if marker.is_file() or child.poll() is not None:
                break
            time.sleep(0.05)
        assert marker.is_file(), child.stderr.read().decode(errors="replace") if child.poll() is not None else "download lock not acquired"
        assert source_windows.window_status(dataset_id)["status"] == "running"
        assert source_windows.window_status(dataset_id)["progress"] == "Downloaded 3 of 5 source hours"
        assert source_windows.window_status_unlocked(dataset_id)["status"] == "running"
    finally:
        child.terminate()
        child.wait(timeout=5)
        child_error = child.stderr.read().decode(errors="replace")
        child.stderr.close()
    assert source_windows.window_status(dataset_id)["status"] == "failed", (child.returncode, child_error, source_windows.download_is_locked(output), source_windows._jobs)


@pytest.mark.parametrize(
    ("region", "start", "end"),
    [
        ("other", "2025-06-01T00:00:00Z", "2025-06-01T02:00:00Z"),
        ("indian", "2025-06-01T02:00:00Z", "2025-06-01T00:00:00Z"),
        ("global", "2025-06-01T00:30:00Z", "2025-06-01T02:30:00Z"),
        ("global", "2025-06-01T00:00:00Z", "2025-06-12T00:00:00Z"),
    ],
)
def test_source_window_api_rejects_invalid_requests(region: str, start: str, end: str) -> None:
    response = TestClient(app).post("/api/v1/source-windows", json={"region": region, "start": start, "end": end})
    assert response.status_code == 422


def test_source_window_api_rejects_invalid_id() -> None:
    response = TestClient(app).get("/api/v1/source-windows/window-global-not-a-hash")
    assert response.status_code == 422


def test_single_surface_level_rejects_vertical_body_motion() -> None:
    source = get_fixture()
    surface = replace(
        source,
        depths_m=source.depths_m[:1],
        temperature=source.temperature[:, :1],
        salinity=source.salinity[:, :1],
        eastward_velocity=source.eastward_velocity[:, :1],
        northward_velocity=source.northward_velocity[:, :1],
        wet_mask=source.wet_mask[:1],
    )
    request = SimulationRequest(depth_m=float(surface.depths_m[0]), vertical_motion_enabled=True)
    with pytest.raises(ValueError, match="at least two depth levels"):
        run_simulation(surface, request)


def test_new_download_requires_operator_opt_in(tmp_path, monkeypatch) -> None:
    monkeypatch.setattr(source_windows, "WINDOW_DIRECTORY", tmp_path)
    monkeypatch.delenv("OCEANLENS_ENABLE_SOURCE_DOWNLOADS", raising=False)
    response = TestClient(app).post("/api/v1/source-windows", json={
        "region": "indian", "start": "2025-06-01T00:00:00Z", "end": "2025-06-01T02:00:00Z",
    })
    assert response.status_code == 403
    assert not list(tmp_path.iterdir())


def test_failed_download_does_not_return_raw_log(tmp_path, monkeypatch) -> None:
    monkeypatch.setattr(source_windows, "WINDOW_DIRECTORY", tmp_path)
    dataset_id = window_id("indian", datetime(2025, 6, 1, tzinfo=timezone.utc), datetime(2025, 6, 1, 2, tzinfo=timezone.utc))
    window_path(dataset_id).with_suffix(".log").write_text("PRIVATE_TEST_MARKER", encoding="utf-8")
    response = TestClient(app).get(f"/api/v1/source-windows/{dataset_id}")
    assert response.status_code == 200
    assert response.json()["status"] == "failed"
    assert "PRIVATE_TEST_MARKER" not in response.text


def test_source_window_capacity_rejects_new_ids(tmp_path, monkeypatch) -> None:
    monkeypatch.setattr(source_windows, "WINDOW_DIRECTORY", tmp_path)
    monkeypatch.setattr(source_windows, "_jobs", {})
    monkeypatch.setattr(source_windows, "MAX_WINDOW_IDS", 1)
    monkeypatch.setenv("OCEANLENS_ENABLE_SOURCE_DOWNLOADS", "1")
    (tmp_path / "window-global-000000000000.log").touch()
    response = TestClient(app).post("/api/v1/source-windows", json={
        "region": "indian", "start": "2025-06-01T00:00:00Z", "end": "2025-06-01T02:00:00Z",
    })
    assert response.status_code == 429


def test_source_window_capacity_rejects_concurrent_jobs(tmp_path, monkeypatch) -> None:
    class RunningJob:
        def poll(self):
            return None

    monkeypatch.setattr(source_windows, "WINDOW_DIRECTORY", tmp_path)
    monkeypatch.setattr(source_windows, "_jobs", {"window-global-000000000000": RunningJob()})
    monkeypatch.setenv("OCEANLENS_ENABLE_SOURCE_DOWNLOADS", "1")
    response = TestClient(app).post("/api/v1/source-windows", json={
        "region": "indian", "start": "2025-06-01T00:00:00Z", "end": "2025-06-01T02:00:00Z",
    })
    assert response.status_code == 429
