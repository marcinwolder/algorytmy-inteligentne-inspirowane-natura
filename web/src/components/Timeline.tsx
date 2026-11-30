import { type RefObject, useEffect, useRef, useState } from "react";
import type { Visit } from "../api/types";
import { crowdColor, duration, hhmm, num, rgbCss, textOn } from "../lib/format";
import { hourTicks, timeScale, walks } from "../lib/timeline";

interface Props {
  visits: Visit[];
  startTime: number; // minutes
  deadline: number; // start + budget
  endTime: number; // return to the start point
  selected: number | null;
  onSelect: (node: number | null) => void;
  /** optional (Day view): common right edge of several timelines, clock cursor, announcements */
  rangeEnd?: number;
  cursor?: number;
  marks?: number[];
}

const H = 92;
const BAR_Y = 26;
const BAR_H = 40;
const PAD = 14;

/** Route timeline as in E9: one tile per visit, width = stay, colour = crowd at arrival. */
export function Timeline({ visits, startTime, deadline, endTime, selected, onSelect, rangeEnd, cursor, marks }: Props) {
  const ref = useRef<HTMLDivElement | null>(null);
  const width = useWidth(ref);
  const t1 = Math.max(deadline, endTime, rangeEnd ?? 0);
  const s = timeScale(startTime, t1, PAD, Math.max(width - PAD, PAD + 1));

  return (
    <div ref={ref} className="w-full select-none">
      {width > 0 && (
        <svg width={width} height={H} role="img" aria-label="Oś czasu trasy">
          {hourTicks(startTime, t1).map((t) => (
            <g key={t}>
              <line x1={s.x(t)} x2={s.x(t)} y1={18} y2={BAR_Y + BAR_H + 4} stroke="#e7e5e4" />
              <text x={s.x(t)} y={12} fontSize={11} textAnchor="middle" fill="#78716c">
                {hhmm(t)}
              </text>
            </g>
          ))}

          {walks(startTime, visits, endTime).map((w, i) => (
            <line
              key={i}
              x1={s.x(w.from)}
              x2={s.x(w.to)}
              y1={BAR_Y + BAR_H / 2}
              y2={BAR_Y + BAR_H / 2}
              stroke="#a8a29e"
              strokeWidth={2}
              strokeDasharray="3 3"
            >
              <title>przejście {duration(w.to - w.from)}</title>
            </line>
          ))}

          {visits.map((v, i) => {
            const x = s.x(v.arrival);
            const w = Math.max(s.x(v.depart) - x, 2);
            const fill = crowdColor(v.crowd);
            const isSel = v.node === selected;
            return (
              <g key={v.node} className="cursor-pointer" onClick={() => onSelect(isSel ? null : v.node)}>
                <rect
                  x={x}
                  y={BAR_Y}
                  width={w}
                  height={BAR_H}
                  rx={4}
                  fill={rgbCss(fill)}
                  stroke={v.issue ? "#b91c1c" : isSel ? "#1c1917" : "#ffffff"}
                  strokeWidth={v.issue ? 3 : isSel ? 2.5 : 1}
                  strokeDasharray={v.issue ? "4 2" : undefined}
                />
                {v.issue && (
                  <text x={x + w / 2} y={BAR_Y - 3} fontSize={11} fontWeight={700} textAnchor="middle" fill="#b91c1c">
                    zamknięte!
                  </text>
                )}
                {w > 34 && (
                  <text
                    x={x + w / 2}
                    y={BAR_Y + BAR_H / 2 + 4}
                    fontSize={11}
                    textAnchor="middle"
                    fill={textOn(fill)}
                    pointerEvents="none"
                  >
                    {i + 1}. {w > 110 ? v.category : ""}
                  </text>
                )}
                <title>
                  {`${i + 1}. ${v.label}\n${hhmm(v.arrival)}–${hhmm(v.depart)}\ntłok ${num(v.crowd, 2)}, zysk ${num(v.profit)}${v.issue ? "\nmiejsce zamknięte w czasie wizyty" : ""}`}
                </title>
              </g>
            );
          })}

          {/* deadline and return */}
          <line x1={s.x(deadline)} x2={s.x(deadline)} y1={18} y2={H - 4} stroke="#dc2626" strokeDasharray="4 3" />
          <text x={s.x(deadline) - 3} y={H - 6} fontSize={10} textAnchor="end" fill="#dc2626">
            koniec budżetu {hhmm(deadline)}
          </text>
          <circle cx={s.x(endTime)} cy={BAR_Y + BAR_H / 2} r={5} fill="#1c1917">
            <title>powrót {hhmm(endTime)}</title>
          </circle>

          {(marks ?? []).map((t) => (
            <line key={`m${t}`} x1={s.x(t)} x2={s.x(t)} y1={18} y2={BAR_Y + BAR_H + 4} stroke="#7e22ce" strokeWidth={2} strokeDasharray="2 2">
              <title>ogłoszenie zdarzenia {hhmm(t)}</title>
            </line>
          ))}
          {cursor !== undefined && (
            <line x1={s.x(cursor)} x2={s.x(cursor)} y1={16} y2={H - 2} stroke="#2563eb" strokeWidth={2} pointerEvents="none" />
          )}
        </svg>
      )}
    </div>
  );
}

function useWidth(ref: RefObject<HTMLElement | null>): number {
  const [w, setW] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => setW(Math.floor(entry.contentRect.width)));
    ro.observe(el);
    setW(el.clientWidth);
    return () => ro.disconnect();
  }, [ref]);
  return w;
}
