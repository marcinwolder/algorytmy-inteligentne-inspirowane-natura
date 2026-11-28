// Formatting and colours shared by the views. Pure functions: tested in format.test.ts.

export type RGB = [number, number, number];

/** Minutes from midnight -> "HH:MM" (hours above 24 wrap to the next day). */
export function hhmm(minutes: number): string {
  const m = Math.round(minutes);
  const h = Math.floor(m / 60) % 24;
  const mm = ((m % 60) + 60) % 60;
  return `${String(h).padStart(2, "0")}:${String(mm).padStart(2, "0")}`;
}

/** Minutes -> "HH:MM" without wrapping at 24 h (event windows may end after midnight). */
export function clock(minutes: number): string {
  const m = Math.round(minutes);
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
}

/** "H:MM" or "HH:MM" -> "HH:MM". */
export function padHhmm(value: string): string {
  const [h, m] = value.split(":");
  return `${h.padStart(2, "0")}:${(m ?? "00").padStart(2, "0")}`;
}

/** "HH:MM" -> minutes from midnight. */
export function parseHhmm(value: string): number {
  const [h, m] = value.split(":").map(Number);
  return h * 60 + m;
}

/** Duration in minutes -> "2 h 15 min" / "45 min". */
export function duration(minutes: number): string {
  const m = Math.round(minutes);
  const h = Math.floor(m / 60);
  const r = m % 60;
  if (h === 0) return `${r} min`;
  return r === 0 ? `${h} h` : `${h} h ${r} min`;
}

export function pct(x: number, digits = 0): string {
  return `${(x * 100).toFixed(digits)}%`;
}

export function num(x: number, digits = 3): string {
  return x.toFixed(digits).replace(".", ",");
}

const GREEN: RGB = [22, 163, 74];
const YELLOW: RGB = [234, 179, 8];
const RED: RGB = [220, 38, 38];

function mix(a: RGB, b: RGB, t: number): RGB {
  return [0, 1, 2].map((i) => Math.round(a[i] + (b[i] - a[i]) * t)) as RGB;
}

/** Crowd C in [0, 1] (clamped) -> green -> yellow -> red. */
export function crowdColor(crowd: number): RGB {
  const c = Math.min(1, Math.max(0, Number.isFinite(crowd) ? crowd : 0));
  return c <= 0.5 ? mix(GREEN, YELLOW, c / 0.5) : mix(YELLOW, RED, (c - 0.5) / 0.5);
}

export function rgbCss([r, g, b]: RGB, alpha = 1): string {
  return alpha === 1 ? `rgb(${r}, ${g}, ${b})` : `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

/** Text colour that is readable on the given background. */
export function textOn([r, g, b]: RGB): string {
  return 0.299 * r + 0.587 * g + 0.114 * b > 150 ? "#1c1917" : "#ffffff";
}
