import type { PhiGrid } from "../../lib/colony";
import { phiAt, phiNodes, purple } from "../../lib/colony";
import { hhmm, num } from "../../lib/format";

interface Props {
  phi: PhiGrid;
  bins: number[]; // bins of the planned day
  binMinutes: number;
  selectedBin: number;
  vmax: number;
  label: (node: number) => string;
  onBin: (bin: number) => void;
}

const CELL_W = 18;
const CELL_H = 15;
const LEFT = 150;
const TOP = 18;

/** Antipheromone per venue and 30-min bin (docs 12.5). Click a column to show it on the map. */
export function PhiHeatmap({ phi, bins, binMinutes, selectedBin, vmax, label, onBin }: Props) {
  const nodes = phiNodes(phi, bins);
  if (nodes.length === 0) {
    return <p className="text-xs text-stone-500">W tej klatce żadne miejsce nie ma antyferomonu w godzinach planu.</p>;
  }
  const w = LEFT + bins.length * CELL_W + 4;
  const h = TOP + nodes.length * CELL_H + 2;
  const every = bins.length > 16 ? 4 : 2;
  return (
    <div className="overflow-x-auto">
      <svg width={w} height={h} className="select-none">
        {bins.map((b, c) =>
          c % every === 0 ? (
            <text key={b} x={LEFT + c * CELL_W} y={11} fontSize={10} fill="#78716c">
              {hhmm(b * binMinutes)}
            </text>
          ) : null,
        )}
        {nodes.map((n, r) => (
          <g key={n}>
            <text x={LEFT - 6} y={TOP + r * CELL_H + 11} fontSize={10} textAnchor="end" fill="#44403c">
              {label(n)}
            </text>
            {bins.map((b, c) => {
              const v = phiAt(phi, n, b);
              const [cr, cg, cb] = purple(v, vmax);
              return (
                <rect
                  key={b}
                  x={LEFT + c * CELL_W}
                  y={TOP + r * CELL_H}
                  width={CELL_W - 1}
                  height={CELL_H - 1}
                  fill={v > 0 ? `rgb(${cr},${cg},${cb})` : "#fafaf9"}
                  className="cursor-pointer"
                  onClick={() => onBin(b)}
                >
                  <title>{`${label(n)}, ${hhmm(b * binMinutes)}: φ = ${num(v, 2)}`}</title>
                </rect>
              );
            })}
          </g>
        ))}
        {bins.includes(selectedBin) && (
          <rect
            x={LEFT + bins.indexOf(selectedBin) * CELL_W - 1}
            y={TOP - 2}
            width={CELL_W + 1}
            height={nodes.length * CELL_H + 3}
            fill="none"
            stroke="#2563eb"
            strokeWidth={2}
            pointerEvents="none"
          />
        )}
      </svg>
    </div>
  );
}
