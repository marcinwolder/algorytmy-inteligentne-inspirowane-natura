"""AntRoute HTTP API (docs/12-ui.md).

Run for development:

    uv run uvicorn antroute.api.app:app --reload

Environment:
    ANTROUTE_API_WORKERS   size of the solver process pool (default: CPU count - 1; 0 = run in
                           threads of the server process, used by the tests)
    ANTROUTE_API_TIMEOUT   seconds per request (default 30)
    ANTROUTE_CORS          comma-separated allowed origins (default http://localhost:5173)
    ANTROUTE_DATA_DIR      data directory (default data/processed, else deploy/data)
"""

from __future__ import annotations

import asyncio
import multiprocessing as mp
import os
from concurrent.futures import ProcessPoolExecutor, ThreadPoolExecutor
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware

from antroute.api import service
from antroute.api.jobs import JobManager, JobNotFound, JobRunning, QueueFull
from antroute.api.schemas import (
    CompareRequest,
    CompareResponse,
    DayRequest,
    DayResponse,
    ExactRequest,
    ExplainRequest,
    ExplainResponse,
    Health,
    InstanceRequest,
    InstanceResponse,
    JobStatus,
    MetaResponse,
    ScenarioParseRequest,
    ScenarioParseResponse,
    SolveRequest,
    SolveResponse,
)
from antroute.config import ROOT


def _workers() -> int:
    env = os.environ.get("ANTROUTE_API_WORKERS")
    return int(env) if env is not None else max(1, (os.cpu_count() or 2) - 1)


def _job_executor(workers: int):
    """CP-SAT jobs: one separate process (threads of the server when the solver pool is off)."""
    if workers == 0:
        return ThreadPoolExecutor(max_workers=1)
    return ProcessPoolExecutor(max_workers=1, mp_context=mp.get_context("spawn"),
                               initializer=service.init_worker)


TIMEOUT_S = float(os.environ.get("ANTROUTE_API_TIMEOUT", "30"))
WEB_DIST = ROOT / "web" / "dist"


@asynccontextmanager
async def lifespan(app: FastAPI):
    workers = _workers()
    pool = None
    if workers > 0:
        # spawn: no fork of a process that has Numba/OpenMP threads
        pool = ProcessPoolExecutor(max_workers=workers, mp_context=mp.get_context("spawn"),
                                   initializer=service.init_worker)
        # start every worker now (initializer = data + Numba warm-up), not on the first request
        loop = asyncio.get_running_loop()
        await asyncio.gather(*[loop.run_in_executor(pool, service.data_available)
                               for _ in range(workers)])
    else:
        await asyncio.to_thread(service.init_worker)
    app.state.pool = pool
    app.state.workers = workers
    job_executor = _job_executor(workers)
    if workers > 0:   # start the CP-SAT process now (data + Numba warm-up), not with the first job
        await asyncio.get_running_loop().run_in_executor(job_executor, service.data_available)
    app.state.jobs = JobManager(job_executor)
    yield
    app.state.jobs.shutdown()
    if pool is not None:
        pool.shutdown(wait=False, cancel_futures=True)


app = FastAPI(title="AntRoute API", version="0.5.0", lifespan=lifespan,
              description="Crowd-aware day route planner (ACS). See docs/12-ui.md.")
app.add_middleware(GZipMiddleware, minimum_size=1000)
app.add_middleware(
    CORSMiddleware,
    allow_origins=[o.strip() for o in os.environ.get("ANTROUTE_CORS",
                                                     "http://localhost:5173").split(",")],
    allow_methods=["GET", "POST", "DELETE"], allow_headers=["*"])


async def run(request: Request, fn, *args, timeout: float = TIMEOUT_S):
    """Run ``fn(*args)`` in the solver pool with the request timeout and error mapping."""
    loop = asyncio.get_running_loop()
    fut = loop.run_in_executor(request.app.state.pool, fn, *args)
    try:
        return await asyncio.wait_for(fut, timeout)
    except TimeoutError as e:
        raise HTTPException(504, f"computation took longer than {timeout:.0f} s; "
                                 f"use a smaller N or fewer iterations") from e
    except service.InputError as e:
        raise HTTPException(422, str(e)) from e
    except service.DataMissing as e:
        raise HTTPException(503, str(e)) from e


@app.get("/api/health", response_model=Health)
async def health(request: Request):
    return {"status": "ok", "data": service.data_available(),
            "workers": request.app.state.workers, "bundle": service.bundle_info()}


@app.get("/api/meta", response_model=MetaResponse)
async def meta():
    try:
        return await asyncio.to_thread(service.meta_payload)
    except service.DataMissing as e:
        raise HTTPException(503, str(e)) from e


@app.post("/api/instances", response_model=InstanceResponse)
async def instances(body: InstanceRequest, request: Request):
    return await run(request, service.instance_payload, body.model_dump())


@app.post("/api/solve", response_model=SolveResponse, response_model_exclude_none=True)
async def solve(body: SolveRequest, request: Request):
    return await run(request, service.solve, body.model_dump())


@app.post("/api/explain", response_model=ExplainResponse)
async def explain(body: ExplainRequest, request: Request):
    return await run(request, service.explain, body.model_dump())


@app.post("/api/day", response_model=DayResponse)
async def day(body: DayRequest, request: Request):
    return await run(request, service.day, body.model_dump())


@app.post("/api/scenario/parse", response_model=ScenarioParseResponse,
          response_model_exclude_none=True)
async def scenario_parse(body: ScenarioParseRequest, request: Request):
    return await run(request, service.scenario_parse, body.model_dump())


@app.post("/api/compare", response_model=CompareResponse, response_model_exclude_none=True)
async def compare(body: CompareRequest, request: Request):
    req = body.model_dump()
    runs = service.compare_requests(req)
    # one task per (method, seed): they run in parallel in the solver pool; a task may wait in the
    # queue behind the others, so the limit grows with the number of runs per process
    per_worker = -(-len(runs) // max(1, request.app.state.workers))
    timeout = TIMEOUT_S * per_worker
    results = await asyncio.gather(*[run(request, service.solve, r, timeout=timeout) for r in runs])
    return service.compare_summary(req, runs, list(results))


@app.post("/api/jobs/exact", response_model=JobStatus, status_code=202)
async def exact_submit(body: ExactRequest, request: Request):
    req = body.model_dump()
    try:
        service.exact_check(req)
        if not service.data_available():
            raise service.DataMissing("no data")
        job = request.app.state.jobs.submit("exact", service.exact, req, req["time_limit_s"])
    except service.InputError as e:
        raise HTTPException(422, str(e)) from e
    except service.DataMissing as e:
        raise HTTPException(503, str(e)) from e
    except QueueFull as e:
        raise HTTPException(429, str(e)) from e
    return _job_status(request, job.job_id)


@app.get("/api/jobs/{job_id}", response_model=JobStatus)
async def job_status(job_id: str, request: Request):
    return _job_status(request, job_id)


@app.delete("/api/jobs/{job_id}", response_model=JobStatus)
async def job_cancel(job_id: str, request: Request):
    try:
        request.app.state.jobs.cancel(job_id)
    except JobNotFound as e:
        raise HTTPException(404, "unknown job") from e
    except JobRunning as e:
        raise HTTPException(409, str(e)) from e
    return _job_status(request, job_id)


def _job_status(request: Request, job_id: str) -> dict:
    try:
        st = request.app.state.jobs.status(job_id)
    except JobNotFound as e:
        raise HTTPException(404, "unknown job") from e
    if st["status"] == "failed" and st["error"]:
        st["error"] = st["error"][:500]
    return st


# the built frontend (phase F2) is served from / when it exists; /api stays above
if (WEB_DIST / "index.html").exists():
    from fastapi.staticfiles import StaticFiles

    app.mount("/", StaticFiles(directory=Path(WEB_DIST), html=True), name="web")
