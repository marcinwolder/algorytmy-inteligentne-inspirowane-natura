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
