import { describe, expect, it } from "vitest";
import type { InstanceResponse, Trace, TraceFrame } from "../api/types";
import {
  dayBins,
  downsample,
  frameAtIteration,
  nextImproved,
  nodePositions,
  phiAt,
  phiGrid,
  phiMax,
  phiNodes,
  purple,
  routePath,
} from "./colony";

const frame = (it: number, improved = false, phi_ants: [number, number, number][] = []) =>
  ({ it, improved, phi_ants }) as TraceFrame;

describe("colony", () => {
  it("positions and closed route path", () => {
    const inst = {
      start: { name: "x", lat: 1, lon: 2 },
      venues: [
        { node: 1, lat: 3, lon: 4 },
        { node: 2, lat: 5, lon: 6 },
      ],
    } as InstanceResponse;
    const p = nodePositions(inst);
    expect(routePath([2, 1], p)).toEqual([
      [2, 1],
      [6, 5],
      [4, 3],
      [2, 1],
    ]);
    expect(routePath([9], p)).toEqual([
      [2, 1],
      [2, 1],
    ]);
  });

  it("dayBins", () => {
    expect(dayBins(480, 600, 30)).toEqual([16, 17, 18, 19]);
    expect(dayBins(490, 541, 30)).toEqual([16, 17, 18]);
  });

  it("phiGrid adds events and ants", () => {
    const trace = { phi_event: [[3, 20, 5]] } as unknown as Trace;
    const g = phiGrid(trace, frame(1, false, [[3, 20, 0.5], [4, 21, 1]]));
    expect(phiAt(g, 3, 20)).toBe(5.5);
    expect(phiAt(g, 4, 21)).toBe(1);
    expect(phiAt(g, 4, 20)).toBe(0);
    expect(phiMax(g)).toBe(5.5);
    expect(phiMax(g, [21])).toBe(1);
    expect(phiNodes(g, [20, 21])).toEqual([3, 4]);
    expect(phiNodes(g, [22])).toEqual([]);
  });

  it("purple scale", () => {
    expect(purple(0, 5)).toEqual([255, 255, 255, 40]);
    expect(purple(5, 5)).toEqual([126, 34, 234, 255]);
    expect(purple(9, 5)).toEqual(purple(5, 5));
    expect(purple(1, 0)).toEqual(purple(0, 5));
  });

  it("frame navigation", () => {
    const fr = [frame(1, true), frame(2), frame(3, true), frame(10), frame(20)];
    expect(nextImproved(fr, 0)).toBe(2);
    expect(nextImproved(fr, 2)).toBe(4);
    expect(frameAtIteration(fr, 15)).toBe(3);
    expect(frameAtIteration(fr, 1)).toBe(0);
  });

  it("downsample keeps the last point", () => {
    const h = Array.from({ length: 2001 }, (_, i) => i);
    const d = downsample(h, 800);
    expect(d.length).toBeLessThanOrEqual(802);
    expect(d[0]).toEqual({ it: 1, p: 0 });
    expect(d[d.length - 1]).toEqual({ it: 2001, p: 2000 });
    expect(downsample([1, 2, 3])).toEqual([
      { it: 1, p: 1 },
      { it: 2, p: 2 },
      { it: 3, p: 3 },
    ]);
  });
});
