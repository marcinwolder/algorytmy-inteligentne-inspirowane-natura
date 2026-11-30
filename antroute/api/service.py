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
    hours = os.environ.get("ANTROUTE_OPENING_HOURS", "1") == "1"
    return load_config(override={"paths": {"processed": str(data_dir())},
                                 "data": {"opening_hours_enabled": hours}})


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


def _acs_params(sspec: dict, replan_iterations: int | None = None) -> dict:
    from antroute.solvers.aco import aco_params

    override = {k: v for k, v in (sspec.get("override") or {}).items() if v is not None}
    try:
        params = aco_params(get_cfg(), sspec["method"], override)
    except ValueError as e:
        raise InputError(str(e)) from e
    params["time_limit_s"] = min(float(params["time_limit_s"]), API_TIME_LIMIT_S)
    if replan_iterations is not None:
        params["replan_iterations"] = int(replan_iterations)
    return params


def route_payload(truth, inst, route: list[int], *, planner_profit: float, time_s: float,
                  iterations: int, unknown: int, flag_issues: bool = False) -> dict:
    """Visits and summary of ``route`` scored on the ground truth (one evaluate_route call).

    ``flag_issues`` marks visits at a venue that is closed during the stay (plan followed blind).
    """
    from antroute.model.evaluate import evaluate_route, is_open

    rep = evaluate_route(truth, route)
    theta = float(get_cfg()["aco"]["theta"])
    visits = []
    for row in rep.rows:
        j = row["node"]
        v = {"node": j, "venue_id": row["venue_id"],
             "label": venue_label(row["category"], j), "category": row["category"],
             "lat": float(inst.lat[j]), "lon": float(inst.lon[j]),
             "arrival": round(row["arrival"], 3),
             "depart": round(row["arrival"] + row["stay"], 3),
             "arrival_hhmm": fmt_hhmm(row["arrival"]),
             "crowd": round(row["crowd"], 4), "profit": round(row["profit"], 6)}
        if flag_issues and not is_open(truth.prof, truth.cat, truth.closure, truth.anchor,
                                       truth.thr, j, row["arrival"],
                                       row["arrival"] + row["stay"]):
            v["issue"] = "closed"
        visits.append(v)
    summary = {
        "profit": round(rep.profit, 6), "planner_profit": round(float(planner_profit), 6),
        "feasible": bool(rep.feasible), "violation": rep.violation, "n_visits": len(visits),
        "avg_crowd": round(rep.avg_crowd, 4),
        "peak_visits": int(sum(v["crowd"] > theta for v in visits)),
        "budget_used": round(rep.budget_use, 4), "end_time": round(rep.end_time, 3),
        "end_hhmm": fmt_hhmm(rep.end_time), "time_s": round(float(time_s), 4),
        "iterations": int(iterations), "events_unknown_to_planner": int(unknown),
    }
    return {"visits": visits, "summary": summary}


def _run_instance_id(req: dict, problem, inst) -> str:
    start = _start_key(req["instance"]["start"])
    include = tuple(sorted(problem.scenario.venue_ids())) if problem.scenario else ()
    return instance_id(inst.n, start, int(req["instance"]["seed"]), include)


def solve(req: dict) -> dict:
    """One run of one method on the morning plan (events known at the start time).

    The route is scored on the ground truth (all events of the scenario); events announced later
    are counted in ``events_unknown_to_planner``. Replanning during the day is :func:`day`.
    """
    from antroute.api.trace import TraceRecorder
    from antroute.solvers.aco import acs
    from antroute.solvers.greedy import greedy
    from antroute.solvers.random_route import random_route

    problem, inst = build_problem(req)
    planner = problem.with_events(problem.start_time)
    truth = problem.with_events(None)
    sspec = req["solver"]
    method, seed, record = sspec["method"], int(sspec["seed"]), sspec["record"]

    params: dict = {}
    trace = history = None
    if method == "random":
        res = random_route(planner, seed)
    elif method == "greedy":
        res = greedy(planner)
    else:
        params = _acs_params(sspec)
        recorder = TraceRecorder(params["bin_minutes"]) if record == "full" else None
        res = acs(planner, params, seed=seed, trace=recorder)
        if recorder is not None:
            trace = recorder.result(res)
        elif record == "summary":
            history = [round(float(h), 6) for h in res.history]

    n_truth = len(problem.scenario.known(None)) if problem.scenario else 0
    n_planner = len(problem.scenario.known(problem.start_time)) if problem.scenario else 0
    out = route_payload(truth, inst, res.route, planner_profit=res.profit, time_s=res.time_s,
                        iterations=res.iterations, unknown=n_truth - n_planner)
    return {
        "instance_id": _run_instance_id(req, problem, inst),
        "method": method, "seed": seed, "start": _start_point(inst), **out,
        "params": {k: _plain(params[k]) for k in EXPOSED_PARAMS if k in params},
        "history": history, "trace": trace,
    }


# ------------------------------------------------------------------ a day with replanning (F4)

CROWD_STEP_MIN = 10.0


def _make_solve(method: str, seed: int, params: dict, record: str, calls: list):
    """solve(problem, state, first) for plan_day; every call is appended to ``calls`` as
    (result, recorder or None), in the order of the plans."""
    from antroute.api.trace import TraceRecorder
    from antroute.solvers.aco import acs
    from antroute.solvers.greedy import greedy
    from antroute.solvers.random_route import random_route

    def solve(p, state, first):
        if method == "random":
            res = random_route(p, seed)
            calls.append((res, None))
            return res, None
        if method == "greedy":
            res = greedy(p)
            calls.append((res, None))
            return res, None
        kw = {}
        if not first:
            kw["iterations"] = params["replan_iterations"]
            if state is not None:
                kw["tau"], kw["phi_ants"] = state.tau, state.phi_ants
        rec = TraceRecorder(params["bin_minutes"]) if record == "full" else None
        res = acs(p, params, seed=seed, trace=rec, **kw)
        calls.append((res, rec))
        return res, res

    return solve


def _event_payload(problem, inst) -> list[dict]:
    out = []
    for i, e in enumerate(problem.scenario.events if problem.scenario else []):
        d = {"index": i, "type": e.type, "window_start": float(e.window[0]),
             "window_end": float(e.window[1]),
             "announced": None if e.announced is None else float(e.announced),
             "strength": float(e.strength), "decay_min": float(e.decay_min),
             "factor": float(e.factor), "radius_m": float(e.radius_m),
             "node": None, "venue_id": None, "label": None, "lat": None, "lon": None}
        if e.node is not None:
            j = int(e.node)
            d.update(node=j, venue_id=inst.venue_ids[j], lat=float(inst.lat[j]),
                     lon=float(inst.lon[j]), label=venue_label(inst.categories[inst.cat[j]], j))
        elif e.center is not None:
            d.update(lat=float(e.center[0]), lon=float(e.center[1]))
        out.append(d)
    return out


def crowd_timeline(truth, t_from: float, t_to: float, step: float = CROWD_STEP_MIN) -> dict:
    """C_i(t) on the ground truth for every venue, every ``step`` minutes (docs 12.8)."""
    from antroute.model.evaluate import crowd_value

    times = np.arange(t_from, t_to + 1e-9, step)
    values = [[round(float(crowd_value(truth.prof, truth.cat, truth.surge, truth.anchor, j, t)), 3)
               for t in times] for j in range(1, truth.n + 1)]
    return {"t0": float(t_from), "step": float(step), "values": values}


def day(req: dict) -> dict:
    """The whole day with replanning at every announcement (plan_day, docs 4.5, 12.5).

    Returns the plans, the final route, the plan made without any event knowledge and followed
    unchanged ("fixed", as in E10-E12), the same route without events (cost reference) and the
    true crowd of every venue over the day.
    """
    from antroute.solvers.replan import plan_day

    problem, inst = build_problem(req)
    truth = problem.with_events(None)
    sspec = req["solver"]
    method, seed, record = sspec["method"], int(sspec["seed"]), sspec["record"]
    params = {} if method in ("random", "greedy") else _acs_params(sspec, req["replan_iterations"])
    warm = bool(req["warm"])

    calls: list = []
    result = plan_day(problem, _make_solve(method, seed, params, record, calls), warm=warm)
    plans_out = []
    ci = 0
    for k, pl in enumerate(result.plans):
        known = len(problem.scenario.known(pl["t"])) if problem.scenario else 0
        base = {"t": float(pl["t"]), "t_hhmm": fmt_hhmm(pl["t"]), "committed": list(pl["committed"]),
                "known_events": known}
        if pl["result"] is None:
            plans_out.append({**base, "kind": "skipped", "route": list(pl["committed"]),
                              "new_route": [], "start_node": None, "start_time": None,
                              "planner_profit": None, "time_s": 0.0, "iterations": 0,
                              "trace": None})
            continue
        res, rec = calls[ci]
        ci += 1
        plans_out.append({
            **base, "kind": "morning" if k == 0 else "replan",
            "route": list(pl["committed"]) + list(res.route), "new_route": list(res.route),
            "start_node": int(pl.get("start_node", problem.start_node)),
            "start_time": float(pl.get("start_time", problem.start_time)),
            "planner_profit": round(float(res.profit), 6), "time_s": round(float(res.time_s), 4),
            "iterations": int(res.iterations),
            "trace": rec.result(res) if rec is not None else None,
        })

    # the plan without any event knowledge, followed unchanged (E10-E12 'fixed')
    blind = problem.replace(scenario=None).with_events(None)
    blind_calls: list = []
    blind_day = plan_day(blind, _make_solve(method, seed, params, "none", blind_calls))
    blind_res = blind_calls[0][0]
    n_events = len(problem.scenario.events) if problem.scenario else 0
    baseline = route_payload(blind, inst, blind_day.route, planner_profit=blind_res.profit,
                             time_s=blind_res.time_s, iterations=blind_res.iterations, unknown=0)
    fixed = route_payload(truth, inst, blind_day.route, planner_profit=blind_res.profit,
                          time_s=blind_res.time_s, iterations=blind_res.iterations,
                          unknown=n_events, flag_issues=True)
    # what the planner expected for the whole route at the last replanning
    from antroute.model.evaluate import evaluate_route

    last_t = max(p["t"] for p in plans_out if p["kind"] != "skipped")
    expected = evaluate_route(problem.with_events(last_t), result.route).profit
    final = route_payload(truth, inst, result.route, planner_profit=expected,
                          time_s=result.time_s,
                          iterations=sum(p["iterations"] for p in plans_out), unknown=0,
                          flag_issues=True)
    return {
        "instance_id": _run_instance_id(req, problem, inst), "method": method, "seed": seed,
        "warm": warm, "replan_iterations": int(params.get("replan_iterations", 0)),
        "start": _start_point(inst), "start_time": float(problem.start_time),
        "deadline": float(problem.deadline), "events": _event_payload(problem, inst),
        "plans": plans_out, "final": final, "fixed": fixed, "baseline": baseline,
        "event_cost": round(baseline["summary"]["profit"] - final["summary"]["profit"], 6),
        "fixed_cost": round(baseline["summary"]["profit"] - fixed["summary"]["profit"], 6),
        "crowd": crowd_timeline(truth, problem.start_time, problem.deadline),
        "params": {k: _plain(params[k]) for k in EXPOSED_PARAMS if k in params},
    }


def scenario_parse(req: dict) -> dict:
    """YAML text of a scenario (same format as antroute/scenario/examples) -> events for the UI."""
    import yaml

    from antroute.scenario.events import load_scenario

    try:
        raw = yaml.safe_load(req["text"]) or {}
    except yaml.YAMLError as e:
        raise InputError(f"YAML: {e}") from e
    if not isinstance(raw, dict):
        raise InputError("YAML: expected a mapping with 'events'")
    try:
        load_scenario(raw)                      # the same validation as the experiments
    except (ValueError, TypeError) as e:
        raise InputError(f"scenario: {e}") from e
    events = []
    for e in raw.get("events") or []:
        d = dict(e)
        d["window"] = [_hhmm_text(x) for x in d["window"]]
        if "announced" in d and d["announced"] is not None:
            d["announced"] = _hhmm_text(d["announced"])
        events.append(d)
    return {"name": str(raw.get("name", "scenariusz")),
            "day_type": raw.get("day_type", "weekday"), "events": events}


def _hhmm_text(v) -> str:
    return fmt_hhmm(parse_hhmm(v)) if not isinstance(v, str) else v


def _plain(v):
    if isinstance(v, np.generic):
        return v.item()
    return v


def explain(req: dict) -> dict:
    """Candidates of one ant decision (docs 12.8): state at the start of iteration k."""
    from antroute.solvers.aco import aco_params
    from antroute.solvers.explain import colony_state, explain_step

    problem, inst = build_problem(req)
    planner = problem.with_events(problem.start_time)
    sspec = req["solver"]
    method = sspec["method"]
    if method in ("random", "greedy"):
        raise InputError("explain needs an ACS method")
    override = {k: v for k, v in (sspec.get("override") or {}).items() if v is not None}
    try:
        params = aco_params(get_cfg(), method, override)
    except ValueError as e:
        raise InputError(str(e)) from e
    params["time_limit_s"] = min(float(params["time_limit_s"]), API_TIME_LIMIT_S)
    k = int(req["iteration"])
    if k > int(params["iterations"]):
        raise InputError(f"iteration {k} > iterations of the run ({params['iterations']})")
    prefix = [int(j) for j in req.get("prefix") or []]
    bad = [j for j in prefix if not 1 <= j <= inst.n]
    if bad:
        raise InputError(f"unknown venue nodes in prefix: {bad}")

    state = colony_state(planner, params, int(sspec["seed"]), k)
    try:
        out = explain_step(state, params, prefix)
    except ValueError as e:
        raise InputError(str(e)) from e

    def label(j: int) -> str:
        return "start" if j == 0 else venue_label(inst.categories[inst.cat[j]], j)

    nxt = req.get("next")
    cands = []
    for r in out["candidates"]:
        j = r["node"]
        cands.append({**{k2: (round(v, 6) if isinstance(v, float) else v) for k2, v in r.items()},
                      "label": label(j), "category": inst.categories[inst.cat[j]],
                      "chosen": nxt is not None and j == int(nxt)})
    return {"iteration": k, "step": len(prefix) + 1, "current_node": out["current_node"],
            "current_label": label(out["current_node"]),
            "current_time": round(out["current_time"], 3),
            "current_hhmm": fmt_hhmm(out["current_time"]), "q0": out["q0"], "beta": out["beta"],
            "gamma": out["gamma"], "tau0": out["tau0"], "total_weight": out["total_weight"],
            "ends_route": out["ends_route"], "candidates": cands}


# ------------------------------------------------------------------ comparison and CP-SAT (F5)

def compare_requests(req: dict) -> list[dict]:
    """One /solve request per (method, seed); the API runs them in parallel in the pool."""
    out = []
    for method in req["methods"]:
        for k in range(int(req["seeds"])):
            out.append({"instance": req["instance"], "problem": req["problem"],
                        "solver": {"method": method, "seed": int(req["seed"]) + k,
                                   "override": req.get("override") or {}, "record": "none"}})
    return out


def compare_summary(req: dict, runs: list[dict], results: list[dict]) -> dict:
    """Statistics per method over the seeds; the route shown is the one of the first seed."""
    by_method: dict[str, list[dict]] = {}
    for r, res in zip(runs, results, strict=True):
        by_method.setdefault(r["solver"]["method"], []).append(res)
    rows = []
    for method in req["methods"]:
        rs = by_method[method]
        profits = np.array([x["summary"]["profit"] for x in rs])
        rows.append({
            "method": method, "runs": len(rs),
            "profit_mean": round(float(profits.mean()), 6),
            "profit_min": round(float(profits.min()), 6),
            "profit_max": round(float(profits.max()), 6),
            "avg_crowd": round(float(np.mean([x["summary"]["avg_crowd"] for x in rs])), 4),
            "peak_visits": round(float(np.mean([x["summary"]["peak_visits"] for x in rs])), 3),
            "n_visits": round(float(np.mean([x["summary"]["n_visits"] for x in rs])), 3),
            "time_s": round(float(np.mean([x["summary"]["time_s"] for x in rs])), 4),
            "feasible_share": round(float(np.mean([x["summary"]["feasible"] for x in rs])), 4),
            "visits": rs[0]["visits"], "summary": rs[0]["summary"],
        })
    best = max(r["profit_mean"] for r in rows)
    for r in rows:
        r["gap_pct"] = round((best - r["profit_mean"]) / best * 100, 4) if best > 0 else 0.0
    first = results[0]
    return {"instance_id": first["instance_id"], "start": first["start"],
            "seeds": int(req["seeds"]), "best_profit": round(best, 6),
            "best_known": round(max(x["summary"]["profit"] for x in results), 6), "results": rows}


EXACT_MAX_N = 30


def exact_check(req: dict) -> None:
    """Fast checks before a CP-SAT job is queued (InputError -> HTTP 422)."""
    n = int(req["instance"]["n"])
    if n > EXACT_MAX_N:
        raise InputError(f"CP-SAT is limited to N <= {EXACT_MAX_N} venues (N = {n})")
    events = ((req["problem"].get("scenario") or {}).get("events")) or []
    start = parse_hhmm(req["problem"]["start_time"])
    for e in events:
        known = e.get("announced") is None or parse_hhmm(e["announced"]) <= start
        if e["type"] == "traffic" and known:
            raise InputError("the CP-SAT model does not support traffic events")


def exact(req: dict) -> dict:
    """Exact reference (CP-SAT, docs 8.4, D10) vs ACS-LS on the morning plan.

    CP-SAT gets the ACS-LS route as a hint, like in E1. Both routes are scored again with
    evaluate_route: on the planner problem for the gap and on the ground truth for the visits.
    """
    import time

    from antroute.model.evaluate import evaluate_route
    from antroute.solvers.aco import acs
    from antroute.solvers.exact import cpsat

    t_start = time.perf_counter()
    exact_check(req)
    problem, inst = build_problem(req)
    planner = problem.with_events(problem.start_time)
    truth = problem.with_events(None)
    sspec = {**req["solver"], "method": "acs_ls"}
    params = _acs_params(sspec)
    a = acs(planner, params, seed=int(sspec["seed"]))
    try:
        c = cpsat(planner, time_limit=float(req["time_limit_s"]), workers=int(req.get("workers", 4)),
                  hint=list(a.route))
    except ValueError as e:
        raise InputError(str(e)) from e
    cp_profit = evaluate_route(planner, c.route).profit
    acs_profit = evaluate_route(planner, a.route).profit
    bound = float(c.info.get("bound", cp_profit))
    n_truth = len(problem.scenario.known(None)) if problem.scenario else 0
    n_planner = len(problem.scenario.known(problem.start_time)) if problem.scenario else 0
    unknown = n_truth - n_planner
    best = max(cp_profit, acs_profit)
    return {
        "instance_id": _run_instance_id(req, problem, inst),
        "cpsat_status": str(c.info.get("status", "?")),
        "objective": round(float(c.info.get("objective", cp_profit)), 6),
        "bound": round(bound, 6),
        "feasible_continuous": bool(c.info.get("feasible_continuous", True)),
        "cpsat_profit": round(cp_profit, 6), "acs_profit": round(acs_profit, 6),
        "gap_pct": round((best - acs_profit) / best * 100, 4) if best > 0 else 0.0,
        "bound_gap_pct": round((bound - acs_profit) / bound * 100, 4) if bound > 0 else 0.0,
        "cpsat_time_s": round(float(c.time_s), 3), "acs_time_s": round(float(a.time_s), 3),
        "cpsat": route_payload(truth, inst, c.route, planner_profit=cp_profit, time_s=c.time_s,
                               iterations=0, unknown=unknown),
        "acs": route_payload(truth, inst, a.route, planner_profit=acs_profit, time_s=a.time_s,
                             iterations=a.iterations, unknown=unknown),
        "total_s": round(time.perf_counter() - t_start, 3),
    }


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


__all__ = ["DataMissing", "InputError", "ROOT", "build_problem", "compare_requests",
           "compare_summary", "crowd_timeline", "data_available", "day", "exact", "exact_check",
           "explain", "init_worker", "instance_payload", "meta_payload", "route_payload",
           "scenario_parse", "solve"]
