"""UI phase F1: the ``trace`` hook of acs() and the snapshot recorder (docs/12-ui.md 12.7, 12.8)."""

from __future__ import annotations

import numpy as np
import pytest
from conftest import make_problem, random_instance

from antroute.api.trace import TraceConfig, TraceRecorder, sparse_phi, thin_frames, top_edges, wants
from antroute.solvers.aco import aco_params, acs

# ---------------------------------------------------------------- pure helpers


def test_sampling_rule():
    c = TraceConfig()
    assert all(wants(it, False, c) for it in range(1, 51))
    assert wants(60, False, c) and not wants(61, False, c)
    assert wants(550, False, c) and not wants(560, False, c)
    assert wants(561, True, c)                       # an improvement is always kept


def test_top_edges_selects_strongest_above_tau0():
    tau = np.full((1, 4, 4), 0.1)
    tau[0, 0, 1], tau[0, 1, 2], tau[0, 2, 0] = 0.5, 1.0, 0.3
    tau[0, 3, 3] = 9.0                               # self-loop is never shown
    edges, vmax = top_edges(tau, 0.1, share=1.0, max_edges=2)
    assert vmax == pytest.approx(1.0)
    assert edges == [[1, 2, 1.0], [0, 1, 0.5]]
    assert top_edges(np.full((1, 3, 3), 0.1), 0.1, 1.0, 10)[0] == []


def test_top_edges_time_bins_use_maximum():
    tau = np.full((2, 3, 3), 0.1)
    tau[1, 0, 1] = 0.8
    edges, _ = top_edges(tau, 0.1, 1.0, 10)
    assert edges == [[0, 1, 1.0]]


def test_sparse_phi():
    phi = np.zeros((3, 4))
    phi[2, 1] = 0.5
    phi[1, 3] = 1e-6
    assert sparse_phi(phi, 1e-3) == [[2, 1, 0.5]]


def test_thin_frames_keeps_first_last_and_improvements():
    frames = [{"it": i, "improved": i in (3, 7, 50)} for i in range(1, 101)]
    out = thin_frames(frames, 10)
    its = [f["it"] for f in out]
    assert len(out) == 10 and its[0] == 1 and its[-1] == 100
    assert {3, 7, 50} <= set(its) and its == sorted(its)
    assert thin_frames(frames, 200) is frames


# ---------------------------------------------------------------- with acs()


@pytest.fixture
def problem(cfg):
    rng = np.random.default_rng(7)
    return make_problem(random_instance(rng, 12), cfg, start=540.0, budget=360.0)


@pytest.mark.parametrize("variant", ["acs_a", "acs_ls", "acs_b"])
def test_trace_does_not_change_the_run(cfg, problem, variant):
    params = aco_params(cfg, variant, {"iterations": 120})
    a = acs(problem, params, seed=3)
    rec = TraceRecorder(params["bin_minutes"])
    b = acs(problem, params, seed=3, trace=rec)
    assert a.route == b.route and a.history == b.history


def test_recorded_frames(cfg, problem):
    params = aco_params(cfg, "acs_ls", {"iterations": 300})
    rec = TraceRecorder(params["bin_minutes"], TraceConfig(max_frames=1000))
    res = acs(problem, params, seed=1, trace=rec)
    tr = rec.result(res)
    its = [f["it"] for f in tr["frames"]]
    assert its[:50] == list(range(1, 51))
    assert its[-1] == res.iterations == 300               # last iteration added by result()
    assert len(tr["history"]) == 300
    best = [f["best_profit"] for f in tr["frames"]]
    assert all(b2 >= b1 - 1e-9 for b1, b2 in zip(best, best[1:], strict=False))
    last = tr["frames"][-1]
    assert last["best_profit"] == pytest.approx(res.profit, abs=1e-6)
    assert last["best_route"] == list(res.route)
    for f in tr["frames"]:
        assert len(f["ants"]) == params["m"] and len(f["ant_profits"]) == params["m"]
        assert all(0.0 < e[2] <= 1.0 for e in f["edges"])
        assert len(f["edges"]) <= 500


def test_local_search_step_is_recorded(cfg, problem):
    params = aco_params(cfg, "acs_ls", {"iterations": 100})
    rec = TraceRecorder(params["bin_minutes"])
    tr = rec.result(acs(problem, params, seed=2, trace=rec))
    steps = [f["ls"] for f in tr["frames"] if f["ls"] is not None]
    assert all(s["before"] != s["after"] for s in steps)
    params_a = aco_params(cfg, "acs_a", {"iterations": 100})
    rec_a = TraceRecorder(params_a["bin_minutes"])
    tr_a = rec_a.result(acs(problem, params_a, seed=2, trace=rec_a))
    assert all(f["ls"] is None for f in tr_a["frames"])   # no local search in ACS-A


def test_stop_at(cfg, problem):
    params = aco_params(cfg, "acs_ls", {"iterations": 200})
    full = acs(problem, params, seed=4)
    part = acs(problem, params, seed=4, stop_at=40)
    assert part.iterations == 40
    assert part.history == full.history[:40]


def test_frame_cap(cfg, problem):
    params = aco_params(cfg, "acs_a", {"iterations": 400})
    rec = TraceRecorder(params["bin_minutes"], TraceConfig(max_frames=30))
    tr = rec.result(acs(problem, params, seed=0, trace=rec))
    assert len(tr["frames"]) <= 30
    assert tr["frames"][0]["it"] == 1 and tr["frames"][-1]["it"] == 400
