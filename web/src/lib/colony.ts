// Helpers of the Colony view (docs/12-ui.md 12.5, 12.7). Pure functions: tested in colony.test.ts.

import type { InstanceResponse, Trace, TraceFrame } from "../api/types";

export type Pos = [number, number]; // [lon, lat]
export type RGBA = [number, number, number, number];

/** node -> [lon, lat]; node 0 is the start point. */
export function nodePositions(inst: InstanceResponse): Map<number, Pos> {
  const m = new Map<number, Pos>([[0, [inst.start.lon, inst.start.lat]]]);
  for (const v of inst.venues) m.set(v.node, [v.lon, v.lat]);
  return m;
}

/** Path from ``startNode`` through the route back to the start point 0 (nodes without a position
 * are skipped). Replanning starts at the last visited venue, so ``startNode`` may be a venue. */
export function routePath(route: number[], positions: Map<number, Pos>, startNode = 0): Pos[] {
  return [startNode, ...route, 0].map((n) => positions.get(n)).filter((p): p is Pos => p !== undefined);
}

/** Antipheromone bins (of ``binMin`` minutes) that overlap the day [start, end). */
export function dayBins(start: number, end: number, binMin: number): number[] {
  const first = Math.floor(start / binMin);
  const last = Math.floor((end - 1e-9) / binMin);
  const out: number[] = [];
  for (let b = first; b <= last; b++) out.push(b);
  return out;
}

export type PhiGrid = Map<number, Map<number, number>>; // node -> bin -> phi

/** phi = phi from events (constant) + phi from ants (this frame). */
export function phiGrid(trace: Trace, frame: TraceFrame): PhiGrid {
  const g: PhiGrid = new Map();
  const add = ([node, bin, v]: [number, number, number]) => {
    const row = g.get(node) ?? new Map<number, number>();
    row.set(bin, (row.get(bin) ?? 0) + v);
    g.set(node, row);
  };
  trace.phi_event.forEach(add);
  frame.phi_ants.forEach(add);
  return g;
}

export function phiAt(g: PhiGrid, node: number, bin: number): number {
  return g.get(node)?.get(bin) ?? 0;
}

export function phiMax(g: PhiGrid, bins?: number[]): number {
  let m = 0;
  for (const row of g.values()) {
    for (const [b, v] of row) if (!bins || bins.includes(b)) m = Math.max(m, v);
  }
  return m;
}

/** Nodes with any phi in ``bins``, strongest first. */
export function phiNodes(g: PhiGrid, bins: number[], limit = 20): number[] {
  return [...g.entries()]
    .map(([node, row]) => [node, Math.max(0, ...bins.map((b) => row.get(b) ?? 0))] as const)
    .filter(([, v]) => v > 0)
    .sort((a, b) => b[1] - a[1] || a[0] - b[0])
    .slice(0, limit)
    .map(([node]) => node);
}

/** 0 -> transparent white, vmax -> purple. */
export function purple(v: number, vmax: number): RGBA {
  const t = vmax > 0 ? Math.min(1, Math.max(0, v / vmax)) : 0;
  return [Math.round(255 - 129 * t), Math.round(255 - 221 * t), Math.round(255 - 21 * t), Math.round(40 + 215 * t)];
}

/** Index of the next frame with an improvement after ``idx`` (or the last frame). */
export function nextImproved(frames: TraceFrame[], idx: number): number {
  for (let i = idx + 1; i < frames.length; i++) if (frames[i].improved) return i;
  return frames.length - 1;
}

/** Index of the frame with iteration <= it (the last such frame). */
export function frameAtIteration(frames: TraceFrame[], it: number): number {
  let lo = 0;
  for (let i = 0; i < frames.length; i++) if (frames[i].it <= it) lo = i;
  return lo;
}

/** At most ``max`` points of the convergence curve; always keeps the last one. */
export function downsample(history: number[], max = 800): { it: number; p: number }[] {
  const step = Math.max(1, Math.ceil(history.length / max));
  const out: { it: number; p: number }[] = [];
  for (let i = 0; i < history.length; i += step) out.push({ it: i + 1, p: history[i] });
  if (history.length && out[out.length - 1].it !== history.length) {
    out.push({ it: history.length, p: history[history.length - 1] });
  }
  return out;
}
