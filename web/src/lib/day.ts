// Helpers of the Day view (docs/12-ui.md 12.5). Pure functions: tested in day.test.ts.

import type { CrowdTimeline, DayEvent, DayPlan, Visit } from "../api/types";
import type { Pos } from "./colony";

export interface UserState {
  pos: Pos;
  /** "start" before leaving, "walk" towards ``node``, "stay" at ``node``, "back" at the start */
  phase: "start" | "walk" | "stay" | "back";
  node: number | null;
}

/** Where the user is at time ``t`` on the lived route (ground-truth timing of the visits). */
export function userAt(visits: Visit[], start: Pos, t0: number, endTime: number, t: number): UserState {
  if (t <= t0 || visits.length === 0) return { pos: start, phase: t >= endTime && visits.length ? "back" : "start", node: null };
  let prevPos = start;
  let prevTime = t0;
  for (const v of visits) {
    const p: Pos = [v.lon, v.lat];
    if (t < v.arrival) return { pos: lerp(prevPos, p, frac(prevTime, v.arrival, t)), phase: "walk", node: v.node };
    if (t <= v.depart) return { pos: p, phase: "stay", node: v.node };
    prevPos = p;
    prevTime = v.depart;
  }
  if (t < endTime) return { pos: lerp(prevPos, start, frac(prevTime, endTime, t)), phase: "walk", node: 0 };
  return { pos: start, phase: "back", node: null };
}

function frac(a: number, b: number, t: number): number {
  return b > a ? Math.min(1, Math.max(0, (t - a) / (b - a))) : 1;
}

function lerp(a: Pos, b: Pos, f: number): Pos {
  return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f];
}

/** C_node(t) from the server timeline, linear between the samples. */
export function crowdAt(c: CrowdTimeline, node: number, t: number): number {
  const row = c.values[node - 1];
  if (!row || row.length === 0) return 0;
  const x = (t - c.t0) / c.step;
  if (x <= 0) return row[0];
  if (x >= row.length - 1) return row[row.length - 1];
  const i = Math.floor(x);
  return row[i] + (row[i + 1] - row[i]) * (x - i);
}

/** Index of the plan in force at time ``t`` (the last one made at or before ``t``). */
export function activePlan(plans: DayPlan[], t: number): number {
  let idx = 0;
  plans.forEach((p, i) => {
    if (p.kind !== "skipped" && p.t <= t) idx = i;
  });
  return idx;
}

/** Times of the replannings (and skipped announcements) after the morning plan, ascending. */
export function announcementTimes(plans: DayPlan[]): number[] {
  return plans.slice(1).map((p) => p.t);
}

/** The first announcement in (a, b], or null: the player stops there. */
export function crossedAnnouncement(plans: DayPlan[], a: number, b: number): number | null {
  return announcementTimes(plans).find((t) => t > a && t <= b) ?? null;
}

/** The planner knows the event at ``t`` (or it is shown anyway, ``truth``). */
export function eventVisible(e: DayEvent, t: number, truth: boolean): boolean {
  return truth || e.announced === null || e.announced <= t;
}

export function eventActive(e: DayEvent, t: number): boolean {
  return e.window_start <= t && t <= e.window_end;
}

/** Events announced exactly at ``t`` (the cause of a replanning). */
export function eventsAnnouncedAt(events: DayEvent[], t: number): DayEvent[] {
  return events.filter((e) => e.announced !== null && Math.abs(e.announced - t) < 1e-6);
}
