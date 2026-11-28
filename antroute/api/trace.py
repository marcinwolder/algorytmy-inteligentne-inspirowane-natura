"""Snapshots of an ACS run for the UI player (docs/12-ui.md 12.7).

:class:`TraceRecorder` is passed as ``trace=`` to :func:`antroute.solvers.aco.acs`. It keeps a
sampled subset of iterations in a compact form: the routes of all ants, the best route, the
strongest pheromone edges (normalised per frame) and the non-zero ant antipheromone. The
event antipheromone is constant during a run, so it is stored once.

Only numpy is needed here, so this module is tested without the data or Numba.
"""

from __future__ import annotations

import math
from dataclasses import dataclass

import numpy as np

from antroute.solvers.iteration import IterationTrace


@dataclass(frozen=True)
class TraceConfig:
    dense_until: int = 50        # every iteration up to this one
    mid_until: int = 500         # then every ``mid_step``-th up to this one
    mid_step: int = 10
    late_step: int = 50          # then every ``late_step``-th
    max_frames: int = 300
    edge_share: float = 0.05     # strongest share of the n(n+1) directed edges ...
    max_edges: int = 500         # ... but at most this many
    phi_eps: float = 1e-3        # antipheromone values below this are dropped
    digits: int = 3              # significant digits of tau and phi values


def sig(x: float, digits: int = 3) -> float:
    """Round to ``digits`` significant digits (smaller JSON)."""
    if x == 0 or not math.isfinite(x):
        return 0.0
    return float(f"{x:.{digits}g}")


def wants(it: int, improved: bool, cfg: TraceConfig) -> bool:
    """Sampling rule: dense at the start, sparser later, always when the best route improves."""
    if improved or it <= cfg.dense_until:
        return True
    if it <= cfg.mid_until:
        return it % cfg.mid_step == 0
    return it % cfg.late_step == 0


def top_edges(tau: np.ndarray, tau0: float, share: float, max_edges: int,
              digits: int = 3) -> tuple[list[list], float]:
    """Strongest edges above tau0 as [i, j, tau/max] sorted by strength, and max tau.

    ``tau`` is (nb, n+1, n+1); for the time-dependent variant (nb > 1) the maximum over the
    time bins is shown.
    """
    tt = tau.max(axis=0) if tau.ndim == 3 else tau
    n1 = tt.shape[0]
    k = min(max_edges, max(1, math.ceil(share * n1 * (n1 - 1))))
    flat = tt.ravel().copy()
    flat[:: n1 + 1] = -np.inf                         # no self-loops
    idx = np.flatnonzero(flat > tau0 * (1.0 + 1e-9))   # only edges that got a deposit
    if idx.size == 0:
        return [], float(tt.max())
    if idx.size > k:
        idx = idx[np.argpartition(flat[idx], -k)[-k:]]
    idx = idx[np.argsort(-flat[idx], kind="stable")]
    vmax = float(flat[idx[0]])
    edges = [[int(q // n1), int(q % n1), sig(float(flat[q]) / vmax, digits)] for q in idx]
    return edges, vmax


def sparse_phi(phi: np.ndarray, eps: float, digits: int = 3) -> list[list]:
    """Non-zero antipheromone as [node, bin, value]."""
    nodes, bins = np.nonzero(phi > eps)
    return [[int(j), int(b), sig(float(phi[j, b]), digits)] for j, b in zip(nodes, bins, strict=True)]


class TraceRecorder:
    """Callable for ``acs(..., trace=recorder)``; call :meth:`result` after the run."""

    def __init__(self, bin_minutes: float, cfg: TraceConfig | None = None):
        self.cfg = cfg or TraceConfig()
        self.bin_minutes = float(bin_minutes)
        self.frames: list[dict] = []
        self.phi_event: list[list] | None = None
        self.tau0 = 0.0
        self._pending: dict | None = None     # last iteration that was not recorded

    # -------------------------------------------------------------- called by acs()
    def __call__(self, t: IterationTrace) -> None:
        if self.phi_event is None:
            self.phi_event = sparse_phi(t.phi_ev, self.cfg.phi_eps, self.cfg.digits)
            self.tau0 = float(t.tau0)
        base = self._base(t)
        if wants(t.it, t.improved, self.cfg):
            self.frames.append(self._complete(base, t.tau, t.phi_ants))
            self._pending = None
        else:
            self._pending = base       # cheap: the arrays are read only if it is the last one

    def _base(self, t: IterationTrace) -> dict:
        before = [int(x) for x in t.it_before_ls]
        after = [int(x) for x in t.it_route]
        return {
            "it": int(t.it),
            "best_profit": round(float(t.best_profit), 6),
            "best_route": [int(x) for x in t.best_route],
            "improved": bool(t.improved),
            "ants": t.ant_routes(),
            "ant_profits": [round(float(p), 4) for p in t.profits],
            "ls": {"before": before, "after": after} if before != after else None,
        }

    def _complete(self, base: dict, tau: np.ndarray, phi_ants: np.ndarray) -> dict:
        c = self.cfg
        edges, vmax = top_edges(tau, self.tau0, c.edge_share, c.max_edges, c.digits)
        return {**base, "edges": edges, "tau_max": sig(vmax, 4),
                "phi_ants": sparse_phi(phi_ants, c.phi_eps, c.digits)}

    # -------------------------------------------------------------- after the run
    def result(self, res) -> dict:
        """Trace dict for the API. ``res`` is the SolverResult of the same run."""
        if self._pending is not None and res.tau is not None:
            # the last iteration was not sampled: its state is the final state of the run
            self.frames.append(self._complete(self._pending, res.tau, res.phi_ants))
            self._pending = None
        return {
            "iterations_total": int(res.iterations),
            "tau0": sig(self.tau0, 4),
            "bin_minutes": self.bin_minutes,
            "phi_event": self.phi_event or [],
            "history": [round(float(h), 6) for h in res.history],
            "frames": thin_frames(self.frames, self.cfg.max_frames),
        }


def thin_frames(frames: list[dict], max_frames: int) -> list[dict]:
    """Keep at most ``max_frames``: always the first and the last frame, then the frames with an
    improvement, then evenly spaced other frames."""
    if len(frames) <= max_frames:
        return frames
    last = len(frames) - 1
    must = {0, last}
    improved = [i for i, f in enumerate(frames) if f["improved"] and i not in must]
    room = max_frames - len(must)
    if len(improved) > room:
        pick = np.linspace(0, len(improved) - 1, room).round().astype(int)
        keep = must | {improved[i] for i in pick}
    else:
        keep = must | set(improved)
        rest = [i for i in range(len(frames)) if i not in keep]
        free = max_frames - len(keep)
        if free > 0 and rest:
            pick = np.linspace(0, len(rest) - 1, min(free, len(rest))).round().astype(int)
            keep |= {rest[i] for i in pick}
    return [frames[i] for i in sorted(keep)]
