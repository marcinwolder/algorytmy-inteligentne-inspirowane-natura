import {
  CartesianGrid,
  Line,
  LineChart,
  ReferenceArea,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { Venue, Visit } from "../api/types";
import { hhmm, num } from "../lib/format";

interface Props {
  venue: Venue | null;
  visit: Visit | null; // the visit at this venue, if it is on the route
  index: number | null; // 1-based position on the route
  profile: number[] | undefined; // P_c(h), 24 values for the day type
  threshold: number;
  onClose: () => void;
}

/** Details of the selected venue and the crowd profile of its category. */
export function VenueDetails({ venue, visit, index, profile, threshold, onClose }: Props) {
  if (!venue) {
    return (
      <p className="text-sm text-stone-500">
        Kliknij miejsce na mapie, osi czasu albo w tabeli, aby zobaczyć profil tłoku jego kategorii.
      </p>
    );
  }
  // P_c(h) belongs to h:30 (D2); add the cyclic neighbours so the line covers 0-24 h
  const data = profile
    ? [
        { h: -0.5, p: profile[23] },
        ...profile.map((p, h) => ({ h: h + 0.5, p })),
        { h: 24.5, p: profile[0] },
      ]
    : [];
  const a = visit ? (visit.arrival / 60) % 24 : null;
  const d = visit ? (visit.depart / 60) % 24 : null;

  return (
    <div>
      <div className="mb-1 flex items-start justify-between gap-2">
        <div>
          <div className="font-medium">
            {index ? `${index}. ` : ""}
            {venue.category} · #{venue.node}
          </div>
          <div className="text-xs text-stone-500">
            waga w = {num(venue.w, 2)} ({venue.checkins} check-inów), pobyt {venue.stay_min} min
            {visit &&
              ` · wizyta ${hhmm(visit.arrival)}–${hhmm(visit.depart)}, tłok ${num(visit.crowd, 2)}, zysk ${num(visit.profit)}`}
            {!visit && " · poza trasą"}
          </div>
        </div>
        <button onClick={onClose} className="text-stone-400 hover:text-stone-700" aria-label="Zamknij">
          ✕
        </button>
      </div>
      <div className="h-40">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: -20 }}>
            <CartesianGrid stroke="#f5f5f4" />
            <XAxis
              dataKey="h"
              type="number"
              domain={[0, 24]}
              ticks={[0, 3, 6, 9, 12, 15, 18, 21, 24]}
              allowDataOverflow
              tickFormatter={(h: number) => `${h}:00`}
              fontSize={11}
            />
            <YAxis domain={[0, 1]} ticks={[0, 0.5, 1]} fontSize={11} />
            <Tooltip
              formatter={(p) => [num(Number(p), 2), "P_c"]}
              labelFormatter={(h) => hhmm(Number(h) * 60)}
            />
            {a !== null && d !== null && d > a && (
              <ReferenceArea x1={a} x2={d} fill="#2563eb" fillOpacity={0.15} />
            )}
            <ReferenceLine y={threshold} stroke="#dc2626" strokeDasharray="4 3" />
            <Line type="linear" dataKey="p" stroke="#1c1917" dot={false} strokeWidth={2} isAnimationActive={false} />
          </LineChart>
        </ResponsiveContainer>
      </div>
      <div className="text-[11px] text-stone-400">
        Profil tłoku kategorii z danych Foursquare (wspólny dla wszystkich miejsc kategorii). Czerwona
        linia: próg zamknięcia {num(threshold, 2)}. Niebieskie pole: czas wizyty.
      </div>
    </div>
  );
}
