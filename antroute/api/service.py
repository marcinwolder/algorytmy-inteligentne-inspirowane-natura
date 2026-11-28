"""Glue between the API and the antroute package (docs/12-ui.md 12.3, 12.6).

Functions here take and return plain dicts, so they run unchanged in a worker process of the
pool. Every profit, crowd and constraint comes from antroute.model.evaluate (D-U5).

Data: when ``data/processed`` has the pipeline output it is used; otherwise the bundle in
``deploy/data`` (docs 12.9). ``ANTROUTE_DATA_DIR`` overrides both.
"""

from __future__ import annotations

import hashlib
import json
import logging
import os
from functools import lru_cache
from pathlib import Path

import numpy as np

from antroute.config import ROOT, fmt_hhmm, load_config, parse_hhmm, resolve

log = logging.getLogger("antroute.api")

DATA_FILES = ("profiles.npz", "venues.parquet")
API_TIME_LIMIT_S = 25.0          # hard limit of one ACS run inside a request
EXPOSED_PARAMS = ("m", "beta", "q0", "rho", "psi", "gamma", "phi_max", "dphi", "theta", "kappa",
                  "iterations", "replan_iterations", "local_search", "time_bins_tau", "tau0_mode")


class InputError(ValueError):
    """A request that is valid JSON but not a valid problem (HTTP 422)."""


class DataMissing(RuntimeError):
    """Neither data/processed nor the bundle has the data files (HTTP 503)."""


# ------------------------------------------------------------------ data and config

def data_dir() -> Path:
    env = os.environ.get("ANTROUTE_DATA_DIR")
    if env:
        return Path(env).resolve()
    base = load_config()
    processed = resolve(base["paths"]["processed"])
    if all((processed / f).exists() for f in DATA_FILES):
        return processed
    return resolve(base["paths"].get("bundle", "deploy/data"))


def data_available() -> bool:
    d = data_dir()
    return all((d / f).exists() for f in DATA_FILES)


@lru_cache(maxsize=1)
def get_cfg() -> dict:
    return load_config(override={"paths": {"processed": str(data_dir())}})


def _require_data() -> None:
    if not data_available():
        raise DataMissing(f"data files {DATA_FILES} not found in {data_dir()}; run the pipeline "
                          f"or `python -m antroute.api.bundle`")


@lru_cache(maxsize=1)
def bundle_info() -> dict | None:
    f = data_dir() / "bundle.json"
    return json.loads(f.read_text(encoding="utf-8")) if f.exists() else None


def _polygon_path() -> Path | None:
    for p in (data_dir() / "manhattan.geojson", resolve(get_cfg()["paths"]["manhattan_polygon"])):
        if p.exists():
            return p
    return None


@lru_cache(maxsize=1)
def manhattan_geojson() -> dict | None:
    p = _polygon_path()
    return json.loads(p.read_text(encoding="utf-8")) if p else None


@lru_cache(maxsize=1)
def _manhattan_shape():
    gj = manhattan_geojson()
    if gj is None:
        return None
    from shapely.geometry import shape
    from shapely.ops import unary_union

    feats = gj["features"] if gj.get("type") == "FeatureCollection" else [gj]
    return unary_union([shape(f["geometry"] if "geometry" in f else f) for f in feats])


def in_manhattan(lat: float, lon: float) -> bool:
    """True when the point is inside the Manhattan polygon (True when the polygon is missing)."""
    poly = _manhattan_shape()
    if poly is None:
        return True
    from shapely.geometry import Point

    return bool(poly.contains(Point(lon, lat)))


# ------------------------------------------------------------------ instance and problem

def _start_key(start) -> str | tuple[float, float]:
    if isinstance(start, str):
        return start
    lat, lon = (float(x) for x in start)
    return (round(lat, 6), round(lon, 6))


def _check_start(start) -> None:
    cfg = get_cfg()
    if isinstance(start, str):
        if start not in cfg["start_points"]:
            raise InputError(f"unknown start point {start!r}; known: {sorted(cfg['start_points'])}")
    elif not in_manhattan(*start):
        raise InputError("start point is not in Manhattan")


@lru_cache(maxsize=64)
def get_instance(n: int, start, seed: int, include: tuple[str, ...] = ()):
    from antroute.model.instance import build_instance

    _require_data()
    try:
        return build_instance(n, start, seed=seed, cfg=get_cfg(), include=list(include))
    except ValueError as e:
        raise InputError(str(e)) from e


def instance_id(n: int, start, seed: int, include: tuple[str, ...] = ()) -> str:
    name = start if isinstance(start, str) else f"{start[0]:.5f},{start[1]:.5f}"
    iid = f"i_{n}_{name}_{seed}"
    if include:
        iid += "_" + hashlib.sha1(",".join(include).encode()).hexdigest()[:8]
    return iid


def venue_label(category: str, node: int) -> str:
    """The data has no venue names (D-U7)."""
    return f"{category} · #{node}"


def _start_point(inst) -> dict:
    return {"name": inst.start_name, "lat": float(inst.lat[0]), "lon": float(inst.lon[0])}


def build_problem(req: dict):
    """Problem (with every scenario event; use with_events() for a planner view) and instance."""
    from antroute.model.problem import Problem
    from antroute.scenario.events import load_scenario

    ispec, pspec = req["instance"], req["problem"]
    cfg = get_cfg()
    start = _start_key(ispec["start"])
    _check_start(start)

    sc_spec = pspec.get("scenario") or {}
    raw = {"name": sc_spec.get("name", "ui"), "day_type": pspec["day_type"],
           "events": [_event_dict(e) for e in sc_spec.get("events", [])]}
    try:
        scenario = load_scenario(raw)
    except ValueError as e:
        raise InputError(f"scenario: {e}") from e

    persona = pspec["persona"]
    if isinstance(persona, str):
        if persona not in cfg["personas"]:
            raise InputError(f"unknown persona {persona!r}; known: {sorted(cfg['personas'])}")
    else:
        unknown = set(persona) - set(cfg["data"]["categories"])
        if unknown:
            raise InputError(f"unknown categories in persona: {sorted(unknown)}")

    include = tuple(sorted(scenario.venue_ids()))
    inst = get_instance(int(ispec["n"]), start, int(ispec["seed"]), include)
    try:
        problem = Problem.build(inst, cfg, persona, parse_hhmm(pspec["start_time"]),
                                float(pspec["budget_min"]), day_type=pspec["day_type"],
                                lam=pspec.get("lam"), scenario=scenario)
    except ValueError as e:                    # e.g. "@top:<Category>" with no such venue
        raise InputError(str(e)) from e
    if not problem.allowed.any():
        raise InputError("persona weights exclude every venue of the instance")
    return problem, inst


def _event_dict(e: dict) -> dict:
    d = {k: v for k, v in e.items() if v is not None}
    d["window"] = list(d["window"])
    if "center" in d:
        d["center"] = list(d["center"])
    return d


# ------------------------------------------------------------------ endpoints (dict in, dict out)

def instance_payload(req: dict) -> dict:
    start = _start_key(req["start"])
    _check_start(start)
    include = tuple(sorted(req.get("include") or []))
    inst = get_instance(int(req["n"]), start, int(req["seed"]), include)
    venues = []
    for j in range(1, inst.n + 1):
        cat = inst.categories[inst.cat[j]]
        venues.append({"node": j, "venue_id": inst.venue_ids[j], "label": venue_label(cat, j),
                       "category": cat, "lat": float(inst.lat[j]), "lon": float(inst.lon[j]),
                       "w": float(inst.w[j]), "checkins": int(inst.checkins[j]),
                       "stay_min": float(inst.stay[j])})
    return {"instance_id": instance_id(inst.n, start, int(req["seed"]), include), "n": inst.n,
            "seed": int(req["seed"]), "start": _start_point(inst), "venues": venues}


def solve(req: dict) -> dict:
    """One run of one method on the morning plan (events known at the start time).

    The route is scored on the ground truth (all events of the scenario); events announced later
    are counted in ``events_unknown_to_planner``. Replanning is /day (phase F4).
    """
    from antroute.model.evaluate import evaluate_route
    from antroute.solvers.aco import aco_params, acs
    from antroute.solvers.greedy import greedy
    from antroute.solvers.random_route import random_route

    from antroute.api.trace import TraceRecorder

    problem, inst = build_problem(req)
    planner = problem.with_events(problem.start_time)
    truth = problem.with_events(None)
    sspec = req["solver"]
    method, seed, record = sspec["method"], int(sspec["seed"]), sspec["record"]
    cfg = get_cfg()

    params: dict = {}
    trace = history = None
    if method == "random":
        res = random_route(planner, seed)
    elif method == "greedy":
        res = greedy(planner)
    else:
        override = {k: v for k, v in (sspec.get("override") or {}).items() if v is not None}
        try:
            params = aco_params(cfg, method, override)
        except ValueError as e:
            raise InputError(str(e)) from e
        params["time_limit_s"] = min(float(params["time_limit_s"]), API_TIME_LIMIT_S)
        recorder = TraceRecorder(params["bin_minutes"]) if record == "full" else None
        res = acs(planner, params, seed=seed, trace=recorder)
        if recorder is not None:
            trace = recorder.result(res)
        elif record == "summary":
            history = [round(float(h), 6) for h in res.history]

    rep = evaluate_route(truth, res.route)
    theta = float(cfg["aco"]["theta"])
    visits = []
    for row in rep.rows:
        j = row["node"]
        visits.append({"node": j, "venue_id": row["venue_id"],
                       "label": venue_label(row["category"], j), "category": row["category"],
                       "lat": float(inst.lat[j]), "lon": float(inst.lon[j]),
                       "arrival": round(row["arrival"], 3),
                       "depart": round(row["arrival"] + row["stay"], 3),
                       "arrival_hhmm": fmt_hhmm(row["arrival"]),
                       "crowd": round(row["crowd"], 4), "profit": round(row["profit"], 6)})
    n_truth = len(problem.scenario.known(None)) if problem.scenario else 0
    n_planner = len(problem.scenario.known(problem.start_time)) if problem.scenario else 0
    summary = {
        "profit": round(rep.profit, 6), "planner_profit": round(float(res.profit), 6),
        "feasible": bool(rep.feasible), "violation": rep.violation, "n_visits": len(visits),
        "avg_crowd": round(rep.avg_crowd, 4),
        "peak_visits": int(sum(v["crowd"] > theta for v in visits)),
        "budget_used": round(rep.budget_use, 4), "end_time": round(rep.end_time, 3),
        "end_hhmm": fmt_hhmm(rep.end_time), "time_s": round(float(res.time_s), 4),
        "iterations": int(res.iterations), "events_unknown_to_planner": n_truth - n_planner,
    }
    start = _start_key(req["instance"]["start"])
    include = tuple(sorted(problem.scenario.venue_ids())) if problem.scenario else ()
    return {
        "instance_id": instance_id(inst.n, start, int(req["instance"]["seed"]), include),
        "method": method, "seed": seed, "start": _start_point(inst), "visits": visits,
        "summary": summary, "params": {k: _plain(params[k]) for k in EXPOSED_PARAMS if k in params},
        "history": history, "trace": trace,
    }


def _plain(v):
    if isinstance(v, np.generic):
        return v.item()
    return v


@lru_cache(maxsize=1)
def meta_payload() -> dict:
    from antroute.model.instance import load_profiles
    from antroute.model.profiles import DAY_TYPES

    _require_data()
    cfg = get_cfg()
    cats = list(cfg["data"]["categories"])
    icfg = cfg["instance"]
    kmax = icfg.get("max_per_category", {})
    prof = load_profiles(cfg)                       # (n_cat, 3, 24)
    profiles = {dt: {c: [round(float(x), 4) for x in prof[ci, di]] for ci, c in enumerate(cats)}
                for di, dt in enumerate(DAY_TYPES)}
    from antroute.api.schemas import ACS_METHODS

    aco = cfg["aco"]
    return {
        "categories": [{"name": c, "stay_min": float(cfg["data"]["categories"][c]),
                        "max_per_route": int(kmax.get(c, icfg["default_k"]))} for c in cats],
        "personas": {k: {c: float(v) for c, v in p.items()} for k, p in cfg["personas"].items()},
        "start_points": {k: (float(v[0]), float(v[1])) for k, v in cfg["start_points"].items()},
        "day_types": list(DAY_TYPES),
        "profiles": profiles,
        "closed_threshold": float(cfg["data"]["closed_threshold"]),
        "methods": ["random", "greedy", *ACS_METHODS],
        "defaults": {"lam": float(cfg["model"]["lam"]), "method": "acs_ls",
                     **{k: _plain(aco[k]) for k in EXPOSED_PARAMS if k in aco}},
        "limits": {},
        "manhattan": manhattan_geojson(),
        "bundle": bundle_info(),
    }


# ------------------------------------------------------------------ worker start-up

def init_worker() -> None:
    """Pool initializer: load data and compile the Numba kernels once per process."""
    logging.basicConfig(level=logging.INFO)
    if not data_available():
        log.warning("antroute api: no data in %s; endpoints will return 503", data_dir())
        return
    try:
        warmup()
    except Exception:          # a broken warm-up must not kill the pool; requests show the error
        log.exception("antroute api: warm-up failed")


def warmup() -> None:
    req = {"instance": {"n": 25, "start": "times_square", "seed": 0},
           "problem": {"persona": "balanced", "start_time": "09:00", "budget_min": 240,
                       "day_type": "weekday", "lam": None, "scenario": None},
           "solver": {"method": "acs_ls", "seed": 0, "override": {"iterations": 3},
                      "record": "full"}}
    solve(req)
    for m in ("greedy", "random"):
        solve({**req, "solver": {**req["solver"], "method": m, "record": "none"}})


__all__ = ["DataMissing", "InputError", "ROOT", "build_problem", "data_available", "init_worker",
           "instance_payload", "meta_payload", "solve"]
