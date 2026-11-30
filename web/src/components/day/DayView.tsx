import { useMutation, useQuery } from "@tanstack/react-query";
import { type ReactNode, useCallback, useState } from "react";
import { api } from "../../api/client";
import type { DayPlan, DayRequest, DayResponse, DayRoute, MetaResponse } from "../../api/types";
import { announcementTimes, eventsAnnouncedAt } from "../../lib/day";
import { clock, hhmm, num } from "../../lib/format";
import { isAcs, methodLabel, violationLabel } from "../../lib/labels";
import { EVENT_LABELS, eventVenueIds } from "../../lib/scenario";
import { dayRequest, usePlan } from "../../store/plan";
import { ApiProblem } from "../ApiProblem";
import { Timeline } from "../Timeline";
import { ClockPlayer } from "./ClockPlayer";
import { DayMap } from "./DayMap";
import { ReplanReplay } from "./ReplanReplay";

/** "How the day goes": the day with events and replanning (docs/12-ui.md 12.5). */
export function DayView({ meta }: { meta: MetaResponse }) {
  const state = usePlan();
  const { day: opts, setDay, events } = state;
  const request = dayRequest(state);
  const run = useMutation({ mutationFn: api.day });
  const [solved, setSolved] = useState<DayRequest | null>(null);
  const [runId, setRunId] = useState(0);

  const start = () => {
    setSolved(request);
    setRunId((r) => r + 1);
    run.mutate(request);
  };
  const stale = run.data !== undefined && JSON.stringify(solved) !== JSON.stringify(request);
  const announced = events.filter((e) => e.announced).length;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex flex-wrap items-center gap-3 border-b border-stone-200 bg-white px-4 py-2 text-sm">
        <button
          onClick={start}
          disabled={run.isPending}
          className="rounded bg-blue-600 px-3 py-1 font-medium text-white hover:bg-blue-700 disabled:bg-stone-400"
        >
          {run.isPending ? "Symuluję dzień…" : "Symuluj dzień"}
        </button>
        <label className="flex items-center gap-1.5">
          <input type="checkbox" checked={opts.warm} onChange={(e) => setDay({ warm: e.target.checked })} />
          ciepły start ponownego planowania
        </label>
        <label className="flex items-center gap-1.5">
          iteracje ponownego planowania
          <select
            className="rounded border border-stone-300 px-1 py-0.5"
            value={opts.replan_iterations}
            onChange={(e) => setDay({ replan_iterations: Number(e.target.value) })}
          >
            {[10, 50, 200].map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </label>
        <span className="text-xs text-stone-500">
          {events.length === 0
            ? "Brak zdarzeń: dodaj je w panelu po lewej (sekcja Zdarzenia)."
            : `${events.length} zdarzeń, w tym ${announced} ogłaszanych w trakcie dnia.`}
        </span>
        {stale && <span className="text-xs text-amber-700">Ustawienia zmieniły się od ostatniej symulacji.</span>}
      </div>

      {run.error && (
        <div className="p-4">
          <ApiProblem error={run.error} />
        </div>
      )}
      {!run.data && !run.isPending && !run.error && <Intro />}
      {run.data && solved && <Day key={runId} meta={meta} day={run.data} solved={solved} />}
    </div>
  );
}

function Day({ meta, day, solved }: { meta: MetaResponse; day: DayResponse; solved: DayRequest }) {
  const instanceReq = { ...solved.instance, include: eventVenueIds(solved.problem.scenario?.events ?? []) };
  const inst = useQuery({
    queryKey: ["instance", instanceReq],
    queryFn: () => api.instance(instanceReq),
    staleTime: Infinity,
  });
  const t1 = Math.max(day.deadline, day.final.summary.end_time);
  const [t, setT] = useState(day.start_time);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(15);
  const [truth, setTruth] = useState(false);
  const [banner, setBanner] = useState<number | null>(null);
  const [replay, setReplay] = useState<number | null>(null);
  const select = usePlan((s) => s.select);
  const selected = usePlan((s) => s.selectedNode);
  const onAnnouncement = useCallback((at: number) => setBanner(at), []);
  const marks = announcementTimes(day.plans);

  if (inst.isPending) return <Centered>Wczytuję instancję…</Centered>;
  if (inst.error || !inst.data) return <Centered>Nie udało się wczytać instancji: {inst.error?.message}</Centered>;

  const bannerPlan = banner !== null ? day.plans.find((p) => p.t === banner && p.kind !== "morning") : undefined;
  const rows: { label: string; hint: string; route: DayRoute }[] = [
    { label: "Bez zdarzeń", hint: "ten sam plan w dniu bez zdarzeń (odniesienie do kosztu)", route: day.baseline },
    { label: "Plan bez zmian", hint: "plan, który nie zna żadnego zdarzenia, wykonany bez zmian (jak „fixed” w E10–E12)", route: day.fixed },
    { label: "Z ponownym planowaniem", hint: "dzień przeżyty z wiedzą o zdarzeniach od chwili ogłoszenia", route: day.final },
  ];

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="relative min-h-[260px] flex-[3]">
        <DayMap inst={inst.data} day={day} t={t} truth={truth} />
        <label className="absolute right-12 top-3 z-10 flex items-center gap-1.5 rounded bg-white/90 px-2 py-1 text-xs shadow">
          <input type="checkbox" checked={truth} onChange={(e) => setTruth(e.target.checked)} />
          pokaż zdarzenia przed ogłoszeniem
        </label>
        {bannerPlan && (
          <AnnouncementBanner day={day} plan={bannerPlan} onClose={() => setBanner(null)} onReplay={() => setReplay(day.plans.indexOf(bannerPlan))} />
        )}
      </div>

      <ClockPlayer
        t={t}
        t0={day.start_time}
        t1={t1}
        plans={day.plans}
        playing={playing}
        speed={speed}
        onT={setT}
        onPlaying={setPlaying}
        onSpeed={setSpeed}
        onAnnouncement={onAnnouncement}
      />

      <section className="flex-[2] space-y-4 overflow-y-auto bg-white p-4">
        <div className="flex flex-wrap gap-x-6 gap-y-1 text-sm">
          <span>
            koszt zdarzeń: <b className="tabular-nums">{num(day.event_cost)}</b>
            <span className="text-xs text-stone-500"> (bez zdarzeń − z ponownym planowaniem)</span>
          </span>
          <span>
            koszt planu bez zmian: <b className="tabular-nums">{num(day.fixed_cost)}</b>
            {!day.fixed.summary.feasible && <span className="ml-1 text-red-700">· plan niewykonalny: {violationLabel(day.fixed.summary.violation)}</span>}
          </span>
          <span className="text-xs text-stone-500">{methodLabel(day.method)}</span>
        </div>

        <div className="space-y-1">
          {rows.map((r) => (
            <div key={r.label}>
              <div className="flex flex-wrap items-baseline gap-x-3 text-xs">
                <b className="text-sm" title={r.hint}>
                  {r.label}
                </b>
                <span>zysk {num(r.route.summary.profit)}</span>
                <span>średni tłok {num(r.route.summary.avg_crowd, 2)}</span>
                <span>{r.route.summary.n_visits} wizyt, powrót {r.route.summary.end_hhmm}</span>
                <span className={r.route.summary.feasible ? "text-green-700" : "font-medium text-red-700"}>
                  {r.route.summary.feasible ? "✓ wykonalny" : `✗ ${violationLabel(r.route.summary.violation)}`}
                </span>
              </div>
              <Timeline
                visits={r.route.visits}
                startTime={day.start_time}
                deadline={day.deadline}
                endTime={r.route.summary.end_time}
                rangeEnd={t1}
                cursor={t}
                marks={marks}
                selected={selected}
                onSelect={select}
              />
            </div>
          ))}
        </div>

        <Block title="Kolejne plany">
          <div className="grid gap-2 md:grid-cols-2 xl:grid-cols-3">
            {day.plans.map((p, i) => (
              <PlanCard key={i} day={day} plan={p} onReplay={p.trace ? () => setReplay(i) : undefined} />
            ))}
          </div>
          {!isAcs(day.method) && (
            <p className="mt-1 text-xs text-stone-500">Iteracje kolonii są dostępne tylko dla metod ACS.</p>
          )}
        </Block>

        {replay !== null && day.plans[replay]?.trace && (
          <ReplanReplay inst={inst.data} plan={day.plans[replay]} deadline={day.deadline} warm={day.warm} onClose={() => setReplay(null)} />
        )}

        <p className="text-[11px] text-stone-400">
          Przy ogłoszeniu zdarzenia użytkownik kończy rozpoczęty pobyt; przejście w toku jest przerwane i nowy plan zaczyna
          się w ostatnim odwiedzonym miejscu (decyzja D7). Wszystkie zyski są liczone na prawdziwym przebiegu dnia ze
          wszystkimi zdarzeniami. Kolor osi czasu: tłok w chwili przybycia; czerwona ramka: miejsce zamknięte w czasie
          wizyty. Próg zamknięcia z danych: {num(meta.closed_threshold, 2)}.
        </p>
      </section>
    </div>
  );
}

function AnnouncementBanner({ day, plan, onClose, onReplay }: { day: DayResponse; plan: DayPlan; onClose: () => void; onReplay: () => void }) {
  const evs = eventsAnnouncedAt(day.events, plan.t);
  return (
    <div className="absolute left-1/2 top-3 z-10 w-[min(36rem,90%)] -translate-x-1/2 rounded border border-purple-300 bg-white px-3 py-2 text-sm shadow-lg">
      <div className="flex items-start justify-between gap-2">
        <div>
          <div className="font-medium text-purple-800">{plan.t_hhmm}: ogłoszono zdarzenie</div>
          <ul className="text-xs text-stone-700">
            {evs.map((e) => (
              <li key={e.index}>
                {EVENT_LABELS[e.type]} {e.label ? `· ${e.label}` : ""} {clock(e.window_start)}–{clock(e.window_end)}
                {e.type === "traffic" && ` (×${num(e.factor, 1)}, ${Math.round(e.radius_m)} m)`}
              </li>
            ))}
          </ul>
          <div className="mt-1 text-xs">
            {plan.kind === "skipped" ? (
              "Plan dnia był już zakończony: bez zmian."
            ) : (
              <>
                Ponowne planowanie: {plan.iterations} iteracji, {day.warm ? "ciepły" : "zimny"} start, {num(plan.time_s, 2)} s.
                Zostaje {plan.committed.length} odwiedzonych miejsc, nowa część ma {plan.new_route.length}.
              </>
            )}
          </div>
        </div>
        <button onClick={onClose} className="text-stone-400 hover:text-stone-700" aria-label="Zamknij">
          ✕
        </button>
      </div>
      {plan.trace && (
        <button onClick={onReplay} className="mt-1 text-xs text-blue-700 hover:underline">
          ▶ pokaż iteracje ponownego planowania
        </button>
      )}
    </div>
  );
}

function PlanCard({ day, plan, onReplay }: { day: DayResponse; plan: DayPlan; onReplay?: () => void }) {
  const evs = eventsAnnouncedAt(day.events, plan.t);
  const title =
    plan.kind === "morning" ? `Plan poranny (${plan.t_hhmm})` : plan.kind === "replan" ? `Ponowne planowanie o ${plan.t_hhmm}` : `Ogłoszenie o ${plan.t_hhmm}`;
  return (
    <div className="rounded border border-stone-200 px-3 py-2 text-xs">
      <div className="font-medium">{title}</div>
      {plan.kind !== "morning" && evs.length > 0 && (
        <div className="text-stone-600">{evs.map((e) => `${EVENT_LABELS[e.type]}${e.label ? ` · ${e.label}` : ""}`).join("; ")}</div>
      )}
      {plan.kind === "skipped" ? (
        <div className="text-stone-500">dzień już się skończył: bez zmian</div>
      ) : (
        <div className="text-stone-600">
          zna {plan.known_events} z {day.events.length} zdarzeń · {plan.iterations} it. · {num(plan.time_s, 2)} s
          {plan.planner_profit !== null && ` · zysk planu ${num(plan.planner_profit)}`}
          {plan.kind === "replan" && ` · zachowane ${plan.committed.length} miejsca, start od ${hhmm(plan.start_time ?? plan.t)}`}
        </div>
      )}
      {onReplay && (
        <button onClick={onReplay} className="mt-0.5 text-blue-700 hover:underline">
          ▶ iteracje kolonii
        </button>
      )}
    </div>
  );
}

function Intro() {
  return (
    <div className="max-w-2xl space-y-2 p-6 text-sm text-stone-600">
      <p>
        Ten widok pokazuje cały dzień z zegarem. Dodaj zdarzenia w panelu po lewej (sekcja <b>Zdarzenia</b>): skok tłoku,
        zamknięcie miejsca albo utrudnienie w ruchu. Zaznacz „ogłoszone w trakcie dnia”, aby plan poranny o nich nie wiedział.
      </p>
      <p>
        Kliknij <b>Symuluj dzień</b>. W chwili ogłoszenia zegar się zatrzyma, a mapa pokaże stary i nowy plan. Na dole są trzy
        osie czasu: dzień bez zdarzeń, plan bez zmian i dzień z ponownym planowaniem.
      </p>
    </div>
  );
}

function Block({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div>
      <h3 className="mb-1 text-xs font-semibold uppercase tracking-wide text-stone-500">{title}</h3>
      {children}
    </div>
  );
}

function Centered({ children }: { children: ReactNode }) {
  return <div className="flex flex-1 items-center justify-center p-6 text-sm text-stone-600">{children}</div>;
}
