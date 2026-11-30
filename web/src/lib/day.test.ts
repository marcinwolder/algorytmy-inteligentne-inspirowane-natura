import { describe, expect, it } from "vitest";
import type { CrowdTimeline, DayEvent, DayPlan, EventSpec, Visit } from "../api/types";
import { routePath } from "./colony";
import {
  activePlan,
  crossedAnnouncement,
  crowdAt,
  eventActive,
  eventsAnnouncedAt,
  eventVisible,
  userAt,
} from "./day";
import { clock, padHhmm } from "./format";
import { eventVenueIds, newEvent, scenarioToYaml } from "./scenario";

const visit = (node: number, lon: number, lat: number, arrival: number, depart: number) =>
  ({ node, lon, lat, arrival, depart }) as Visit;

describe("day", () => {
  const start: [number, number] = [0, 0];
  const visits = [visit(1, 10, 0, 100, 160), visit(2, 10, 10, 200, 230)];

  it("userAt walks, stays and returns", () => {
    expect(userAt(visits, start, 60, 300, 50)).toEqual({ pos: [0, 0], phase: "start", node: null });
    expect(userAt(visits, start, 60, 300, 80)).toEqual({ pos: [5, 0], phase: "walk", node: 1 });
    expect(userAt(visits, start, 60, 300, 120)).toEqual({ pos: [10, 0], phase: "stay", node: 1 });
    expect(userAt(visits, start, 60, 300, 180)).toEqual({ pos: [10, 5], phase: "walk", node: 2 });
    expect(userAt(visits, start, 60, 300, 265).phase).toBe("walk");
    expect(userAt(visits, start, 60, 300, 400)).toEqual({ pos: [0, 0], phase: "back", node: null });
  });

  it("crowdAt interpolates and clamps", () => {
    const c: CrowdTimeline = { t0: 600, step: 10, values: [[0, 1, 0.5]] };
    expect(crowdAt(c, 1, 600)).toBe(0);
    expect(crowdAt(c, 1, 605)).toBe(0.5);
    expect(crowdAt(c, 1, 615)).toBe(0.75);
    expect(crowdAt(c, 1, 999)).toBe(0.5);
    expect(crowdAt(c, 2, 600)).toBe(0);
  });

  it("plans and announcements", () => {
    const plans = [
      { t: 540, kind: "morning" },
      { t: 660, kind: "replan" },
      { t: 900, kind: "skipped" },
    ] as DayPlan[];
    expect(activePlan(plans, 600)).toBe(0);
    expect(activePlan(plans, 660)).toBe(1);
    expect(activePlan(plans, 950)).toBe(1); // a skipped announcement does not change the plan
    expect(crossedAnnouncement(plans, 600, 700)).toBe(660);
    expect(crossedAnnouncement(plans, 660, 700)).toBeNull();
  });

  it("event visibility", () => {
    const e = { announced: 660, window_start: 600, window_end: 780 } as DayEvent;
    expect(eventVisible(e, 600, false)).toBe(false);
    expect(eventVisible(e, 600, true)).toBe(true);
    expect(eventVisible(e, 660, false)).toBe(true);
    expect(eventVisible({ ...e, announced: null }, 0, false)).toBe(true);
    expect(eventActive(e, 700)).toBe(true);
    expect(eventActive(e, 800)).toBe(false);
    expect(eventsAnnouncedAt([e, { ...e, announced: null }], 660)).toEqual([e]);
  });

  it("routePath from a venue (replanning)", () => {
    const p = new Map<number, [number, number]>([
      [0, [0, 0]],
      [3, [3, 3]],
      [4, [4, 4]],
    ]);
    expect(routePath([4], p, 3)).toEqual([
      [3, 3],
      [4, 4],
      [0, 0],
    ]);
  });
});

describe("scenario", () => {
  it("clock and padHhmm", () => {
    expect(clock(1500)).toBe("25:00");
    expect(padHhmm("9:5")).toBe("09:05");
    expect(padHhmm("12:30")).toBe("12:30");
  });

  it("newEvent defaults", () => {
    const e = newEvent("closure", "08:00", { venue: "abc" });
    expect(e).toEqual({ type: "closure", window: ["08:00", "11:00"], venue: "abc", announced: null });
    expect(newEvent("traffic", "22:00", { center: [1, 2] }).window).toEqual(["22:00", "25:00"]);
  });

  it("YAML export and venue ids", () => {
    const events: EventSpec[] = [
      { type: "closure", venue: "v1", window: ["10:00", "12:00"], announced: "09:30" },
      { type: "traffic", center: [40.75, -73.98], radius_m: 300, window: ["12:00", "15:00"], factor: 2 },
      { type: "crowd_surge", venue: "@top:Museum", window: ["10:00", "13:00"], strength: 1 },
    ];
    const y = scenarioToYaml("test", "weekday", events);
    expect(y).toContain('  - type: "closure"\n    venue: "v1"\n    window: ["10:00","12:00"]\n    announced: "09:30"');
    expect(y).toContain("    center: [40.75,-73.98]");
    expect(scenarioToYaml("x", "weekday", [])).toContain("events: []");
    expect(eventVenueIds([...events, events[0]])).toEqual(["v1"]);
  });
});
