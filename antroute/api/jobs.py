"""Background jobs for long computations: the exact CP-SAT solution (docs/12-ui.md 12.6, U4).

One dedicated executor (by default one process), a small queue, results kept in memory for an
hour. A job that is already running cannot be stopped: CP-SAT ends at its time limit.
"""

from __future__ import annotations

import threading
import time
import uuid
from concurrent.futures import Executor, Future
from dataclasses import dataclass, field

MAX_QUEUED = 5
KEEP_S = 3600.0


class QueueFull(RuntimeError):
    pass


class JobNotFound(KeyError):
    pass


class JobRunning(RuntimeError):
    pass


@dataclass
class Job:
    job_id: str
    kind: str
    time_limit_s: float
    future: Future
    submitted: float = field(default_factory=time.time)
    started: float | None = None
    finished: float | None = None
    cancelled: bool = False


class JobManager:
    def __init__(self, executor: Executor):
        self.executor = executor
        self.jobs: dict[str, Job] = {}
        self.lock = threading.Lock()

    def submit(self, kind: str, fn, payload: dict, time_limit_s: float) -> Job:
        with self.lock:
            self._cleanup()
            waiting = sum(1 for j in self.jobs.values() if not j.future.done())
            if waiting >= MAX_QUEUED:
                raise QueueFull(f"at most {MAX_QUEUED} jobs can wait; try again later")
            job_id = uuid.uuid4().hex[:12]
            fut = self.executor.submit(fn, payload)
            job = Job(job_id, kind, float(time_limit_s), fut)
            fut.add_done_callback(lambda _f, j=job: setattr(j, "finished", time.time()))
            self.jobs[job_id] = job
            return job

    def get(self, job_id: str) -> Job:
        job = self.jobs.get(job_id)
        if job is None:
            raise JobNotFound(job_id)
        if job.started is None and job.future.running():
            job.started = time.time()
        return job

    def cancel(self, job_id: str) -> Job:
        job = self.get(job_id)
        if job.future.done():
            return job
        if not job.future.cancel():
            raise JobRunning("the job is already running; it stops at its time limit")
        job.cancelled = True
        return job

    def status(self, job_id: str) -> dict:
        job = self.get(job_id)
        f = job.future
        now = time.time()
        out = {"job_id": job.job_id, "kind": job.kind, "time_limit_s": job.time_limit_s,
               "queued_s": round((job.started or job.finished or now) - job.submitted, 2),
               "elapsed_s": None, "result": None, "error": None}
        if job.cancelled or f.cancelled():
            out["status"] = "cancelled"
            return out
        if job.started is not None:
            out["elapsed_s"] = round((job.finished or now) - job.started, 2)
        if not f.done():
            out["status"] = "running" if f.running() else "queued"
            if out["status"] == "queued":
                out["queue_position"] = 1 + sum(
                    1 for j in self.jobs.values()
                    if not j.future.done() and not j.future.running() and j.submitted < job.submitted)
            return out
        exc = f.exception()
        if exc is not None:
            out["status"] = "failed"
            out["error"] = str(exc) or exc.__class__.__name__
        else:
            out["status"] = "done"
            out["result"] = f.result()
            if out["elapsed_s"] is None:          # finished between two status checks
                out["elapsed_s"] = (out["result"] or {}).get("total_s")
        return out

    def _cleanup(self) -> None:
        now = time.time()
        for jid in [jid for jid, j in self.jobs.items()
                    if j.future.done() and j.finished and now - j.finished > KEEP_S]:
            del self.jobs[jid]

    def shutdown(self) -> None:
        self.executor.shutdown(wait=False, cancel_futures=True)
