import { useEffect } from "react";
import type { TraceFrame } from "../../api/types";
import { nextImproved } from "../../lib/colony";

interface Props {
  frames: TraceFrame[];
  idx: number;
  playing: boolean;
  speed: number;
  onIdx: (i: number) => void;
  onPlaying: (p: boolean) => void;
  onSpeed: (s: number) => void;
}

const BASE_FPS = 8;
const SPEEDS = [0.5, 1, 2, 4];

/** Play / pause / step through the recorded frames (docs/12-ui.md 12.5, decision U2). */
export function Player({ frames, idx, playing, speed, onIdx, onPlaying, onSpeed }: Props) {
  const last = frames.length - 1;

  useEffect(() => {
    if (!playing) return;
    if (idx >= last) {
      onPlaying(false);
      return;
    }
    const timer = setTimeout(() => onIdx(Math.min(idx + 1, last)), 1000 / (BASE_FPS * speed));
    return () => clearTimeout(timer);
  }, [playing, idx, last, speed, onIdx, onPlaying]);

  const btn = "rounded border border-stone-300 bg-white px-2 py-0.5 text-sm hover:bg-stone-100 disabled:opacity-40";
  const frame = frames[idx];

  return (
    <div className="flex flex-wrap items-center gap-2 border-y border-stone-200 bg-stone-50 px-3 py-2">
      <button className={btn} onClick={() => onIdx(0)} disabled={idx === 0} title="Pierwsza klatka">
        ⏮
      </button>
      <button className={btn} onClick={() => onIdx(Math.max(0, idx - 1))} disabled={idx === 0} title="Poprzednia klatka">
        ◀
      </button>
      <button
        className={`${btn} w-20 font-medium`}
        onClick={() => {
          if (!playing && idx >= last) onIdx(0);
          onPlaying(!playing);
        }}
      >
        {playing ? "⏸ pauza" : "▶ odtwórz"}
      </button>
      <button className={btn} onClick={() => onIdx(Math.min(last, idx + 1))} disabled={idx >= last} title="Następna klatka">
        ▶
      </button>
      <button
        className={btn}
        onClick={() => onIdx(nextImproved(frames, idx))}
        disabled={idx >= last}
        title="Następna klatka, w której poprawia się najlepsza trasa"
      >
        następna poprawa ⏭
      </button>
      <input
        type="range"
        className="min-w-40 flex-1"
        min={0}
        max={last}
        value={idx}
        onChange={(e) => {
          onPlaying(false);
          onIdx(Number(e.target.value));
        }}
        aria-label="Klatka"
      />
      <select className="rounded border border-stone-300 bg-white px-1 py-0.5 text-sm" value={speed} onChange={(e) => onSpeed(Number(e.target.value))}>
        {SPEEDS.map((s) => (
          <option key={s} value={s}>
            {String(s).replace(".", ",")}×
          </option>
        ))}
      </select>
      <span className="w-44 text-right text-xs tabular-nums text-stone-500">
        klatka {idx + 1}/{frames.length} · iteracja {frame?.it ?? "–"}
      </span>
    </div>
  );
}
