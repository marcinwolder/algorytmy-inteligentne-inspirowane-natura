import { keepPreviousData, useMutation, useQuery } from "@tanstack/react-query";
import { type ReactNode, useState } from "react";
import { api } from "./api/client";
import type { SolveRequest } from "./api/types";
import { ApiProblem } from "./components/ApiProblem";
import { ColonyView } from "./components/colony/ColonyView";
import { CompareView } from "./components/compare/CompareView";
import { DayView } from "./components/day/DayView";
import { PlanView } from "./components/PlanView";
import { SettingsPanel } from "./components/SettingsPanel";
import { eventVenueIds } from "./lib/scenario";
import { solveRequest, usePlan } from "./store/plan";

type Tab = "plan" | "colony" | "day" | "compare";

const TABS: { id: Tab; label: string; phase: string | null }[] = [
  { id: "plan", label: "Plan", phase: null },
  { id: "colony", label: "Kolonia", phase: null },
  { id: "day", label: "Dzień", phase: null },
  { id: "compare", label: "Porównanie", phase: null },
];

export function App() {
  const meta = useQuery({ queryKey: ["meta"], queryFn: api.meta, staleTime: Infinity, retry: 1 });
  const { instance, problem, solver, events, scenarioName } = usePlan();
  const [tab, setTab] = useState<Tab>("plan");

  // venues of the events must be in the instance (the server adds them the same way)
  const include = eventVenueIds(events);
  const instanceReq = { ...instance, include };
  const inst = useQuery({
    queryKey: ["instance", instanceReq],
    queryFn: () => api.instance(instanceReq),
    enabled: meta.isSuccess,
    staleTime: Infinity,
    retry: false,
    placeholderData: keepPreviousData,
  });

  const solve = useMutation({ mutationFn: api.solve });
  // the request of the shown result (its views use these settings, not the current ones)
  const [solved, setSolved] = useState<SolveRequest | null>(null);
  const [runId, setRunId] = useState(0); // resets the Colony player for every new run
  const request = solveRequest({ instance, problem, solver, events, scenarioName });

  const onSolve = () => {
    setSolved(request);
    setRunId((r) => r + 1);
    solve.mutate(request);
  };

  if (meta.isPending) return <Centered>Łączę się z API…</Centered>;
  if (meta.isError) {
    return (
      <Centered>
        <ApiProblem error={meta.error} />
      </Centered>
    );
  }
  const m = meta.data;
  const result = solve.isPending ? undefined : solve.data;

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
              onClick={() => setTab(t.id)}
              title={t.phase ? `W przygotowaniu (faza ${t.phase})` : undefined}
              className={
                t.phase !== null
                  ? "cursor-not-allowed rounded px-3 py-1 text-stone-400"
                  : t.id === tab
                    ? "rounded bg-stone-900 px-3 py-1 text-white"
                    : "rounded px-3 py-1 hover:bg-stone-100"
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
            venues={inst.data?.venues ?? []}
            busy={solve.isPending}
            onSolve={onSolve}
            instanceError={inst.error ? inst.error.message : null}
          />
        </aside>

        <main className="flex min-w-0 flex-1 flex-col">
          {tab === "plan" && (
            <PlanView
              meta={m}
              inst={inst}
              result={result}
              solved={solved}
              request={request}
              pending={solve.isPending}
              error={solve.error}
            />
          )}
          {tab === "colony" &&
            (solve.isPending ? (
              <Centered>Liczę trasę…</Centered>
            ) : solve.error ? (
              <Centered>
                <ApiProblem error={solve.error} />
              </Centered>
            ) : (
              <ColonyView key={runId} meta={m} result={result} solved={solved} />
            ))}
          {tab === "day" && <DayView meta={m} />}
          {tab === "compare" && <CompareView meta={m} />}
        </main>
      </div>
    </div>
  );
}

function Centered({ children }: { children: ReactNode }) {
  return <div className="flex h-full flex-1 items-center justify-center p-6 text-stone-600">{children}</div>;
}
