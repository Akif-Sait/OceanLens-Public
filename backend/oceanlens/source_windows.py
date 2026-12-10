from __future__ import annotations

import hashlib
import os
import re
import subprocess
import sys
import threading
from datetime import datetime, timezone
from pathlib import Path

from .window_lock import download_is_locked


ROOT = Path(__file__).resolve().parents[2]
WINDOW_DIRECTORY = ROOT / "data" / "copernicus" / "windows"
_jobs: dict[str, subprocess.Popen[bytes]] = {}
_lock = threading.Lock()
MAX_WINDOW_IDS = 16
MAX_PROGRESS_LOG_BYTES = 65_536


class DownloadDisabledError(RuntimeError):
    pass


class DownloadCapacityError(RuntimeError):
    pass


def _log_tail(path: Path) -> str:
    try:
        with path.open("rb") as handle:
            handle.seek(0, os.SEEK_END)
            handle.seek(max(0, handle.tell() - MAX_PROGRESS_LOG_BYTES))
            return handle.read(MAX_PROGRESS_LOG_BYTES).decode("utf-8", errors="replace")
    except OSError:
        return ""


def _running_status(dataset_id: str, path: Path) -> dict[str, str]:
    log_path = path.with_suffix(".log")
    progress = "Connecting to Copernicus and preparing source fields"
    if log_path.is_file():
        matches = re.findall(r"(?m)^(\d+)/(\d+) .* complete$", _log_tail(log_path))
        if matches:
            completed, total = matches[-1]
            progress = f"Downloaded {completed} of {total} source hours"
    return {"id": dataset_id, "status": "running", "progress": progress}


def window_id(region: str, start: datetime, end: datetime) -> str:
    if region not in {"indian", "global"}:
        raise ValueError("region must be indian or global")
    if start.tzinfo is None or end.tzinfo is None:
        raise ValueError("source times must include a timezone")
    start = start.astimezone(timezone.utc)
    end = end.astimezone(timezone.utc)
    duration_hours = (end - start).total_seconds() / 3600
    if not 1 <= duration_hours <= 240 or duration_hours != int(duration_hours):
        raise ValueError("select one to 240 whole hourly intervals")
    if start.minute or start.second or start.microsecond or end.minute or end.second or end.microsecond:
        raise ValueError("source times must align to whole UTC hours")
    digest = hashlib.sha256(f"glo12-hourly-v1:{region}:{start.isoformat()}:{end.isoformat()}".encode()).hexdigest()[:12]
    return f"window-{region}-{digest}"


def window_path(dataset_id: str) -> Path:
    if re.fullmatch(r"window-(indian|global)-[0-9a-f]{12}", dataset_id) is None:
        raise ValueError("invalid source-window ID")
    return WINDOW_DIRECTORY / f"{dataset_id}.nc"


def window_status(dataset_id: str) -> dict[str, str]:
    path = window_path(dataset_id)
    if path.is_file():
        return {"id": dataset_id, "status": "ready", "dataset_id": dataset_id}
    with _lock:
        process = _jobs.get(dataset_id)
    if process is not None and process.poll() is None:
        return _running_status(dataset_id, path)
    if download_is_locked(path):
        return _running_status(dataset_id, path)
    log_path = path.with_suffix(".log")
    if not log_path.is_file() and not path.with_suffix(".partial.nc").is_file() and not path.with_name(f"{path.stem}.download.nc").is_file():
        return {"id": dataset_id, "status": "missing"}
    return {"id": dataset_id, "status": "failed", "detail": "Source download failed. Check the local operator log for details."}


def start_window(region: str, start: datetime, end: datetime) -> dict[str, str]:
    dataset_id = window_id(region, start, end)
    current = window_status(dataset_id)
    if current["status"] in {"ready", "running"}:
        return current
    if os.environ.get("OCEANLENS_ENABLE_SOURCE_DOWNLOADS") != "1":
        raise DownloadDisabledError("On-demand source downloads are disabled. A trusted local operator may enable them explicitly.")
    WINDOW_DIRECTORY.mkdir(parents=True, exist_ok=True)
    output = window_path(dataset_id)
    script = ROOT / "scripts" / ("download_global_hourly_overview.py" if region == "global" else "download_hourly_surface_region.py")
    command = [sys.executable, str(script), "--start", start.astimezone(timezone.utc).isoformat(), "--end", end.astimezone(timezone.utc).isoformat(), "--output", str(output)]
    with _lock:
        current = window_status_unlocked(dataset_id)
        if current["status"] in {"ready", "running"}:
            return current
        # This service is intended for a single trusted local API worker.
        # Reap finished processes and respect downloader locks after a restart.
        for key, process in list(_jobs.items()):
            if process.poll() is not None:
                del _jobs[key]
        if _jobs or any(download_is_locked(path.with_suffix(".nc")) for path in WINDOW_DIRECTORY.glob("window-*.lock")):
            raise DownloadCapacityError("Another source download is active. Try again when it finishes.")
        existing_ids = {
            path.name.split(".", 1)[0]
            for path in WINDOW_DIRECTORY.glob("window-*")
            if re.fullmatch(r"window-(indian|global)-[0-9a-f]{12}", path.name.split(".", 1)[0])
        }
        if dataset_id not in existing_ids and len(existing_ids) >= MAX_WINDOW_IDS:
            raise DownloadCapacityError("Local source-window capacity reached. Ask the operator to remove unused windows.")
        with output.with_suffix(".log").open("wb") as log:
            process = subprocess.Popen(
                command, cwd=ROOT, stdin=subprocess.DEVNULL, stdout=log, stderr=subprocess.STDOUT,
                creationflags=subprocess.CREATE_NO_WINDOW if os.name == "nt" else 0,
            )
        _jobs[dataset_id] = process
    return {"id": dataset_id, "status": "running"}


def window_status_unlocked(dataset_id: str) -> dict[str, str]:
    path = window_path(dataset_id)
    if path.is_file():
        return {"id": dataset_id, "status": "ready", "dataset_id": dataset_id}
    process = _jobs.get(dataset_id)
    if process is not None and process.poll() is None:
        return _running_status(dataset_id, path)
    if download_is_locked(path):
        return _running_status(dataset_id, path)
    return {"id": dataset_id, "status": "missing"}
