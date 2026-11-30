"""UI phase F3: explanation of an ant decision (docs/12-ui.md 12.8, U8)."""

from __future__ import annotations

import numpy as np
import pytest
from conftest import make_problem, random_instance

from antroute.model.evaluate import OK, eval_route_kernel
from antroute.solvers.aco import aco_params, acs
from antroute.solvers.explain import colony_state, explain_step
from antroute.solvers.greedy import greedy


@pytest.fixture
def setup(cfg):
    rng = np.random.default_rng(11)
    p = make_problem(random_instance(rng, 12), cfg, start=540.0, budget=360.0)
    params = aco_params(cfg, "acs_ls", {"iterations": 200})
    return p, params


def test_probabilities(setup):
    p, params = setup
    out = explain_step(colony_state(p, params, seed=1, iteration=30), params, [])
    c = out["candidates"]
    assert c, "start state must have candidates"
    assert sum(r["p_random"] for r in c) == pytest.approx(1.0)
    assert sum(r["p_total"] for r in c) == pytest.approx(1.0)
    greedy = [r for r in c if r["greedy_pick"]]
    assert len(greedy) == 1 and greedy[0]["weight"] == max(r["weight"] for r in c)
    assert greedy[0]["p_total"] >= params["q0"]
    assert [r["weight"] for r in c] == sorted((r["weight"] for r in c), reverse=True)


def test_candidates_are_exactly_the_feasible_extensions(setup):
    """Candidate j <=> prefix + [j] is a feasible route (with the return in the budget)."""
    p, params = setup
    res = acs(p, params, seed=2)
    P = p.arrays()
    state = colony_state(p, params, seed=2, iteration=50)
    for k in range(len(res.route) + 1):
        prefix = list(res.route[:k])
        cand = {r["node"] for r in explain_step(state, params, prefix)["candidates"]}
        feas = {j for j in range(1, p.n + 1) if j not in prefix
                and eval_route_kernel(P, np.asarray(prefix + [j], dtype=np.int64))[1] == OK}
        assert cand == feas, f"step {k + 1}"


def test_first_iteration_has_uniform_pheromone(setup):
    p, params = setup
    state = colony_state(p, params, seed=0, iteration=1)
    out = explain_step(state, params, [])
    assert all(r["tau_rel"] == pytest.approx(1.0) for r in out["candidates"])
    # with equal tau and no antipheromone the largest weight = the largest eta (greedy choice)
    best = max(out["candidates"], key=lambda r: r["eta"])
    assert best["greedy_pick"]


def test_state_is_deterministic_and_matches_the_run(setup):
    p, params = setup
    a = colony_state(p, params, seed=5, iteration=40)
    b = colony_state(p, params, seed=5, iteration=40)
    assert np.array_equal(a.tau, b.tau) and np.array_equal(a.phi_ants, b.phi_ants)
    # the state after k - 1 iterations is the state of the full run at that point
    full = acs(p, params, seed=5, iterations=39)
    assert np.array_equal(a.tau, full.tau)


def test_route_steps_are_candidates(setup):
    """Every step of the best route is a candidate of the state it is explained in."""
    p, params = setup
    res = acs(p, params, seed=3)
    state = colony_state(p, params, seed=3, iteration=res.iterations)
    for k, j in enumerate(res.route):
        nodes = {r["node"] for r in explain_step(state, params, list(res.route[:k]))["candidates"]}
        assert j in nodes


def test_end_of_route(setup):
    """After the greedy route nothing fits or nothing gives profit (that is why greedy stopped)."""
    p, params = setup
    g = greedy(p)
    out = explain_step(colony_state(p, params, 4, 10), params, list(g.route))
    assert out["ends_route"] or all(r["profit"] <= 1e-12 for r in out["candidates"])


def test_invalid_prefix(setup):
    p, params = setup
    state = colony_state(p, params, seed=0, iteration=1)
    with pytest.raises(ValueError):
        explain_step(state, params, [1, 1])
    with pytest.raises(ValueError):
        colony_state(p, params, seed=0, iteration=0)
