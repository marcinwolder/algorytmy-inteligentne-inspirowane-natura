import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { api } from "../../api/client";
import type { ExplainResponse, SolveRequest, TraceFrame } from "../../api/types";
import { crowdColor, hhmm, num, pct, rgbCss, textOn } from "../../lib/format";

interface Props {
  solved: SolveRequest; // the request of the shown run
  frame: TraceFrame;
  step: number | null; // 0-based decision index; route.length = the return to the start
  label: (node: number) => string;
  onStep: (step: number | null) => void;
  onResult: (r: ExplainResponse | null) => void;
}

const ROWS = 10;

/** "Explain a step": candidates and probabilities of one ant decision (docs 12.5, 12.8). */
export function ExplainPanel({ solved, frame, step, label, onStep, onResult }: Props) {
  const route = frame.best_route;
  const [all, setAll] = useState(false);
  const q = useQuery({
    queryKey: ["explain", solved, frame.it, route, step],
    queryFn: () =>
      api.explain({
        ...solved,
        iteration: frame.it,
        prefix: route.slice(0, step ?? 0),
        next: step !== null && step < route.length ? route[step] : null,
      }),
    enabled: step !== null,
    staleTime: Infinity,
    retry: false,
  });
  const data = step !== null ? q.data : undefined;
  useEffect(() => onResult(data ?? null), [data, onResult]);

  const from = (k: number) => (k === 0 ? "start" : `#${route[k - 1]}`);
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-1">
        {[...route, null].map((n, k) => (
          <button
            key={k}
            onClick={() => onStep(step === k ? null : k)}
            className={`rounded border px-2 py-0.5 text-xs ${step === k ? "border-blue-600 bg-blue-600 text-white" : "border-stone-300 bg-white hover:bg-stone-100"}`}
            title={n === null ? "Dlaczego mrówka kończy trasę" : `Wybór ${k + 1}. miejsca`}
          >
            {from(k)} → {n === null ? "powrót" : `#${n}`}
          </button>
        ))}
      </div>

      {step === null && (
        <p className="text-xs text-stone-500">
          Wybierz krok najlepszej trasy z tej klatki, aby zobaczyć, z jakich miejsc mrówka wybierała i z jakim
          prawdopodobieństwem.
        </p>
      )}
      {step !== null && q.isPending && <p className="text-xs text-stone-500">Odtwarzam stan kolonii…</p>}
      {step !== null && q.error && <p className="text-xs text-red-700">{q.error.message}</p>}
      {data && <ExplainTable data={data} all={all} onAll={setAll} label={label} />}
    </div>
  );
}

function ExplainTable({
  data,
  all,
  onAll,
  label,
}: {
  data: ExplainResponse;
  all: boolean;
  onAll: (v: boolean) => void;
  label: (node: number) => string;
}) {
  const maxW = Math.max(...data.candidates.map((c) => c.weight), 0);
  const chosen = data.candidates.find((c) => c.chosen);
  const rows = all ? data.candidates : data.candidates.slice(0, ROWS);
  const extraChosen = chosen && !rows.includes(chosen) ? [chosen] : [];
  return (
    <div className="space-y-2">
      <p className="text-xs leading-relaxed text-stone-600">
        Krok {data.step}: mrówka jest w <b>{data.current_node === 0 ? "punkcie startu" : label(data.current_node)}</b> o{" "}
        {data.current_hhmm}. Z prawdopodobieństwem q₀ = {num(data.q0, 2)} bierze miejsce o największej wadze (★), w
        przeciwnym razie losuje proporcjonalnie do wagi = τ · η<sup>β</sup> · (1 + φ)<sup>−γ</sup>, gdzie η = zysk na
        minutę, β = {num(data.beta, 1)}, γ = {num(data.gamma, 1)}.
      </p>
      {data.ends_route ? (
        <p className="rounded bg-stone-100 px-2 py-1 text-xs">
          Żadne miejsce nie mieści się w budżecie albo nie daje zysku: mrówka wraca do punktu startu.
        </p>
      ) : (
        <table className="w-full text-xs">
          <thead>
            <tr className="border-b border-stone-200 text-left text-[10px] uppercase tracking-wide text-stone-500">
              <th className="py-1 pr-2">Miejsce</th>
              <th className="py-1 pr-2">Przybycie</th>
              <th className="py-1 pr-2 text-right">Tłok</th>
              <th className="py-1 pr-2 text-right" title="zysk na minutę">η</th>
              <th className="py-1 pr-2 text-right" title="feromon względem τ₀">τ/τ₀</th>
              <th className="py-1 pr-2 text-right" title="antyferomon">φ</th>
              <th className="py-1 pr-2 text-right" title="waga względem największej">waga</th>
              <th className="py-1 text-right" title="(1 − q₀)·P(losowanie) + q₀·[★]">P(wybór)</th>
            </tr>
          </thead>
          <tbody>
            {[...rows, ...extraChosen].map((c) => {
              const col = crowdColor(c.crowd);
              return (
                <tr key={c.node} className={`border-b border-stone-100 ${c.chosen ? "bg-blue-50" : ""}`}>
                  <td className="py-0.5 pr-2">
                    {c.greedy_pick && <span title="największa waga">★ </span>}
                    {c.chosen && <span title="ten wybór jest na najlepszej trasie" className="text-blue-700">✓ </span>}
                    {c.label}
                  </td>
                  <td className="py-0.5 pr-2 tabular-nums">{hhmm(c.arrival)}</td>
                  <td className="py-0.5 pr-2 text-right">
                    <span className="rounded px-1 tabular-nums" style={{ background: rgbCss(col), color: textOn(col) }}>
                      {num(c.crowd, 2)}
                    </span>
                  </td>
                  <td className="py-0.5 pr-2 text-right tabular-nums">{c.eta.toPrecision(3)}</td>
                  <td className="py-0.5 pr-2 text-right tabular-nums">{num(c.tau_rel, 2)}</td>
                  <td className="py-0.5 pr-2 text-right tabular-nums">{num(c.phi, 2)}</td>
                  <td className="py-0.5 pr-2 text-right tabular-nums">{maxW > 0 ? pct(c.weight / maxW) : "–"}</td>
                  <td className="py-0.5 text-right">
                    <div className="flex items-center justify-end gap-1">
                      <div className="h-2 rounded bg-green-600" style={{ width: `${Math.round(48 * c.p_total)}px` }} />
                      <span className="w-10 tabular-nums">{pct(c.p_total, 1)}</span>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      {data.candidates.length > ROWS && (
        <button className="text-xs text-blue-700 hover:underline" onClick={() => onAll(!all)}>
          {all ? "pokaż mniej" : `pokaż wszystkich kandydatów (${data.candidates.length})`}
        </button>
      )}
      <p className="text-[11px] text-stone-400">
        Stan kolonii z początku iteracji {data.iteration} (odtworzony z tym samym ziarnem), bez lokalnych aktualizacji
        feromonu przez wcześniejsze mrówki tej iteracji. Najlepsza trasa mogła powstać w jednej z wcześniejszych
        iteracji albo po przeszukiwaniu lokalnym, więc wybór ✓ nie musi być najbardziej prawdopodobny. Zielone kółka na
        mapie: kandydaci (rozmiar = prawdopodobieństwo).
      </p>
    </div>
  );
}
