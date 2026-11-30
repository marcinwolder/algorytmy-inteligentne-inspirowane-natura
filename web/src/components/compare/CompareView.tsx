import { useMutation } from "@tanstack/react-query";
import { type ReactNode, useState } from "react";
import { api } from "../../api/client";
import type { CompareRequest, CompareResponse, MetaResponse, Method } from "../../api/types";
import { num, parseHhmm, pct } from "../../lib/format";
import { methodLabel } from "../../lib/labels";
import { solveRequest, usePlan } from "../../store/plan";
import { ApiProblem } from "../ApiProblem";
import { STRAIGHT_LINES_NOTE } from "../DeckMap";
import { Timeline } from "../Timeline";
import { ExactPanel } from "./ExactPanel";
import { MiniRouteMap } from "./MiniRouteMap";

const DEFAULT_METHODS: Method[] = ["acs_ls", "greedy", "random", "acs_ls+static"];
const MAX_METHODS = 4;

/** The same day solved by several methods (docs/12-ui.md 12.5) + the exact CP-SAT reference. */
export function CompareView({ meta }: { meta: MetaResponse }) {
  const state = usePlan();
  const [methods, setMethods] = useState<Method[]>(DEFAULT_METHODS);
  const [seeds, setSeeds] = useState(1);
  const run = useMutation({ mutationFn: api.compare });
  const [solved, setSolved] = useState<CompareRequest | null>(null);

  const base = solveRequest(state);
  const request: CompareRequest = {
    instance: base.instance,
    problem: base.problem,
    methods,
    seeds,
    seed: base.solver.seed,
    override: base.solver.override,
  };
  const stale = run.data !== undefined && JSON.stringify(solved) !== JSON.stringify(request);

  const toggle = (m: Method) =>
    setMethods((cur) => (cur.includes(m) ? cur.filter((x) => x !== m) : cur.length < MAX_METHODS ? [...cur, m] : cur));

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto bg-white">
      <div className="space-y-2 border-b border-stone-200 px-4 py-3 text-sm">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <span className="text-xs font-semibold uppercase tracking-wide text-stone-500">Metody (do {MAX_METHODS})</span>
          {(meta.methods as Method[]).map((m) => (
            <label key={m} className={`flex items-center gap-1 ${!methods.includes(m) && methods.length >= MAX_METHODS ? "text-stone-400" : ""}`}>
              <input
                type="checkbox"
                checked={methods.includes(m)}
                disabled={!methods.includes(m) && methods.length >= MAX_METHODS}
                onChange={() => toggle(m)}
              />
              {methodLabel(m)}
            </label>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <label className="flex items-center gap-1.5">
            uruchomienia na metodę
            <select className="rounded border border-stone-300 px-1 py-0.5" value={seeds} onChange={(e) => setSeeds(Number(e.target.value))}>
              {[1, 3, 5].map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </label>
          <button
            onClick={() => {
              setSolved(request);
              run.mutate(request);
            }}
            disabled={run.isPending || methods.length === 0}
            className="rounded bg-blue-600 px-3 py-1 font-medium text-white hover:bg-blue-700 disabled:bg-stone-400"
          >
            {run.isPending ? "Liczę…" : "Porównaj"}
          </button>
          <span className="text-xs text-stone-500">
            Ustawienia dnia, zdarzenia i parametry ACS z panelu po lewej. Kolejne uruchomienia mają ziarna {base.solver.seed},{" "}
            {base.solver.seed + 1}, …
          </span>
          {stale && <span className="text-xs text-amber-700">Ustawienia zmieniły się od ostatniego porównania.</span>}
        </div>
      </div>

      <div className="space-y-6 p-4">
        {run.error && <ApiProblem error={run.error} />}
        {!run.data && !run.isPending && !run.error && (
          <p className="max-w-2xl text-sm text-stone-600">
            Porównanie liczy ten sam dzień kilkoma metodami. Domyślny zestaw pokazuje dwa główne wyniki projektu: ACS-LS jest
            wyraźnie lepszy od metody zachłannej (E1), a bez kary za tłok trasa odwiedza miejsca w szczycie (E9).
          </p>
        )}
        {run.data && solved && <Results data={run.data} req={solved} />}
        <ExactPanel />
      </div>
    </div>
  );
}

function Results({ data, req }: { data: CompareResponse; req: CompareRequest }) {
  const t0 = parseHhmm(req.problem.start_time);
  const deadline = t0 + req.problem.budget_min;
  const end = Math.max(deadline, ...data.results.map((r) => r.summary.end_time));
  const many = data.seeds > 1;
  return (
    <div className="space-y-4">
      <table className="w-full max-w-4xl text-sm">
        <thead>
          <tr className="border-b border-stone-200 text-left text-xs uppercase tracking-wide text-stone-500">
            <th className="py-1 pr-3">Metoda</th>
            <th className="py-1 pr-3 text-right">Zysk{many ? " (średnia)" : ""}</th>
            {many && <th className="py-1 pr-3 text-right">min–maks</th>}
            <th className="py-1 pr-3 text-right" title="luka średniego zysku do najlepszej metody">Luka</th>
            <th className="py-1 pr-3 text-right">Średni tłok</th>
            <th className="py-1 pr-3 text-right" title="wizyty z tłokiem C > θ">W szczycie</th>
            <th className="py-1 pr-3 text-right">Wizyty</th>
            <th className="py-1 text-right">Czas [s]</th>
          </tr>
        </thead>
        <tbody>
          {data.results.map((r) => (
            <tr key={r.method} className={`border-b border-stone-100 ${r.gap_pct === 0 ? "font-medium" : ""}`}>
              <td className="py-1 pr-3">{methodLabel(r.method)}</td>
              <td className="py-1 pr-3 text-right tabular-nums">{num(r.profit_mean)}</td>
              {many && (
                <td className="py-1 pr-3 text-right tabular-nums text-stone-500">
                  {num(r.profit_min)}–{num(r.profit_max)}
                </td>
              )}
              <td className="py-1 pr-3 text-right tabular-nums">{r.gap_pct === 0 ? "najlepsza" : `${num(r.gap_pct, 1)}%`}</td>
              <td className="py-1 pr-3 text-right tabular-nums">{num(r.avg_crowd, 2)}</td>
              <td className="py-1 pr-3 text-right tabular-nums">{num(r.peak_visits, many ? 1 : 0)}</td>
              <td className="py-1 pr-3 text-right tabular-nums">{num(r.n_visits, many ? 1 : 0)}</td>
              <td className="py-1 text-right tabular-nums">{num(r.time_s, 2)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {data.results.some((r) => r.feasible_share < 1) && (
        <p className="text-xs text-red-700">
          Niektóre trasy są niewykonalne na prawdziwym przebiegu dnia (zdarzenia ogłaszane później): udział tras wykonalnych{" "}
          {data.results.map((r) => `${methodLabel(r.method)} ${pct(r.feasible_share)}`).join(", ")}.
        </p>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        {data.results.map((r) => (
          <Card key={r.method} title={`${methodLabel(r.method)} · zysk ${num(r.summary.profit)}${many ? " (pierwsze ziarno)" : ""}`}>
            <div className="h-56 overflow-hidden rounded border border-stone-200">
              <MiniRouteMap start={data.start} visits={r.visits} />
            </div>
            <Timeline
              visits={r.visits}
              startTime={t0}
              deadline={deadline}
              endTime={r.summary.end_time}
              rangeEnd={end}
              selected={null}
              onSelect={() => undefined}
            />
          </Card>
        ))}
      </div>
      <p className="text-[11px] text-stone-400">{STRAIGHT_LINES_NOTE} Kolor wizyt: tłok w chwili przybycia.</p>
    </div>
  );
}

function Card({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="space-y-1">
      <h3 className="text-sm font-medium">{title}</h3>
      {children}
    </div>
  );
}
