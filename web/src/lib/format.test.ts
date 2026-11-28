import { describe, expect, it } from "vitest";
import type { Visit } from "../api/types";
import { crowdColor, duration, hhmm, parseHhmm, textOn } from "./format";
import { hourTicks, timeScale, walks } from "./timeline";

describe("format", () => {
  it("hhmm and parseHhmm", () => {
    expect(hhmm(480)).toBe("08:00");
    expect(hhmm(1439.6)).toBe("00:00");
    expect(hhmm(1500)).toBe("01:00"); // next day
    expect(parseHhmm("09:30")).toBe(570);
  });

  it("duration", () => {
    expect(duration(45)).toBe("45 min");
    expect(duration(120)).toBe("2 h");
    expect(duration(135)).toBe("2 h 15 min");
  });

  it("crowdColor goes green -> yellow -> red and clamps", () => {
    expect(crowdColor(0)).toEqual([22, 163, 74]);
    expect(crowdColor(0.5)).toEqual([234, 179, 8]);
    expect(crowdColor(1)).toEqual([220, 38, 38]);
    expect(crowdColor(1.7)).toEqual(crowdColor(1));
    expect(crowdColor(-1)).toEqual(crowdColor(0));
    expect(crowdColor(Number.NaN)).toEqual(crowdColor(0));
  });

  it("textOn picks a readable colour", () => {
    expect(textOn([255, 255, 255])).toBe("#1c1917");
    expect(textOn([0, 0, 0])).toBe("#ffffff");
  });
});

describe("timeline", () => {
  it("timeScale maps linearly", () => {
    const s = timeScale(480, 960, 0, 480);
    expect(s.x(480)).toBe(0);
    expect(s.x(720)).toBe(240);
    expect(s.x(960)).toBe(480);
  });

  it("hourTicks", () => {
    expect(hourTicks(480, 720)).toEqual([480, 540, 600, 660, 720]);
    expect(hourTicks(470, 600)).toEqual([480, 540, 600]);
    expect(hourTicks(480, 1200, 6).length).toBeLessThanOrEqual(7);
  });

  it("walks fills the gaps between visits", () => {
    const v = (arrival: number, depart: number) => ({ arrival, depart }) as Visit;
    expect(walks(480, [v(500, 560), v(570, 600)], 620)).toEqual([
      { from: 480, to: 500 },
      { from: 560, to: 570 },
      { from: 600, to: 620 },
    ]);
    expect(walks(480, [], 480)).toEqual([]);
  });
});
