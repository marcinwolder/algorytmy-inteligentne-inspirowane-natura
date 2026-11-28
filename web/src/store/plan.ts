import { create } from "zustand";
import type {
  AcoOverride,
  InstanceSpec,
  ProblemSpec,
  SolveRequest,
  SolverSpec,
} from "../api/types";

// Settings of the day (left panel) and UI selection. Results live in TanStack Query.

export interface PlanState {
  instance: InstanceSpec;
  problem: ProblemSpec;
  solver: SolverSpec;
  pickingStart: boolean; // the next map click sets a custom start point
  selectedNode: number | null; // venue selected on the map, timeline or table

  setInstance: (patch: Partial<InstanceSpec>) => void;
  setProblem: (patch: Partial<ProblemSpec>) => void;
  setSolver: (patch: Partial<SolverSpec>) => void;
  setOverride: (patch: AcoOverride) => void;
  setPickingStart: (on: boolean) => void;
  select: (node: number | null) => void;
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
  solver: { method: "acs_ls", seed: 1, override: {}, record: "none" } as SolverSpec,
};

export const usePlan = create<PlanState>((set) => ({
  ...structuredClone(DEFAULTS),
  pickingStart: false,
  selectedNode: null,

  setInstance: (patch) => set((s) => ({ instance: { ...s.instance, ...patch }, selectedNode: null })),
  setProblem: (patch) => set((s) => ({ problem: { ...s.problem, ...patch } })),
  setSolver: (patch) => set((s) => ({ solver: { ...s.solver, ...patch } })),
  setOverride: (patch) =>
    set((s) => ({ solver: { ...s.solver, override: cleanOverride({ ...s.solver.override, ...patch }) } })),
  setPickingStart: (on) => set({ pickingStart: on }),
  select: (node) => set({ selectedNode: node }),
  reset: () => set({ ...structuredClone(DEFAULTS), pickingStart: false, selectedNode: null }),
}));

/** Drop empty override fields (empty input = method default). */
export function cleanOverride(o: AcoOverride): AcoOverride {
  return Object.fromEntries(
    Object.entries(o).filter(([, v]) => v !== undefined && v !== null && !Number.isNaN(v)),
  ) as AcoOverride;
}

/** The request for /solve built from the current settings. */
export function solveRequest(s: Pick<PlanState, "instance" | "problem" | "solver">): SolveRequest {
  return {
    instance: s.instance,
    problem: s.problem,
    solver: { ...s.solver, override: cleanOverride(s.solver.override) },
  };
}
