import type { RouteSummary } from "../api/types";
import { num, pct } from "../lib/format";
import { methodLabel, violationLabel } from "../lib/labels";

interface Props {
  summary: RouteSummary;
  method: string;
  theta: number;
}

export function SummaryCards({ summary: s, method, theta }: Props) {
  const cards: [string, string, string?][] = [
    ["Zysk", num(s.profit), "suma zysków wizyt na prawdziwym przebiegu dnia"],
    ["Wizyty", String(s.n_visits)],
    ["Średni tłok", num(s.avg_crowd, 2), "średnie C w chwili przybycia"],
    ["Wizyty w szczycie", String(s.peak_visits), `wizyty z tłokiem C > ${num(theta, 1)}`],
    ["Budżet", pct(s.budget_used), "część budżetu czasu, którą zajmuje trasa"],
    ["Powrót", s.end_hhmm],
  ];
  return (
    <div className="space-y-2">
      <div className="grid grid-cols-3 gap-2 lg:grid-cols-6">
        {cards.map(([label, value, hint]) => (
          <div key={label} className="rounded border border-stone-200 bg-white px-3 py-2" title={hint}>
            <div className="text-xs text-stone-500">{label}</div>
            <div className="text-lg font-semibold tabular-nums">{value}</div>
          </div>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-stone-500">
        <span>{methodLabel(method)}</span>
        <span>
          obliczenia {num(s.time_s, 2)} s{s.iterations > 0 ? `, ${s.iterations} iteracji` : ""}
        </span>
        <span className={s.feasible ? "text-green-700" : "font-medium text-red-700"}>
          {s.feasible ? "✓ " : "✗ "}
          {violationLabel(s.violation)}
        </span>
        {s.events_unknown_to_planner > 0 && (
          <span className="text-amber-700">
            {s.events_unknown_to_planner} zdarzeń ogłoszonych później: plan poranny ich nie zna
            (zysk planisty {num(s.planner_profit)})
          </span>
        )}
      </div>
    </div>
  );
}
