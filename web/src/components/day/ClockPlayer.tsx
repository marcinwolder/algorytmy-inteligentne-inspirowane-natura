import { useEffect, useRef } from "react";
import type { DayPlan } from "../../api/types";
import { announcementTimes, crossedAnnouncement } from "../../lib/day";
import { hhmm } from "../../lib/format";

interface Props {
  t: number;
  t0: number;
  t1: number;
  plans: DayPlan[];
  playing: boolean;
  speed: number; // simulated minutes per second
  onT: (t: number) => void;
  onPlaying: (p: boolean) => void;
  onSpeed: (s: number) => void;
  onAnnouncement: (t: number) => void; // the clock reached an announcement and stopped
}

const SPEEDS = [5, 15, 30, 60];
const TICK_MS = 50;

/** Clock of the simulated day; stops at every announcement (docs/12-ui.md 12.5). */
export function ClockPlayer({ t, t0, t1, plans, playing, speed, onT, onPlaying, onSpeed, onAnnouncement }: Props) {
  const tRef = useRef(t);
  tRef.current = t;

  useEffect(() => {
    if (!playing) return;
    const timer = setInterval(() => {
      const a = tRef.current;
      const b = Math.min(t1, a + (speed * TICK_MS) / 1000);
      const stop = crossedAnnouncement(plans, a, b);
      if (stop !== null) {
        onT(stop);
        onPlaying(false);
        onAnnouncement(stop);
      } else if (b >= t1) {
        onT(t1);
        onPlaying(false);
      } else onT(b);
    }, TICK_MS);
    return () => clearInterval(timer);
  }, [playing, speed, t1, plans, onT, onPlaying, onAnnouncement]);

  const btn = "rounded border border-stone-300 bg-white px-2 py-0.5 text-sm hover:bg-stone-100 disabled:opacity-40";
  const marks = announcementTimes(plans);
  return (
    <div className="flex flex-wrap items-center gap-2 border-y border-stone-200 bg-stone-50 px-3 py-2">
      <button className={btn} onClick={() => onT(t0)} title="Początek dnia">
        ⏮
      </button>
      <button
        className={`${btn} w-20 font-medium`}
        onClick={() => {
          if (!playing && t >= t1) onT(t0);
          onPlaying(!playing);
        }}
      >
        {playing ? "⏸ pauza" : "▶ start"}
      </button>
      <span className="w-14 text-center text-lg font-semibold tabular-nums">{hhmm(t)}</span>
      <div className="relative min-w-48 flex-1">
        <input
          type="range"
          className="w-full"
          min={t0}
          max={t1}
          step={1}
          value={t}
          onChange={(e) => {
            onPlaying(false);
            onT(Number(e.target.value));
          }}
          aria-label="Godzina"
        />
        {marks.map((m) => (
          <button
            key={m}
            onClick={() => {
              onPlaying(false);
              onT(m);
              onAnnouncement(m);
            }}
            className="absolute -top-1 h-2.5 w-2.5 -translate-x-1/2 rounded-full bg-purple-700"
            style={{ left: `${((m - t0) / Math.max(t1 - t0, 1)) * 100}%` }}
            title={`ogłoszenie zdarzenia o ${hhmm(m)}`}
          />
        ))}
      </div>
      <select className="rounded border border-stone-300 bg-white px-1 py-0.5 text-sm" value={speed} onChange={(e) => onSpeed(Number(e.target.value))}>
        {SPEEDS.map((s) => (
          <option key={s} value={s}>
            {s} min/s
          </option>
        ))}
      </select>
    </div>
  );
}
