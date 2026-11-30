import type { Visit } from "../api/types";
import { crowdColor, hhmm, num, rgbCss, textOn } from "../lib/format";

interface Props {
  visits: Visit[];
  selected: number | null;
  onSelect: (node: number | null) => void;
}

export function VisitsTable({ visits, selected, onSelect }: Props) {
  if (visits.length === 0) return <p className="text-sm text-stone-500">Trasa nie ma wizyt.</p>;
  return (
    <table className="w-full text-sm">
      <thead>
        <tr className="border-b border-stone-200 text-left text-xs uppercase tracking-wide text-stone-500">
          <th className="py-1 pr-2">#</th>
          <th className="py-1 pr-2">Godzina</th>
          <th className="py-1 pr-2">Miejsce</th>
          <th className="py-1 pr-2 text-right">Tłok</th>
          <th className="py-1 text-right">Zysk</th>
        </tr>
      </thead>
      <tbody>
        {visits.map((v, i) => {
          const c = crowdColor(v.crowd);
          const isSel = v.node === selected;
          return (
            <tr
              key={v.node}
              onClick={() => onSelect(isSel ? null : v.node)}
              className={`cursor-pointer border-b border-stone-100 ${isSel ? "bg-blue-50" : "hover:bg-stone-50"}`}
            >
              <td className="py-1 pr-2 font-medium">{i + 1}</td>
              <td className="py-1 pr-2 tabular-nums">
                {hhmm(v.arrival)}–{hhmm(v.depart)}
              </td>
              <td className="py-1 pr-2">
                <div>{v.category}</div>
                <div className="font-mono text-[10px] text-stone-400" title="Foursquare Venue ID">
                  #{v.node} · {v.venue_id}
                </div>
              </td>
              <td className="py-1 pr-2 text-right">
                <span
                  className="rounded px-1.5 py-0.5 tabular-nums"
                  style={{ background: rgbCss(c), color: textOn(c) }}
                >
                  {num(v.crowd, 2)}
                </span>
              </td>
              <td className="py-1 text-right tabular-nums">{num(v.profit)}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
