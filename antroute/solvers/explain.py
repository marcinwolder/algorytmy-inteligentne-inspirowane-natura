"""Explain one decision of an ant (docs/12-ui.md 12.8, decision U8).

The UI shows, for a step of the best route in iteration k, every candidate venue with the parts of
the ACS choice rule (docs 4.2):

    weight_j = tau[t_bin, cur, j] * eta_j ** beta * (1 + phi_j) ** (-gamma)
    eta_j    = S_j(a_j) / (t_cur,j + s_j)

With probability q0 the ant takes the largest weight, otherwise it draws proportionally to the
weights. The colony state (tau, phi) is the state at the start of iteration k: the same run with
the same seed, stopped after k - 1 iterations (the run is deterministic, test K7). The local
pheromone updates made by the earlier ants of iteration k are not included.

Every number comes from the same kernels as build_route (antroute.model.evaluate, kernels).
"""

from __future__ import annotations

from dataclasses import dataclass

import numpy as np

from antroute.model.evaluate import (
    BAD_NODE,
    CATEGORY_LIMIT,
    CLOSED,
    CODE_NAMES,
    DUPLICATE,
    NOT_ALLOWED,
    crowd_value,
    eval_route_kernel,
    feasible_candidates,
    profit_value,
    travel_time,
)
from antroute.solvers.aco import EVENT_TYPES, acs, event_antipheromone
from antroute.solvers.kernels import phi_bin, tau_bin

PREFIX_ERRORS = (DUPLICATE, NOT_ALLOWED, CATEGORY_LIMIT, CLOSED, BAD_NODE)


@dataclass
class ColonyState:
    problem: object          # the problem the ants see (lambda replaced for the 'static' variant)
    tau: np.ndarray          # (nb, n+1, n+1)
    phi_ev: np.ndarray       # (n+1, nbins)
    phi_ants: np.ndarray     # (n+1, nbins)
    tau0: float


def colony_state(problem, params: dict, seed: int, iteration: int) -> ColonyState:
    """State at the start of ``iteration`` (1-based) of ``acs(problem, params, seed)``."""
    if iteration < 1:
        raise ValueError("iteration must be >= 1")
    res = acs(problem, params, seed=seed, iterations=iteration - 1)
    solver_problem = problem
    if params.get("solver_lam") is not None:
        solver_problem = problem.replace(lam=float(params["solver_lam"]))
    nbins = int(params["horizon_minutes"] // params["bin_minutes"])
    phi_ev = event_antipheromone(solver_problem, params["phi_max"], params["bin_minutes"], nbins,
                                 params.get("phi_event_types", EVENT_TYPES))
    return ColonyState(solver_problem, res.tau, phi_ev, res.phi_ants, float(res.tau0))


def explain_step(state: ColonyState, params: dict, prefix: list[int]) -> dict:
    """Candidates and choice probabilities of an ant that has visited ``prefix`` (in this order).

    Raises ValueError when the prefix itself breaks a constraint (other than the time budget,
    which is checked for the candidates).
    """
    P = state.problem.arrays()
    (T, cat, stay, base_profit, kcap, prof, lam, thr, anchor,
     surge, closure, traffic, tmask, start_node, start_time, deadline, allowed, kc_used) = P
    n = T.shape[0]
    route = np.asarray(prefix, dtype=np.int64)
    if route.size:
        _, code, *_ = eval_route_kernel(P, route)
        if int(code) in PREFIX_ERRORS:
            raise ValueError(f"prefix is not a valid partial route: {CODE_NAMES[int(code)]}")

    visited = np.zeros(n, dtype=np.bool_)
    kc = kc_used.copy()
    cur, t = int(start_node), float(start_time)
    for j in route.tolist():
        arr = t + travel_time(T, traffic, tmask, cur, j, t)
        visited[j] = True
        kc[cat[j]] += 1
        t = arr + stay[j]
        cur = j

    out_j = np.empty(n, dtype=np.int64)
    out_arr = np.empty(n)
    out_tt = np.empty(n)
    cnt = int(feasible_candidates(P, cur, t, visited, kc, out_j, out_arr, out_tt))

    beta, gamma, q0 = float(params["beta"]), float(params["gamma"]), float(params["q0"])
    bin_min = float(params["bin_minutes"])
    nbins = state.phi_ev.shape[1]
    tb = int(tau_bin(t, state.tau.shape[0]))
    rows = []
    for q in range(cnt):
        j, arr, tt = int(out_j[q]), float(out_arr[q]), float(out_tt[q])
        c = float(crowd_value(prof, cat, surge, anchor, j, arr))
        s = float(profit_value(base_profit[j], lam, c))
        eta = s / (tt + stay[j])
        b = int(phi_bin(arr, bin_min, nbins))
        phi = float(state.phi_ev[j, b] + state.phi_ants[j, b])
        tau = float(state.tau[tb, cur, j])
        w = tau * eta ** beta * (1.0 + phi) ** (-gamma)
        rows.append({"node": j, "arrival": arr, "travel": tt, "stay": float(stay[j]), "crowd": c,
                     "profit": s, "eta": eta, "tau": tau, "tau_rel": tau / state.tau0,
                     "phi": phi, "phi_bin": b, "weight": w})

    total = sum(r["weight"] for r in rows)
    best = int(np.argmax([r["weight"] for r in rows])) if rows else -1   # first maximum, as build_route
    for q, r in enumerate(rows):
        p_rand = r["weight"] / total if total > 0 else 0.0
        r["p_random"] = p_rand
        r["greedy_pick"] = q == best and total > 0
        r["p_total"] = (1.0 - q0) * p_rand + (q0 if r["greedy_pick"] else 0.0)
    rows.sort(key=lambda r: -r["weight"])
    return {"current_node": cur, "current_time": t, "tau_bin": tb, "q0": q0, "beta": beta,
            "gamma": gamma, "tau0": state.tau0, "total_weight": total,
            "ends_route": cnt == 0 or total <= 0.0, "candidates": rows}
