import { keepPreviousData, useMutation, useQuery } from "@tanstack/react-query";
import { type ReactNode, useCallback, useMemo, useState } from "react";
import { ApiError, api } from "./api/client";
import type { SolveRequest, SolveResponse } from "./api/types";
import { MapView } from "./components/MapView";
import { SettingsPanel } from "./components/SettingsPanel";
import { SummaryCards } from "./components/SummaryCards";
import { Timeline } from "./components/Timeline";
import { VenueDetails } from "./components/VenueDetails";
import { VisitsTable } from "./components/VisitsTable";
import { parseHhmm } from "./lib/format";
import { solveRequest, usePlan } from "./store/plan";

const TABS = [
  { id: "plan", label: "Plan", phase: null },
  { id: "colony", label: "Kolonia", phase: "F3" },
  { id: "day", label: "Dzień", phase: "F4" },
  { id: "compare", label: "Porównanie", phase: "F5" },
];

export function App() {
  const meta = useQuery({ queryKey: ["meta"], queryFn: api.meta, staleTime: Infinity, retry: 1 });
  const { instance, problem, solver, selectedNode, pickingStart } = usePlan();
  const { select, setInstance, setPickingStart } = usePlan();

  const inst = useQuery({
    queryKey: ["instance", instance],
    queryFn: () => api.instance(instance),
    enabled: meta.isSuccess,
    staleTime: Infinity,
    retry: false,
    placeholderData: keepPreviousData,
  });

  const solve = useMutation({ mutationFn: api.solve });
  // the request of the shown result: its timeline uses these settings, not the current ones
  const [solved, setSolved] = useState<SolveRequest | null>(null);
  const request = solveRequest({ instance, problem, solver });

  const onSolve = () => {
    setSolved(request);
    solve.mutate(request);
  };
  const onPickStart = useCallback(
    (lat: number, lon: number) => {
      setInstance({ start: [lat, lon] });
      setPickingStart(false);
    },
    [setInstance, setPickingStart],
  );

  const result: SolveResponse | undefined = solve.data;
  const stale = result !== undefined && JSON.stringify(solved) !== JSON.stringify(request);
  const sameInstance = result !== undefined && inst.data?.instance_id === result.instance_id;
  const visits = useMemo(() => result?.visits ?? [], [result]);

  if (meta.isPending) return <Centered>Łączę się z API…</Centered>;
  if (meta.isError) return <Centered><ApiProblem error={meta.error} /></Centered>;
  const m = meta.data;

  const venue = inst.data?.venues.find((v) => v.node === selectedNode) ?? null;
  const visitIndex = sameInstance ? visits.findIndex((v) => v.node === selectedNode) : -1;
  const visit = visitIndex >= 0 ? visits[visitIndex] : null;
  const startTime = parseHhmm((solved ?? request).problem.start_time);
  const budget = (solved ?? request).problem.budget_min;

  return (
    <div className="flex h-screen flex-col">
      <header className="flex items-center gap-6 border-b border-stone-200 bg-white px-4 py-2">
        <div>
          <span className="font-semibold">AntRoute</span>
          <span className="ml-2 text-sm text-stone-500">trasa po Manhattanie, która omija tłok</span>
        </div>
        <nav className="flex gap-1 text-sm">
          {TABS.map((t) => (
            <button
              key={t.id}
              disabled={t.phase !== null}
              title={t.phase ? `W przygotowaniu (faza ${t.phase})` : undefined}
              className={
                t.phase === null
                  ? "rounded bg-stone-900 px-3 py-1 text-white"
                  : "cursor-not-allowed rounded px-3 py-1 text-stone-400"
              }
            >
              {t.label}
            </button>
          ))}
        </nav>
      </header>

      <div className="flex min-h-0 flex-1">
        <aside className="w-80 shrink-0 overflow-y-auto border-r border-stone-200 bg-stone-50 p-4">
          <SettingsPanel
            meta={m}
            busy={solve.isPending}
            onSolve={onSolve}
            instanceError={inst.error ? inst.error.message : null}
          />
        </aside>

        <main className="flex min-w-0 flex-1 flex-col">
          <div className="relative min-h-[280px] flex-[3]">
            <MapView
              venues={inst.data?.venues ?? []}
              start={result?.start ?? inst.data?.start ?? null}
              visits={visits}
              selected={selectedNode}
              picking={pickingStart}
              manhattan={m.manhattan}
              onSelect={select}
              onPickStart={onPickStart}
            />
          </div>

          <section className="flex-[2] space-y-4 overflow-y-auto border-t border-stone-200 bg-white p-4">
            {solve.error && <ApiProblem error={solve.error} />}
            {!result && !solve.isPending && !solve.error && <Intro />}
            {solve.isPending && !result && <p className="text-sm text-stone-500">Liczę trasę…</p>}
            {result && (
              <>
                {stale && (
                  <div className="rounded border border-amber-300 bg-amber-50 px-3 py-1.5 text-sm text-amber-800">
                    Ustawienia zmieniły się od ostatniego planu. Kliknij „Zaplanuj trasę”, aby policzyć nowy.
                  </div>
                )}
                <SummaryCards summary={result.summary} method={result.method} theta={Number(m.defaults.theta ?? 0.7)} />
                <Timeline
                  visits={visits}
                  startTime={startTime}
                  deadline={startTime + budget}
                  endTime={result.summary.end_time}
                  selected={selectedNode}
                  onSelect={select}
                />
                <div className="grid gap-6 xl:grid-cols-2">
                  <VisitsTable visits={visits} selected={selectedNode} onSelect={select} />
                  <VenueDetails
                    venue={venue}
                    visit={visit}
                    index={visitIndex >= 0 ? visitIndex + 1 : null}
                    profile={venue ? m.profiles[problem.day_type]?.[venue.category] : undefined}
                    threshold={m.closed_threshold}
                    onClose={() => select(null)}
                  />
                </div>
              </>
            )}
            {!result && venue && (
              <VenueDetails
                venue={venue}
                visit={null}
                index={null}
                profile={m.profiles[problem.day_type]?.[venue.category]}
                threshold={m.closed_threshold}
                onClose={() => select(null)}
              />
            )}
          </section>
        </main>
      </div>
    </div>
  );
}

function Intro() {
  return (
    <div className="max-w-2xl space-y-2 text-sm text-stone-600">
      <p>
        Ustaw dzień w panelu po lewej i kliknij <b>Zaplanuj trasę</b>. Algorytm mrówkowy (ACS) wybierze
        miejsca i kolejność wizyt tak, aby odwiedzać je poza godzinami szczytu i wrócić w budżecie czasu.
      </p>
      <p>
        Szare punkty na mapie to miejsca z instancji (rozmiar = popularność). Profile tłoku pochodzą z danych
        Foursquare dla Nowego Jorku (2012–2013) i są wspólne dla całej kategorii miejsc.
      </p>
    </div>
  );
}

function ApiProblem({ error }: { error: Error }) {
  const status = error instanceof ApiError ? error.status : 0;
  return (
    <div className="max-w-xl rounded border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-800">
      <div className="font-medium">
        {status === 503 ? "Serwer nie ma danych" : status === 422 ? "Błędne ustawienia" : "Błąd API"}
      </div>
      <div>{error.message}</div>
      {status === 503 && (
        <div className="mt-1 text-xs">
          Uruchom potok danych albo <code>uv run python -m antroute.api.bundle</code> i zrestartuj serwer.
        </div>
      )}
    </div>
  );
}

function Centered({ children }: { children: ReactNode }) {
  return <div className="flex h-screen items-center justify-center p-6 text-stone-600">{children}</div>;
}
