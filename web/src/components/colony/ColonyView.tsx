import { useQuery } from "@tanstack/react-query";
import { type ReactNode, useCallback, useMemo, useState } from "react";
import { api } from "../../api/client";
import type { ExplainResponse, MetaResponse, SolveRequest, SolveResponse } from "../../api/types";
import { dayBins, frameAtIteration, phiGrid, phiMax } from "../../lib/colony";
import { num, parseHhmm } from "../../lib/format";
import { eventVenueIds } from "../../lib/scenario";
import { methodLabel } from "../../lib/labels";
import { ColonyMap } from "./ColonyMap";
import { ConvergenceChart } from "./ConvergenceChart";
import { ExplainPanel } from "./ExplainPanel";
import { PhiHeatmap } from "./PhiHeatmap";
import { Player } from "./Player";

interface Props {
  meta: MetaResponse;
  result: SolveResponse | undefined;
  solved: SolveRequest | null;
}

/** "How the colony thinks": replay of the recorded ACS run (docs/12-ui.md 12.5). */
export function ColonyView({ meta, result, solved }: Props) {
  if (!result || !solved) {
    return <Message>Najpierw zaplanuj trasę w panelu po lewej.</Message>;
  }
  if (!result.trace || result.trace.frames.length === 0) {
    return (
      <Message>
        Animacja kolonii jest dostępna dla metod ACS. Metoda „{methodLabel(result.method)}” nie ma kolonii mrówek:
        wybierz metodę ACS i zaplanuj trasę ponownie.
      </Message>
    );
  }
  return <Colony meta={meta} result={result} solved={solved} />;
}

function Colony({ meta, result, solved }: { meta: MetaResponse; result: SolveResponse; solved: SolveRequest }) {
  const trace = result.trace!;
  const frames = trace.frames;
  const instanceReq = { ...solved.instance, include: eventVenueIds(solved.problem.scenario?.events ?? []) };
  const inst = useQuery({
    queryKey: ["instance", instanceReq],
    queryFn: () => api.instance(instanceReq),
    staleTime: Infinity,
  });

  const t0 = parseHhmm(solved.problem.start_time);
  const t1 = t0 + solved.problem.budget_min;
  const bins = useMemo(() => dayBins(t0, t1, trace.bin_minutes), [t0, t1, trace.bin_minutes]);

  const [idx, setIdx] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [bin, setBin] = useState(bins[0] ?? 0);
  const [showAnts, setShowAnts] = useState(true);
  const [showEdges, setShowEdges] = useState(true);
  const [showBeforeLs, setShowBeforeLs] = useState(false);
  const [step, setStep] = useState<number | null>(null);
  const [explain, setExplain] = useState<ExplainResponse | null>(null);

  const frame = frames[Math.min(idx, frames.length - 1)];
  const phi = useMemo(() => phiGrid(trace, frame), [trace, frame]);
  const vmax = useMemo(() => Math.max(1, phiMax(phiGrid(trace, frames[frames.length - 1]), bins), phiMax(phi, bins)), [trace, frames, phi, bins]);
  const byNode = useMemo(() => new Map((inst.data?.venues ?? []).map((v) => [v.node, v])), [inst.data]);
  const label = useCallback((n: number) => (n === 0 ? "start" : (byNode.get(n)?.label ?? `#${n}`)), [byNode]);

  // a new frame changes the best route: the selected step no longer applies
  const goTo = useCallback((i: number) => {
    setIdx(i);
    setStep(null);
  }, []);
  const ants = frame.ant_profits;

  if (inst.isPending) return <Message>Wczytuję instancję…</Message>;
  if (inst.error || !inst.data) return <Message>Nie udało się wczytać instancji: {inst.error?.message}</Message>;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="relative min-h-[260px] flex-[3]">
        <ColonyMap
          inst={inst.data}
          frame={frame}
          phi={phi}
          phiBin={bin}
          phiVmax={vmax}
          binMinutes={trace.bin_minutes}
          showAnts={showAnts}
          showEdges={showEdges}
          showBeforeLs={showBeforeLs && !!frame.ls}
          explain={step !== null ? explain : null}
        />
        <div className="absolute right-12 top-3 z-10 space-y-1 rounded bg-white/90 px-2 py-1.5 text-xs shadow">
          <Toggle on={showEdges} set={setShowEdges} label="feromon τ" />
          <Toggle on={showAnts} set={setShowAnts} label="trasy mrówek" />
          <Toggle
            on={showBeforeLs}
            set={setShowBeforeLs}
            label={frame.ls ? "trasa przed przeszukiwaniem lokalnym" : "przeszukiwanie lokalne (brak w tej klatce)"}
            disabled={!frame.ls}
          />
        </div>
      </div>

      <Player frames={frames} idx={idx} playing={playing} speed={speed} onIdx={goTo} onPlaying={setPlaying} onSpeed={setSpeed} />

      <section className="flex-[2] space-y-4 overflow-y-auto bg-white p-4">
        <div className="flex flex-wrap gap-x-6 gap-y-1 text-sm">
          <span>
            Iteracja <b className="tabular-nums">{frame.it}</b> / {trace.iterations_total}
          </span>
          <span>
            najlepszy zysk <b className="tabular-nums">{num(frame.best_profit)}</b>
            {frame.improved && <span className="ml-1 text-green-700">↑ poprawa w tej iteracji</span>}
          </span>
          <span className="text-stone-500">
            mrówki: zysk {num(Math.min(...ants))}–{num(Math.max(...ants))}
          </span>
          {frame.ls && <span className="text-red-700">przeszukiwanie lokalne poprawiło trasę iteracji</span>}
        </div>

        <div className="grid gap-6 xl:grid-cols-2">
          <div className="space-y-4">
            <Block title="Zbieżność: najlepszy zysk po każdej iteracji">
              <ConvergenceChart history={trace.history} iteration={frame.it} onIteration={(it) => goTo(frameAtIteration(frames, it))} />
            </Block>
            <Block title="Antyferomon φ: miejsca × pora dnia (kliknij kolumnę, aby pokazać ją na mapie)">
              <PhiHeatmap
                phi={phi}
                bins={bins}
                binMinutes={trace.bin_minutes}
                selectedBin={bin}
                vmax={vmax}
                label={label}
                onBin={setBin}
              />
              <p className="mt-1 text-[11px] text-stone-400">
                {trace.phi_event.length === 0
                  ? `Antyferomon pochodzi tylko od mrówek: wizyty w tłoku C > θ = ${num(Number(meta.defaults.theta ?? 0.7), 1)}. `
                  : "Antyferomon pochodzi od zdarzeń scenariusza i od mrówek. "}
                W eksperymentach E1 i E13 antyferomon nie zmieniał tras (planista zna skutek zdarzeń dokładnie): porównaj z
                metodą „bez antyferomonu”.
              </p>
            </Block>
          </div>
          <Block title="Wyjaśnij krok mrówki">
            <ExplainPanel solved={solved} frame={frame} step={step} label={label} onStep={setStep} onResult={setExplain} />
          </Block>
        </div>
      </section>
    </div>
  );
}

function Toggle({ on, set, label, disabled }: { on: boolean; set: (v: boolean) => void; label: string; disabled?: boolean }) {
  return (
    <label className={`flex items-center gap-1.5 ${disabled ? "text-stone-400" : ""}`}>
      <input type="checkbox" checked={on && !disabled} disabled={disabled} onChange={(e) => set(e.target.checked)} />
      {label}
    </label>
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

function Message({ children }: { children: ReactNode }) {
  return <div className="flex flex-1 items-center justify-center p-6 text-center text-sm text-stone-600">{children}</div>;
}
