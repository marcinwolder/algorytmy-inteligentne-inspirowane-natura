import { create } from "zustand";
import type {
  AcoOverride,
  DayRequest,
  EventSpec,
  InstanceSpec,
  ProblemSpec,
  SolveRequest,
  SolverSpec,
} from "../api/types";
import type { EventType } from "../lib/scenario";

// Settings of the day (left panel), the scenario events and UI selection.
// Results live in TanStack Query / component state.

export interface DayOptions {
  warm: boolean;
  replan_iterations: number;
}

export interface PlanState {
  instance: InstanceSpec;
  problem: ProblemSpec; // without the scenario: events are kept in ``events``
  solver: SolverSpec;
  events: EventSpec[];
  scenarioName: string;
  day: DayOptions;
  pickingStart: boolean; // the next map click sets a custom start point
  placing: EventType | null; // the next map click adds an event of this type
  selectedNode: number | null; // venue selected on the map, timeline or table
  selectedEvent: number | null; // event open in the editor

  setInstance: (patch: Partial<InstanceSpec>) => void;
  setProblem: (patch: Partial<ProblemSpec>) => void;
  setSolver: (patch: Partial<SolverSpec>) => void;
  setOverride: (patch: AcoOverride) => void;
  setDay: (patch: Partial<DayOptions>) => void;
  setPickingStart: (on: boolean) => void;
  setPlacing: (type: EventType | null) => void;
  select: (node: number | null) => void;
  addEvent: (e: EventSpec) => void;
  updateEvent: (i: number, patch: Partial<EventSpec>) => void;
  removeEvent: (i: number) => void;
  selectEvent: (i: number | null) => void;
  setScenario: (name: string, events: EventSpec[]) => void;
  reset: () => void;
}

const DEFAULTS = {
  instance: { n: 50, start: "times_square", seed: 0 } as InstanceSpec,
  problem: {
    persona: "culture",
    start_time: "08:00",
    budget_min: 480,
    day_type: "weekday",
    lam: null,
  } as ProblemSpec,
  // "full": one run feeds both the Plan and the Colony view (snapshots ~50 KB gzip)
  solver: { method: "acs_ls", seed: 1, override: {}, record: "full" } as SolverSpec,
  events: [] as EventSpec[],
  scenarioName: "scenariusz",
  day: { warm: true, replan_iterations: 50 } as DayOptions,
};

const IDLE = { pickingStart: false, placing: null, selectedNode: null, selectedEvent: null };

export const usePlan = create<PlanState>((set) => ({
  ...structuredClone(DEFAULTS),
  ...IDLE,

  setInstance: (patch) => set((s) => ({ instance: { ...s.instance, ...patch }, selectedNode: null })),
  setProblem: (patch) => set((s) => ({ problem: { ...s.problem, ...patch } })),
  setSolver: (patch) => set((s) => ({ solver: { ...s.solver, ...patch } })),
  setOverride: (patch) =>
    set((s) => ({ solver: { ...s.solver, override: cleanOverride({ ...s.solver.override, ...patch }) } })),
  setDay: (patch) => set((s) => ({ day: { ...s.day, ...patch } })),
  setPickingStart: (on) => set({ pickingStart: on, placing: null }),
  setPlacing: (type) => set({ placing: type, pickingStart: false }),
  select: (node) => set({ selectedNode: node }),
  addEvent: (e) => set((s) => ({ events: [...s.events, e], selectedEvent: s.events.length, placing: null })),
  updateEvent: (i, patch) =>
    set((s) => ({ events: s.events.map((e, k) => (k === i ? { ...e, ...patch } : e)) })),
  removeEvent: (i) =>
    set((s) => ({
      events: s.events.filter((_, k) => k !== i),
      selectedEvent: s.selectedEvent === i ? null : s.selectedEvent !== null && s.selectedEvent > i ? s.selectedEvent - 1 : s.selectedEvent,
    })),
  selectEvent: (i) => set({ selectedEvent: i }),
  setScenario: (name, events) => set({ scenarioName: name, events, selectedEvent: null }),
  reset: () => set({ ...structuredClone(DEFAULTS), ...IDLE }),
}));

/** Drop empty override fields (empty input = method default). */
export function cleanOverride(o: AcoOverride): AcoOverride {
  return Object.fromEntries(
    Object.entries(o).filter(([, v]) => v !== undefined && v !== null && !Number.isNaN(v)),
  ) as AcoOverride;
}

/** The request for /solve built from the current settings. */
export function solveRequest(
  s: Pick<PlanState, "instance" | "problem" | "solver" | "events" | "scenarioName">,
): SolveRequest {
  return {
    instance: s.instance,
    problem: {
      ...s.problem,
      scenario: s.events.length ? { name: s.scenarioName, events: s.events.map(cleanEvent) } : null,
    },
    solver: { ...s.solver, override: cleanOverride(s.solver.override) },
  };
}

export function dayRequest(s: Parameters<typeof solveRequest>[0] & Pick<PlanState, "day">): DayRequest {
  return { ...solveRequest(s), ...s.day };
}

/** Only the fields of the event type (the API forbids empty extras like ``center: null``). */
function cleanEvent(e: EventSpec): EventSpec {
  return Object.fromEntries(Object.entries(e).filter(([, v]) => v !== undefined && v !== null)) as EventSpec;
}
