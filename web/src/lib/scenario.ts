// Scenario events in the UI: defaults, labels, YAML export (docs/12-ui.md 12.5).
// YAML is a superset of JSON, so values are written as JSON scalars: always valid YAML, and the
// server (yaml.safe_load + parse_event) reads the file the same way as the experiment files.

import type { EventSpec } from "../api/types";
import { clock, parseHhmm } from "./format";

export type EventType = EventSpec["type"];

export const EVENT_LABELS: Record<EventType, string> = {
  crowd_surge: "Skok tłoku",
  closure: "Zamknięcie",
  traffic: "Utrudnienie w ruchu",
};

/** A new event: window from ``startTime`` for 3 h, known from the morning. */
export function newEvent(
  type: EventType,
  startTime: string,
  where: { venue?: string; center?: [number, number] },
): EventSpec {
  const t = parseHhmm(startTime);
  const window: [string, string] = [clock(t), clock(t + 180)];
  if (type === "traffic") {
    return { type, window, center: where.center ?? null, radius_m: 300, factor: 3, announced: null };
  }
  if (type === "crowd_surge") {
    return { type, window, venue: where.venue ?? null, strength: 1, decay_min: 60, announced: null };
  }
  return { type, window, venue: where.venue ?? null, announced: null };
}

const KEYS: (keyof EventSpec)[] = [
  "type",
  "venue",
  "center",
  "radius_m",
  "window",
  "strength",
  "decay_min",
  "factor",
  "announced",
];

export function scenarioToYaml(name: string, dayType: string, events: EventSpec[]): string {
  const lines = [
    "# AntRoute scenario (UI export). Format: antroute/scenario/events.py",
    `name: ${JSON.stringify(name)}`,
    `day_type: ${JSON.stringify(dayType)}`,
    events.length ? "events:" : "events: []",
  ];
  for (const e of events) {
    const fields = KEYS.filter((k) => e[k] !== undefined && e[k] !== null);
    fields.forEach((k, i) => lines.push(`${i === 0 ? "  - " : "    "}${k}: ${JSON.stringify(e[k])}`));
  }
  return lines.join("\n") + "\n";
}

/** Venue IDs referenced by the events (they must be in the instance, ``include``). */
export function eventVenueIds(events: EventSpec[]): string[] {
  return [...new Set(events.map((e) => e.venue).filter((v): v is string => !!v && !v.startsWith("@")))].sort();
}
