import { useMemo } from "react";
import { CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { downsample } from "../../lib/colony";
import { num } from "../../lib/format";

interface Props {
  history: number[]; // best profit after each iteration
  iteration: number; // current frame
  onIteration: (it: number) => void;
}

/** Best profit per iteration (E2) with the player position. Click = jump to that iteration. */
export function ConvergenceChart({ history, iteration, onIteration }: Props) {
  const data = useMemo(() => downsample(history), [history]);
  return (
    <div className="h-36">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart
          data={data}
          margin={{ top: 6, right: 12, bottom: 0, left: -8 }}
          onClick={(s: { activeLabel?: number | string } | null) => {
            if (s?.activeLabel !== undefined) onIteration(Number(s.activeLabel));
          }}
        >
          <CartesianGrid stroke="#f5f5f4" />
          <XAxis dataKey="it" type="number" domain={[1, Math.max(1, history.length)]} fontSize={11} />
          <YAxis domain={["dataMin", "dataMax"]} fontSize={11} tickFormatter={(v: number) => num(v, 2)} width={48} />
          <Tooltip formatter={(v) => [num(Number(v), 4), "najlepszy zysk"]} labelFormatter={(it) => `iteracja ${it}`} />
          <ReferenceLine x={iteration} stroke="#2563eb" strokeWidth={2} />
          <Line type="stepAfter" dataKey="p" stroke="#1c1917" dot={false} strokeWidth={2} isAnimationActive={false} />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}
