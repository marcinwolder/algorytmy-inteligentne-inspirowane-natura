"""State of one ACS iteration passed to the ``trace`` callback of :func:`antroute.solvers.aco.acs`.

The arrays are references to the solver state (no copies): a callback that keeps data after it
returns must copy it. ``tau`` and ``phi_ants`` hold the state after the global update and the
antipheromone evaporation of this iteration.
"""

from __future__ import annotations

from dataclasses import dataclass

import numpy as np


@dataclass
class IterationTrace:
    it: int                       # iteration number, from 1
    routes: np.ndarray            # (m, n+1) routes of all ants, padded with -1
    lens: np.ndarray              # (m,) route lengths
    profits: np.ndarray           # (m,) route profits (solver objective)
    it_before_ls: np.ndarray      # iteration-best route before local search
    it_route: np.ndarray          # iteration-best route after local search (= before without LS)
    it_profit: float
    best_route: np.ndarray        # best route so far
    best_profit: float
    improved: bool                # the best route improved in this iteration
    tau: np.ndarray               # (nb, n+1, n+1) pheromone
    tau0: float
    phi_ev: np.ndarray            # (n+1, nbins) antipheromone from events (constant in a run)
    phi_ants: np.ndarray          # (n+1, nbins) antipheromone from ants

    def ant_routes(self) -> list[list[int]]:
        return [self.routes[a, :self.lens[a]].tolist() for a in range(self.routes.shape[0])]
