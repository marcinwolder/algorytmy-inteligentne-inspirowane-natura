"""API contract (docs/12-ui.md 12.6): Pydantic models of requests and responses.

The frontend types are generated from ``/openapi.json``, so every change here is a change of the
contract. Requests forbid unknown fields; limits follow docs 12.6.
"""

from __future__ import annotations

import re
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

HHMM = re.compile(r"^\d{1,2}:\d{2}$")

Method = Literal["random", "greedy", "acs_a", "acs_b", "acs_ls", "acs_a+nophi", "acs_a+static",
                 "acs_ls+nophi", "acs_ls+static"]
ACS_METHODS: tuple[str, ...] = ("acs_a", "acs_b", "acs_ls", "acs_a+nophi", "acs_a+static",
                                "acs_ls+nophi", "acs_ls+static")
DayType = Literal["weekday", "weekend"]
Record = Literal["none", "summary", "full"]


def _hhmm(v: str, max_minutes: int) -> str:
    if not HHMM.match(v):
        raise ValueError(f"expected HH:MM, got {v!r}")
    hh, mm = (int(x) for x in v.split(":"))
    if mm >= 60 or hh * 60 + mm > max_minutes:
        raise ValueError(f"time out of range: {v!r}")
    return v


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid")


# ------------------------------------------------------------------ requests

class InstanceSpec(Strict):
    n: int = Field(50, ge=10, le=100, description="number of venues N")
    start: str | tuple[float, float] = Field(
        "times_square", description="start point name from /meta or [lat, lon]")
    seed: int = Field(0, ge=0, le=1_000_000, description="seed of the venue sample (D6)")

    @field_validator("start")
    @classmethod
    def _start(cls, v):
        if isinstance(v, tuple):
            lat, lon = v
            if not (40.68 <= lat <= 40.89 and -74.03 <= lon <= -73.90):
                raise ValueError("start point is outside the Manhattan bounding box")
        return v


class EventSpec(Strict):
    """Same fields as one event in a scenario YAML file (antroute/scenario/events.py)."""
    type: Literal["crowd_surge", "closure", "traffic"]
    window: tuple[str, str]
    venue: str | None = Field(None, description="Foursquare Venue ID or '@top:<Category>'")
    strength: float | None = Field(None, ge=0.0, le=1.0)
    decay_min: float | None = Field(None, gt=0.0, le=600.0)
    center: tuple[float, float] | None = None
    radius_m: float | None = Field(None, gt=0.0, le=5000.0)
    factor: float | None = Field(None, gt=1.0, le=100.0)
    announced: str | None = None

    @field_validator("window")
    @classmethod
    def _window(cls, v):
        return tuple(_hhmm(x, 48 * 60) for x in v)

    @field_validator("announced")
    @classmethod
    def _announced(cls, v):
        return None if v is None else _hhmm(v, 48 * 60)

    def to_yaml_dict(self) -> dict:
        d = self.model_dump(exclude_none=True)
        d["window"] = list(d["window"])
        if "center" in d:
            d["center"] = list(d["center"])
        return d


class ScenarioSpec(Strict):
    name: str = Field("ui", max_length=80)
    events: list[EventSpec] = Field(default_factory=list, max_length=10)


class ProblemSpec(Strict):
    persona: str | dict[str, float] = Field(
        "culture", description="persona name from /meta or weights u_c per category")
    start_time: str = Field("08:00", description="HH:MM")
    budget_min: float = Field(480, ge=60, le=720)
    day_type: DayType = "weekday"
    lam: float | None = Field(None, ge=0.0, le=1.0, description="crowd penalty; null = config")
    scenario: ScenarioSpec | None = None

    @field_validator("start_time")
    @classmethod
    def _start_time(cls, v):
        return _hhmm(v, 23 * 60 + 59)

    @field_validator("persona")
    @classmethod
    def _persona(cls, v):
        if isinstance(v, dict):
            if not v:
                raise ValueError("persona weights are empty")
            bad = {k: w for k, w in v.items() if not 0.0 <= w <= 1.0}
            if bad:
                raise ValueError(f"weights must be in [0, 1]: {bad}")
            if max(v.values()) <= 0.0:
                raise ValueError("at least one weight must be > 0")
        return v


class AcoOverride(Strict):
    """ACS parameters the user may change (docs 4.7). Missing = method default."""
    m: int | None = Field(None, ge=1, le=50)
    beta: float | None = Field(None, ge=0.0, le=10.0)
    q0: float | None = Field(None, ge=0.0, le=1.0)
    rho: float | None = Field(None, gt=0.0, le=1.0)
    psi: float | None = Field(None, ge=0.0, le=1.0)
    gamma: float | None = Field(None, ge=0.0, le=10.0)
    phi_max: float | None = Field(None, ge=0.0, le=100.0)
    dphi: float | None = Field(None, ge=0.0, le=10.0)
    theta: float | None = Field(None, ge=0.0, le=2.0)
    iterations: int | None = Field(None, ge=1, le=5000)
    local_search: bool | None = None


class SolverSpec(Strict):
    method: Method = "acs_ls"
    seed: int = Field(1, ge=0, le=1_000_000)
    override: AcoOverride = Field(default_factory=AcoOverride)
    record: Record = Field("none", description="none | summary (+ history) | full (+ frames)")


class InstanceRequest(InstanceSpec):
    include: list[str] = Field(default_factory=list, max_length=10,
                               description="Venue IDs that must be in the instance")


class SolveRequest(Strict):
    instance: InstanceSpec = Field(default_factory=InstanceSpec)
    problem: ProblemSpec = Field(default_factory=ProblemSpec)
    solver: SolverSpec = Field(default_factory=SolverSpec)


class DayRequest(SolveRequest):
    """The whole day with replanning at every announcement (/day)."""
    warm: bool = Field(True, description="warm start of replanning (pheromone of the last plan)")
    replan_iterations: int = Field(50, ge=1, le=500)


class ScenarioParseRequest(Strict):
    text: str = Field(max_length=100_000, description="scenario YAML")


class CompareRequest(Strict):
    """The same day solved by several methods (and seeds)."""
    instance: InstanceSpec = Field(default_factory=InstanceSpec)
    problem: ProblemSpec = Field(default_factory=ProblemSpec)
    methods: list[Method] = Field(min_length=1, max_length=4)
    seeds: int = Field(1, ge=1, le=5, description="runs per method (seeds seed, seed+1, ...)")
    seed: int = Field(1, ge=0, le=1_000_000)
    override: AcoOverride = Field(default_factory=AcoOverride, description="for the ACS methods")

    @field_validator("methods")
    @classmethod
    def _unique(cls, v):
        if len(set(v)) != len(v):
            raise ValueError("methods must be different")
        return v


class ExactRequest(SolveRequest):
    """CP-SAT job: exact solution of the morning plan, compared with ACS-LS (``solver`` seed)."""
    time_limit_s: float = Field(120, ge=10, le=300)


class ExplainRequest(SolveRequest):
    """One decision of an ant in iteration ``iteration`` of the run given by ``solver``."""
    iteration: int = Field(ge=1, le=5000, description="iteration k (state at its start)")
    prefix: list[int] = Field(default_factory=list, max_length=100,
                              description="venues the ant has already visited, in order")
    next: int | None = Field(None, description="the venue the route took next (marked)")


# ------------------------------------------------------------------ responses

class Venue(BaseModel):
    node: int
    venue_id: str
    label: str
    category: str
    lat: float
    lon: float
    w: float
    checkins: int
    stay_min: float


class StartPoint(BaseModel):
    name: str
    lat: float
    lon: float


class InstanceResponse(BaseModel):
    instance_id: str
    n: int
    seed: int
    start: StartPoint
    venues: list[Venue]


class Visit(BaseModel):
    node: int
    venue_id: str
    label: str
    category: str
    lat: float
    lon: float
    arrival: float = Field(description="minutes from midnight")
    depart: float
    arrival_hhmm: str
    crowd: float
    profit: float
    issue: str | None = Field(None, description="'closed': the venue is closed during the stay")


class RouteSummary(BaseModel):
    profit: float = Field(description="profit on the ground truth (all events)")
    planner_profit: float = Field(description="profit on the problem the planner saw")
    feasible: bool
    violation: str
    n_visits: int
    avg_crowd: float
    peak_visits: int = Field(description="visits with crowd > theta")
    budget_used: float
    end_time: float
    end_hhmm: str
    time_s: float
    iterations: int
    events_unknown_to_planner: int


class LocalSearchStep(BaseModel):
    before: list[int]
    after: list[int]


class TraceFrame(BaseModel):
    it: int
    best_profit: float
    best_route: list[int]
    improved: bool
    ants: list[list[int]]
    ant_profits: list[float]
    ls: LocalSearchStep | None = None
    edges: list[tuple[int, int, float]] = Field(description="[i, j, tau / tau_max]")
    tau_max: float
    phi_ants: list[tuple[int, int, float]] = Field(description="[node, bin, value]")


class Trace(BaseModel):
    iterations_total: int
    tau0: float
    bin_minutes: float
    phi_event: list[tuple[int, int, float]]
    history: list[float]
    frames: list[TraceFrame]


class SolveResponse(BaseModel):
    instance_id: str
    method: str
    seed: int
    start: StartPoint
    visits: list[Visit]
    summary: RouteSummary
    params: dict[str, float | int | bool | str] = Field(description="effective ACS parameters")
    history: list[float] | None = None
    trace: Trace | None = None


class ExplainCandidate(BaseModel):
    node: int
    label: str
    category: str
    arrival: float
    travel: float
    stay: float
    crowd: float
    profit: float = Field(description="S_j at the arrival time")
    eta: float = Field(description="profit per minute S_j / (t_ij + s_j)")
    tau: float
    tau_rel: float = Field(description="tau / tau0")
    phi: float
    phi_bin: int
    weight: float = Field(description="tau * eta^beta * (1 + phi)^-gamma")
    p_random: float = Field(description="probability in the proportional (random) rule")
    p_total: float = Field(description="(1 - q0) * p_random + q0 * [largest weight]")
    greedy_pick: bool = Field(description="largest weight: taken with probability q0")
    chosen: bool = Field(description="the route took this venue next")


class ExplainResponse(BaseModel):
    iteration: int
    step: int = Field(description="1-based number of the decision (= len(prefix) + 1)")
    current_node: int
    current_label: str
    current_time: float
    current_hhmm: str
    q0: float
    beta: float
    gamma: float
    tau0: float
    total_weight: float
    ends_route: bool = Field(description="no candidate: the ant walks back to the start")
    candidates: list[ExplainCandidate]


class ScenarioParseResponse(BaseModel):
    name: str
    day_type: str
    events: list[EventSpec]


class DayEvent(BaseModel):
    index: int
    type: str
    window_start: float
    window_end: float
    announced: float | None = Field(description="null = known at the start of the day")
    strength: float
    decay_min: float
    factor: float
    radius_m: float
    node: int | None
    venue_id: str | None
    label: str | None
    lat: float | None = Field(description="venue position or the centre of a traffic area")
    lon: float | None


class DayPlan(BaseModel):
    t: float
    t_hhmm: str
    kind: Literal["morning", "replan", "skipped"]
    committed: list[int] = Field(description="venues reached before this plan, kept")
    route: list[int] = Field(description="committed + new part")
    new_route: list[int]
    start_node: int | None
    start_time: float | None
    known_events: int
    planner_profit: float | None
    time_s: float
    iterations: int
    trace: Trace | None = None


class DayRoute(BaseModel):
    visits: list[Visit]
    summary: RouteSummary


class CrowdTimeline(BaseModel):
    t0: float
    step: float
    values: list[list[float]] = Field(description="values[node - 1][k] = C at t0 + k * step")


class DayResponse(BaseModel):
    instance_id: str
    method: str
    seed: int
    warm: bool
    replan_iterations: int
    start: StartPoint
    start_time: float
    deadline: float
    events: list[DayEvent]
    plans: list[DayPlan]
    final: DayRoute = Field(description="the day as lived, with replanning (ground truth)")
    fixed: DayRoute = Field(description="plan without event knowledge, followed unchanged")
    baseline: DayRoute = Field(description="the same plan in a day without events")
    event_cost: float = Field(description="baseline - final profit")
    fixed_cost: float = Field(description="baseline - fixed profit")
    crowd: CrowdTimeline
    params: dict[str, float | int | bool | str]


class CompareResult(BaseModel):
    method: str
    runs: int
    profit_mean: float
    profit_min: float
    profit_max: float
    gap_pct: float = Field(description="gap of the mean profit to the best method [%]")
    avg_crowd: float
    peak_visits: float
    n_visits: float
    time_s: float
    feasible_share: float
    visits: list[Visit] = Field(description="route of the first seed")
    summary: RouteSummary


class CompareResponse(BaseModel):
    instance_id: str
    start: StartPoint
    seeds: int
    best_profit: float
    best_known: float
    results: list[CompareResult]


class ExactResult(BaseModel):
    instance_id: str
    cpsat_status: str = Field(description="OPTIMAL = proven optimum, FEASIBLE = best found in time")
    objective: float
    bound: float = Field(description="upper bound of the optimum (discrete CP-SAT model)")
    feasible_continuous: bool
    cpsat_profit: float = Field(description="CP-SAT route re-scored by evaluate.py (planner problem)")
    acs_profit: float
    gap_pct: float = Field(description="ACS-LS gap to the better of the two routes [%]")
    bound_gap_pct: float = Field(description="ACS-LS gap to the upper bound [%]")
    cpsat_time_s: float
    acs_time_s: float
    cpsat: DayRoute
    acs: DayRoute
    total_s: float


class JobStatus(BaseModel):
    job_id: str
    kind: str
    status: Literal["queued", "running", "done", "failed", "cancelled"]
    time_limit_s: float
    queued_s: float
    elapsed_s: float | None = None
    queue_position: int | None = None
    error: str | None = None
    result: ExactResult | None = None


class Category(BaseModel):
    name: str
    stay_min: float
    max_per_route: int


class Limits(BaseModel):
    n: tuple[int, int] = (10, 100)
    budget_min: tuple[int, int] = (60, 720)
    iterations: tuple[int, int] = (1, 5000)
    m: tuple[int, int] = (1, 50)
    events: int = 10


class MetaResponse(BaseModel):
    categories: list[Category]
    personas: dict[str, dict[str, float]]
    start_points: dict[str, tuple[float, float]]
    day_types: list[str]
    profiles: dict[str, dict[str, list[float]]] = Field(
        description="day type -> category -> 24 hourly values P_c(h); P_c(h) belongs to h:30")
    closed_threshold: float
    methods: list[str]
    defaults: dict[str, float | int | bool | str]
    limits: Limits
    manhattan: dict | None = Field(None, description="GeoJSON of Manhattan")
    bundle: dict | None = None


class Health(BaseModel):
    status: str
    data: bool
    workers: int
    bundle: dict | None = None
