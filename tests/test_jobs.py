"""UI phase F5: background job manager (docs/12-ui.md 12.6). No data needed."""

from __future__ import annotations

import threading
import time
from concurrent.futures import ThreadPoolExecutor

import pytest

from antroute.api.jobs import MAX_QUEUED, JobManager, JobNotFound, JobRunning, QueueFull


def wait_for(cond, timeout=5.0):
    end = time.time() + timeout
    while time.time() < end:
        if cond():
            return True
        time.sleep(0.01)
    return False


@pytest.fixture
def manager():
    m = JobManager(ThreadPoolExecutor(max_workers=1))
    yield m
    m.shutdown()


def test_job_lifecycle(manager):
    gate = threading.Event()

    def work(payload):
        gate.wait(5)
        return {"value": payload["x"] * 2, "total_s": 0.1}

    a = manager.submit("exact", work, {"x": 1}, 60)
    b = manager.submit("exact", work, {"x": 2}, 60)
    assert wait_for(lambda: manager.status(a.job_id)["status"] == "running")
    st_b = manager.status(b.job_id)
    assert st_b["status"] == "queued" and st_b["queue_position"] == 1
    gate.set()
    assert wait_for(lambda: manager.status(b.job_id)["status"] == "done")
    st_a = manager.status(a.job_id)
    assert st_a["status"] == "done" and st_a["result"]["value"] == 2
    assert st_a["elapsed_s"] is not None and st_a["time_limit_s"] == 60


def test_failed_job(manager):
    def boom(_payload):
        raise ValueError("bad input")

    job = manager.submit("exact", boom, {}, 10)
    assert wait_for(lambda: manager.status(job.job_id)["status"] == "failed")
    assert manager.status(job.job_id)["error"] == "bad input"


def test_cancel_queued_but_not_running(manager):
    gate = threading.Event()
    a = manager.submit("exact", lambda p: gate.wait(5), {}, 10)
    b = manager.submit("exact", lambda p: 1, {}, 10)
    assert wait_for(lambda: manager.status(a.job_id)["status"] == "running")
    with pytest.raises(JobRunning):
        manager.cancel(a.job_id)
    manager.cancel(b.job_id)
    assert manager.status(b.job_id)["status"] == "cancelled"
    gate.set()


def test_queue_limit_and_unknown(manager):
    gate = threading.Event()
    for _ in range(MAX_QUEUED):
        manager.submit("exact", lambda p: gate.wait(5), {}, 10)
    with pytest.raises(QueueFull):
        manager.submit("exact", lambda p: 1, {}, 10)
    gate.set()
    with pytest.raises(JobNotFound):
        manager.status("nope")
