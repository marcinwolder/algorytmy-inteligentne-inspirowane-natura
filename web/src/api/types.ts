// API contract. Mirrors antroute/api/schemas.py field by field: change both files together.
// (docs/12-ui.md 12.6)

export type LatLon = [number, number];

export type Method =
  | "random"
  | "greedy"
  | "acs_a"
  | "acs_b"
  | "acs_ls"
  | "acs_a+nophi"
  | "acs_a+static"
  | "acs_ls+nophi"
  | "acs_ls+static";

export type DayType = "weekday" | "weekend";
export type RecordMode = "none" | "summary" | "full";

// ------------------------------------------------------------------ requests

export interface InstanceSpec {
  n: number;
  start: string | LatLon;
  seed: number;
}

export interface InstanceRequest extends InstanceSpec {
  include?: string[];
}

export interface EventSpec {
  type: "crowd_surge" | "closure" | "traffic";
  window: [string, string];
  venue?: string | null;
  strength?: number | null;
  decay_min?: number | null;
  center?: LatLon | null;
  radius_m?: number | null;
  factor?: number | null;
  announced?: string | null;
}

export interface ScenarioSpec {
  name?: string;
  events: EventSpec[];
}

export type Persona = string | Record<string, number>;

export interface ProblemSpec {
  persona: Persona;
  start_time: string;
  budget_min: number;
  day_type: DayType;
  lam?: number | null;
  scenario?: ScenarioSpec | null;
}

export interface AcoOverride {
  m?: number;
  beta?: number;
  q0?: number;
  rho?: number;
  psi?: number;
  gamma?: number;
  phi_max?: number;
  dphi?: number;
  theta?: number;
  iterations?: number;
  local_search?: boolean;
}

export interface SolverSpec {
  method: Method;
  seed: number;
  override: AcoOverride;
  record: RecordMode;
}

export interface SolveRequest {
  instance: InstanceSpec;
  problem: ProblemSpec;
  solver: SolverSpec;
}

export interface DayRequest extends SolveRequest {
  warm: boolean; // warm start of replanning
  replan_iterations: number;
}

export interface ScenarioParseRequest {
  text: string; // scenario YAML
}

export interface CompareRequest {
  instance: InstanceSpec;
  problem: ProblemSpec;
  methods: Method[]; // 1-4, different
  seeds: number; // runs per method, 1-5
  seed: number;
  override: AcoOverride;
}

export interface ExactRequest extends SolveRequest {
  time_limit_s: number; // 10-300
}

export interface ExplainRequest extends SolveRequest {
  iteration: number; // state at the start of this iteration
  prefix?: number[]; // venues already visited, in order
  next?: number | null; // the venue the route took next (marked as chosen)
}

// ------------------------------------------------------------------ responses

export interface Venue {
  node: number;
  venue_id: string;
  label: string;
  category: string;
  lat: number;
  lon: number;
  w: number;
  checkins: number;
  stay_min: number;
}

export interface StartPoint {
  name: string;
  lat: number;
  lon: number;
}

export interface InstanceResponse {
  instance_id: string;
  n: number;
  seed: number;
  start: StartPoint;
  venues: Venue[];
}

export interface Visit {
  node: number;
  venue_id: string;
  label: string;
  category: string;
  lat: number;
  lon: number;
  arrival: number; // minutes from midnight
  depart: number;
  arrival_hhmm: string;
  crowd: number;
  profit: number;
  issue?: string | null; // "closed": the venue is closed during the stay
}

export interface RouteSummary {
  profit: number;
  planner_profit: number;
  feasible: boolean;
  violation: string;
  n_visits: number;
  avg_crowd: number;
  peak_visits: number;
  budget_used: number;
  end_time: number;
  end_hhmm: string;
  time_s: number;
  iterations: number;
  events_unknown_to_planner: number;
}

export interface LocalSearchStep {
  before: number[];
  after: number[];
}

export interface TraceFrame {
  it: number;
  best_profit: number;
  best_route: number[];
  improved: boolean;
  ants: number[][];
  ant_profits: number[];
  ls?: LocalSearchStep | null;
  edges: [number, number, number][]; // [i, j, tau / tau_max]
  tau_max: number;
  phi_ants: [number, number, number][]; // [node, bin, value]
}

export interface Trace {
  iterations_total: number;
  tau0: number;
  bin_minutes: number;
  phi_event: [number, number, number][];
  history: number[];
  frames: TraceFrame[];
}

export interface SolveResponse {
  instance_id: string;
  method: string;
  seed: number;
  start: StartPoint;
  visits: Visit[];
  summary: RouteSummary;
  params: Record<string, number | boolean | string>;
  // absent from the JSON when null (response_model_exclude_none)
  history?: number[] | null;
  trace?: Trace | null;
}

export interface ExplainCandidate {
  node: number;
  label: string;
  category: string;
  arrival: number;
  travel: number;
  stay: number;
  crowd: number;
  profit: number; // S_j at the arrival time
  eta: number; // profit per minute
  tau: number;
  tau_rel: number; // tau / tau0
  phi: number;
  phi_bin: number;
  weight: number; // tau * eta^beta * (1 + phi)^-gamma
  p_random: number; // probability in the proportional rule
  p_total: number; // (1 - q0) * p_random + q0 * [largest weight]
  greedy_pick: boolean;
  chosen: boolean;
}

export interface ExplainResponse {
  iteration: number;
  step: number;
  current_node: number;
  current_label: string;
  current_time: number;
  current_hhmm: string;
  q0: number;
  beta: number;
  gamma: number;
  tau0: number;
  total_weight: number;
  ends_route: boolean;
  candidates: ExplainCandidate[];
}

export interface ScenarioParseResponse {
  name: string;
  day_type: string;
  events: EventSpec[];
}

export interface DayEvent {
  index: number;
  type: EventSpec["type"];
  window_start: number;
  window_end: number;
  announced: number | null; // null = known at the start of the day
  strength: number;
  decay_min: number;
  factor: number;
  radius_m: number;
  node: number | null;
  venue_id: string | null;
  label: string | null;
  lat: number | null; // venue or centre of a traffic area
  lon: number | null;
}

export interface DayPlan {
  t: number;
  t_hhmm: string;
  kind: "morning" | "replan" | "skipped";
  committed: number[]; // venues reached before this plan, kept
  route: number[]; // committed + new part
  new_route: number[];
  start_node: number | null;
  start_time: number | null;
  known_events: number;
  planner_profit: number | null;
  time_s: number;
  iterations: number;
  trace?: Trace | null;
}

export interface DayRoute {
  visits: Visit[];
  summary: RouteSummary;
}

export interface CrowdTimeline {
  t0: number;
  step: number;
  values: number[][]; // values[node - 1][k] = C at t0 + k * step
}

export interface DayResponse {
  instance_id: string;
  method: string;
  seed: number;
  warm: boolean;
  replan_iterations: number;
  start: StartPoint;
  start_time: number;
  deadline: number;
  events: DayEvent[];
  plans: DayPlan[];
  final: DayRoute; // the day as lived, with replanning
  fixed: DayRoute; // plan without event knowledge, followed unchanged
  baseline: DayRoute; // the same plan in a day without events
  event_cost: number;
  fixed_cost: number;
  crowd: CrowdTimeline;
  params: Record<string, number | boolean | string>;
}

export interface CompareResult {
  method: string;
  runs: number;
  profit_mean: number;
  profit_min: number;
  profit_max: number;
  gap_pct: number; // gap of the mean profit to the best method [%]
  avg_crowd: number;
  peak_visits: number;
  n_visits: number;
  time_s: number;
  feasible_share: number;
  visits: Visit[]; // route of the first seed
  summary: RouteSummary;
}

export interface CompareResponse {
  instance_id: string;
  start: StartPoint;
  seeds: number;
  best_profit: number;
  best_known: number;
  results: CompareResult[];
}

export interface ExactResult {
  instance_id: string;
  cpsat_status: string; // OPTIMAL = proven optimum, FEASIBLE = best found in the time limit
  objective: number;
  bound: number;
  feasible_continuous: boolean;
  cpsat_profit: number;
  acs_profit: number;
  gap_pct: number;
  bound_gap_pct: number;
  cpsat_time_s: number;
  acs_time_s: number;
  cpsat: DayRoute;
  acs: DayRoute;
  total_s: number;
}

export interface JobStatus {
  job_id: string;
  kind: string;
  status: "queued" | "running" | "done" | "failed" | "cancelled";
  time_limit_s: number;
  queued_s: number;
  elapsed_s?: number | null;
  queue_position?: number | null;
  error?: string | null;
  result?: ExactResult | null;
}

export interface Category {
  name: string;
  stay_min: number;
  max_per_route: number;
}

export interface Limits {
  n: [number, number];
  budget_min: [number, number];
  iterations: [number, number];
  m: [number, number];
  events: number;
}

export interface MetaResponse {
  categories: Category[];
  personas: Record<string, Record<string, number>>;
  start_points: Record<string, LatLon>;
  day_types: string[];
  profiles: Record<string, Record<string, number[]>>; // day type -> category -> 24 values
  closed_threshold: number;
  methods: string[];
  defaults: Record<string, number | boolean | string>;
  limits: Limits;
  manhattan?: GeoJSON | null;
  bundle?: Record<string, unknown> | null;
}

// minimal GeoJSON type (enough for the outline layer)
export interface GeoJSON {
  type: string;
  features?: unknown[];
  [key: string]: unknown;
}
