import { useMemo, useState } from "react";
import type { DayPlan, InstanceResponse } from "../../api/types";
import { dayBins, phiGrid, phiMax } from "../../lib/colony";
import { num } from "../../lib/format";
import { ColonyMap } from "../colony/ColonyMap";
import { ConvergenceChart } from "../colony/ConvergenceChart";
import { Player } from "../colony/Player";

interface Props {
  inst: InstanceResponse;
  plan: DayPlan;
  deadline: number;
  warm: boolean;
  onClose: () => void;
}

/** Iterations of one (re)planning: the colony on the sub-problem (docs/12-ui.md 12.5). */
export function ReplanReplay({ inst, plan, deadline, warm, onClose }: Props) {
  const trace = plan.trace!;
  const frames = trace.frames;
  const [idx, setIdx] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  const frame = frames[Math.min(idx, frames.length - 1)];
  const t0 = plan.start_time ?? plan.t;
  const bins = useMemo(() => dayBins(t0, deadline, trace.bin_minutes), [t0, deadline, trace.bin_minutes]);
  const phi = useMemo(() => phiGrid(trace, frame), [trace, frame]);
  const vmax = Math.max(1, phiMax(phi, bins));
  const startNode = plan.start_node ?? 0;

  return (
    <div className="rounded border border-stone-300 bg-white">
      <div className="flex items-center justify-between border-b border-stone-200 px-3 py-1.5 text-sm">
        <span>
          <b>{plan.kind === "morning" ? "Plan poranny" : `Ponowne planowanie o ${plan.t_hhmm}`}</b>:{" "}
          {plan.kind === "morning" ? "pełna instancja" : `podproblem od ${startNode === 0 ? "punktu startu" : `#${startNode}`}`},{" "}
          {trace.iterations_total} iteracji
          {plan.kind === "replan" && (warm ? ", ciepły start (feromon z poprzedniego planu)" : ", zimny start")}
        </span>
        <button onClick={onClose} className="text-stone-400 hover:text-stone-700" aria-label="Zamknij">
          ✕
        </button>
      </div>
      <div className="h-72">
        <ColonyMap
          inst={inst}
          frame={frame}
          phi={phi}
          phiBin={bins[0] ?? 0}
          phiVmax={vmax}
          binMinutes={trace.bin_minutes}
          showAnts
          showEdges
          showBeforeLs={false}
          explain={null}
          startNode={startNode}
        />
      </div>
      <Player frames={frames} idx={idx} playing={playing} speed={speed} onIdx={setIdx} onPlaying={setPlaying} onSpeed={setSpeed} />
      <div className="grid gap-4 p-3 md:grid-cols-[1fr_220px]">
        <ConvergenceChart history={trace.history} iteration={frame.it} onIteration={(it) => setIdx(Math.max(0, frames.findIndex((f) => f.it >= it)))} />
        <div className="space-y-1 text-xs text-stone-600">
          <div>
            iteracja <b>{frame.it}</b> / {trace.iterations_total}
          </div>
          <div>
            najlepszy zysk nowej części: <b>{num(frame.best_profit)}</b>
          </div>
          {plan.committed.length > 0 && (
            <div className="text-stone-500">
              Już odwiedzone miejsca ({plan.committed.length}) są poza podproblemem; trasa mrówek zaczyna się w ostatnim z
              nich.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
