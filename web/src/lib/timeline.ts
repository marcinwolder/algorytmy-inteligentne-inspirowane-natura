// Geometry of the route timeline (Gantt chart). Pure functions: tested in format.test.ts.

import type { Visit } from "../api/types";

export interface Scale {
  t0: number;
  t1: number;
  x: (t: number) => number;
}

/** Linear time scale from [t0, t1] (minutes) to [left, right] (pixels). */
export function timeScale(t0: number, t1: number, left: number, right: number): Scale {
  const span = Math.max(t1 - t0, 1);
  return { t0, t1, x: (t: number) => left + ((t - t0) / span) * (right - left) };
}

/** Tick times: full hours, every ``step`` hours so that there are at most ``maxTicks``. */
export function hourTicks(t0: number, t1: number, maxTicks = 13): number[] {
  const hours = (t1 - t0) / 60;
  const step = [1, 2, 3, 4, 6].find((s) => hours / s <= maxTicks) ?? 6;
  const first = Math.ceil(t0 / 60 / step) * step * 60;
  const ticks: number[] = [];
  for (let t = first; t <= t1 + 1e-9; t += step * 60) ticks.push(t);
  return ticks;
}

export interface Walk {
  from: number;
  to: number;
}

/** Walking segments: start -> first visit, between visits, last visit -> return. */
export function walks(start: number, visits: Visit[], end: number): Walk[] {
  const out: Walk[] = [];
  let t = start;
  for (const v of visits) {
    if (v.arrival > t + 1e-6) out.push({ from: t, to: v.arrival });
    t = v.depart;
  }
  if (end > t + 1e-6) out.push({ from: t, to: end });
  return out;
}
