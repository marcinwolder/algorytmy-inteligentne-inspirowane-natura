import type { UseQueryResult } from "@tanstack/react-query";
import { useCallback, useMemo } from "react";
import type { InstanceResponse, MetaResponse, SolveRequest, SolveResponse } from "../api/types";
import { parseHhmm } from "../lib/format";
import { newEvent } from "../lib/scenario";
import { usePlan } from "../store/plan";
import { ApiProblem } from "./ApiProblem";
import { editorMarkers } from "./eventLayers";
import { MapView, type PlaceTarget } from "./MapView";
import { SummaryCards } from "./SummaryCards";
import { Timeline } from "./Timeline";
import { VenueDetails } from "./VenueDetails";
import { VisitsTable } from "./VisitsTable";

interface Props {
  meta: MetaResponse;
  inst: UseQueryResult<InstanceResponse, Error>;
  result: SolveResponse | undefined;
  solved: SolveRequest | null; // request of the shown result
  request: SolveRequest; // current settings
  pending: boolean;
  error: Error | null;
}

/** Plan view (phase F2): map, summary, timeline, visits table, venue details. */
export function PlanView({ meta: m, inst, result, solved, request, pending, error }: Props) {
  const { selectedNode, pickingStart, problem, select, setInstance, setPickingStart } = usePlan();
  const { placing, events, selectedEvent, addEvent } = usePlan();
  const onPickStart = useCallback(
    (lat: number, lon: number) => {
      setInstance({ start: [lat, lon] });
      setPickingStart(false);
    },
    [setInstance, setPickingStart],
  );
  const onPlace = useCallback(
    (t: PlaceTarget) => {
      if (!placing) return;
      addEvent(
        newEvent(placing, problem.start_time, placing === "traffic" ? { center: [t.lat, t.lon] } : { venue: t.venue_id }),
      );
    },
    [placing, problem.start_time, addEvent],
  );
  const markers = useMemo(
    () => editorMarkers(events, new Map((inst.data?.venues ?? []).map((v) => [v.venue_id, v])), selectedEvent),
    [events, inst.data, selectedEvent],
  );

  const visits = useMemo(() => result?.visits ?? [], [result]);
  const stale = result !== undefined && JSON.stringify(solved) !== JSON.stringify(request);
  const sameInstance = result !== undefined && inst.data?.instance_id === result.instance_id;
  const venue = inst.data?.venues.find((v) => v.node === selectedNode) ?? null;
  const visitIndex = sameInstance ? visits.findIndex((v) => v.node === selectedNode) : -1;
  const visit = visitIndex >= 0 ? visits[visitIndex] : null;
  const shown = solved ?? request;
  const startTime = parseHhmm(shown.problem.start_time);
  const budget = shown.problem.budget_min;
  const profile = venue ? m.profiles[problem.day_type]?.[venue.category] : undefined;

  return (
    <>
      <div className="relative min-h-[280px] flex-[3]">
        <MapView
          venues={inst.data?.venues ?? []}
          start={inst.data?.start ?? result?.start ?? null}
          routeStart={result?.start ?? null}
          visits={visits}
          selected={selectedNode}
          picking={pickingStart}
          placing={placing}
          events={markers}
          manhattan={m.manhattan}
          onSelect={select}
          onPickStart={onPickStart}
          onPlace={onPlace}
        />
      </div>

      <section className="flex-[2] space-y-4 overflow-y-auto border-t border-stone-200 bg-white p-4">
        {error && <ApiProblem error={error} />}
        {!result && !pending && !error && <Intro />}
        {pending && !result && <p className="text-sm text-stone-500">Liczę trasę…</p>}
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
                profile={profile}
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
            profile={profile}
            threshold={m.closed_threshold}
            onClose={() => select(null)}
          />
        )}
      </section>
    </>
  );
}

function Intro() {
  return (
    <div className="max-w-2xl space-y-2 text-sm text-stone-600">
      <p>
        Ustaw dzień w panelu po lewej i kliknij <b>Zaplanuj trasę</b>. Algorytm mrówkowy (ACS) wybierze miejsca i
        kolejność wizyt tak, aby odwiedzać je poza godzinami szczytu i wrócić w budżecie czasu.
      </p>
      <p>
        Szare punkty na mapie to miejsca z instancji (rozmiar = popularność). Profile tłoku pochodzą z danych Foursquare
        dla Nowego Jorku (2012–2013) i są wspólne dla całej kategorii miejsc. Zakładka <b>Kolonia</b> pokazuje, jak
        mrówki doszły do tej trasy.
      </p>
    </div>
  );
}
