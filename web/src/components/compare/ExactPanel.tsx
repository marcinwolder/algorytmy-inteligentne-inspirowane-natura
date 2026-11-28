import { useMutation, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { api } from "../../api/client";
import type { ExactRequest, ExactResult, JobStatus } from "../../api/types";
import { num, parseHhmm } from "../../lib/format";
import { solveRequest, usePlan } from "../../store/plan";
import { ApiProblem } from "../ApiProblem";
import { Timeline } from "../Timeline";

const MAX_N = 30;
const LIMITS = [30, 60, 120, 300];

/** Exact reference: CP-SAT as a background job (docs/12-ui.md 12.6, decision U4). */
export function ExactPanel() {
  const state = usePlan();
  const setInstance = usePlan((s) => s.setInstance);
  const [limit, setLimit] = useState(120);
  const [jobId, setJobId] = useState<string | null>(null);
  const [solved, setSolved] = useState<ExactRequest | null>(null);

  const request: ExactRequest = { ...solveRequest(state), time_limit_s: limit };
  const submit = useMutation({
    mutationFn: api.submitExact,
    onSuccess: (st: JobStatus) => setJobId(st.job_id),
  });
  const job = useQuery({
    queryKey: ["job", jobId],
    queryFn: () => api.job(jobId as string),
    enabled: jobId !== null,
    refetchInterval: (q: { state: { data?: JobStatus } }) => {
      const s = q.state.data?.status;
      return s === "done" || s === "failed" || s === "cancelled" ? false : 1500;
    },
  });
  const cancel = useMutation({ mutationFn: api.cancelJob });

  const tooBig = state.instance.n > MAX_N;
  const start = parseHhmm(state.problem.start_time);
  const knownTraffic = state.events.some((e) => e.type === "traffic" && (!e.announced || parseHhmm(e.announced) <= start));
  const st = job.data;
  const busy = submit.isPending || st?.status === "queued" || st?.status === "running";

  return (
    <section className="max-w-5xl space-y-3 rounded border border-stone-200 p-4">
      <div>
        <h2 className="font-medium">Rozwiązanie dokładne (CP-SAT)</h2>
        <p className="text-xs text-stone-600">
          CP-SAT (Google OR-Tools) szuka dowodu, że trasa jest optymalna. Liczy do kilku minut, dlatego działa w tle jako osobne
          zadanie. W eksperymencie E1 ACS-LS był średnio tylko 0,09% od wyniku CP-SAT dla 25 miejsc, licząc się poniżej sekundy.
        </p>
      </div>

      {tooBig ? (
        <p className="text-sm text-amber-800">
          CP-SAT jest dostępny dla N ≤ {MAX_N} miejsc (teraz N = {state.instance.n}).{" "}
          <button className="text-blue-700 underline" onClick={() => setInstance({ n: 25 })}>
            Ustaw N = 25
          </button>
        </p>
      ) : knownTraffic ? (
        <p className="text-sm text-amber-800">Model CP-SAT nie obsługuje utrudnień w ruchu znanych od rana. Usuń je albo ustaw ogłoszenie w trakcie dnia.</p>
      ) : (
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <label className="flex items-center gap-1.5">
            limit czasu
            <select className="rounded border border-stone-300 px-1 py-0.5" value={limit} onChange={(e) => setLimit(Number(e.target.value))}>
              {LIMITS.map((l) => (
                <option key={l} value={l}>
                  {l} s
                </option>
              ))}
            </select>
          </label>
          <button
            onClick={() => {
              setSolved(request);
              submit.mutate(request);
            }}
            disabled={busy}
            className="rounded bg-stone-900 px-3 py-1 font-medium text-white hover:bg-stone-700 disabled:bg-stone-400"
          >
            Policz optimum (CP-SAT)
          </button>
          <span className="text-xs text-stone-500">Dla porównania serwer liczy też ACS-LS z bieżącym ziarnem.</span>
        </div>
      )}

      {submit.error && <ApiProblem error={submit.error} />}
      {job.error && <ApiProblem error={job.error} />}
      {st && <JobProgress st={st} onCancel={() => cancel.mutate(st.job_id)} />}
      {st?.status === "done" && st.result && solved && <ExactView r={st.result} req={solved} />}
    </section>
  );
}

function JobProgress({ st, onCancel }: { st: JobStatus; onCancel: () => void }) {
  if (st.status === "done") return null;
  if (st.status === "failed") return <p className="text-sm text-red-700">Zadanie nie powiodło się: {st.error}</p>;
  if (st.status === "cancelled") return <p className="text-sm text-stone-500">Zadanie anulowane.</p>;
  if (st.status === "queued") {
    return (
      <p className="text-sm text-stone-600">
        W kolejce (pozycja {st.queue_position ?? 1})…{" "}
        <button className="text-blue-700 underline" onClick={onCancel}>
          anuluj
        </button>
      </p>
    );
  }
  const elapsed = st.elapsed_s ?? 0;
  return (
    <div className="space-y-1 text-sm">
      <div>
        Liczę: {Math.round(elapsed)} s z limitu {st.time_limit_s} s (CP-SAT kończy wcześniej, jeśli udowodni optimum).
      </div>
      <div className="h-2 w-full max-w-md rounded bg-stone-200">
        <div className="h-2 rounded bg-stone-900 transition-all" style={{ width: `${Math.min(100, (elapsed / st.time_limit_s) * 100)}%` }} />
      </div>
    </div>
  );
}

function ExactView({ r, req }: { r: ExactResult; req: ExactRequest }) {
  const t0 = parseHhmm(req.problem.start_time);
  const deadline = t0 + req.problem.budget_min;
  const end = Math.max(deadline, r.cpsat.summary.end_time, r.acs.summary.end_time);
  const optimal = r.cpsat_status === "OPTIMAL";
  return (
    <div className="space-y-3">
      <div className={`rounded px-3 py-2 text-sm ${optimal ? "bg-green-50 text-green-900" : "bg-amber-50 text-amber-900"}`}>
        {optimal
          ? "CP-SAT udowodnił optimum."
          : `CP-SAT nie udowodnił optimum w limicie czasu: to najlepsza znaleziona trasa, a optimum nie przekracza ${num(r.bound)}.`}{" "}
        Luka ACS-LS: <b>{num(r.gap_pct, 2)}%</b>
        {!optimal && ` (do górnego ograniczenia: ${num(r.bound_gap_pct, 2)}%)`}.
      </div>
      <table className="text-sm">
        <thead>
          <tr className="border-b border-stone-200 text-left text-xs uppercase tracking-wide text-stone-500">
            <th className="py-1 pr-6">Metoda</th>
            <th className="py-1 pr-6 text-right">Zysk</th>
            <th className="py-1 text-right">Czas [s]</th>
          </tr>
        </thead>
        <tbody>
          <tr className="border-b border-stone-100">
            <td className="py-1 pr-6">CP-SAT ({optimal ? "optimum" : "najlepsza znaleziona"})</td>
            <td className="py-1 pr-6 text-right tabular-nums">{num(r.cpsat_profit)}</td>
            <td className="py-1 text-right tabular-nums">{num(r.cpsat_time_s, 1)}</td>
          </tr>
          <tr>
            <td className="py-1 pr-6">ACS-LS</td>
            <td className="py-1 pr-6 text-right tabular-nums">{num(r.acs_profit)}</td>
            <td className="py-1 text-right tabular-nums">{num(r.acs_time_s, 2)}</td>
          </tr>
        </tbody>
      </table>
      {!r.feasible_continuous && (
        <p className="text-xs text-amber-800">
          Trasa CP-SAT narusza ograniczenia w modelu ciągłym: CP-SAT liczy czas co 0,1 min, a zysk co minutę (decyzja D10).
        </p>
      )}
      {(["cpsat", "acs"] as const).map((k) => (
        <div key={k}>
          <div className="text-xs font-medium">{k === "cpsat" ? "CP-SAT" : "ACS-LS"}</div>
          <Timeline
            visits={r[k].visits}
            startTime={t0}
            deadline={deadline}
            endTime={r[k].summary.end_time}
            rangeEnd={end}
            selected={null}
            onSelect={() => undefined}
          />
        </div>
      ))}
      <p className="text-[11px] text-stone-400">
        Oba zyski dotyczą planu porannego (zdarzenia znane o godzinie startu) i są ponownie policzone w evaluate.py.
      </p>
    </div>
  );
}
