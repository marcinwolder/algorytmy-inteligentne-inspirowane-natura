import type { PickingInfo } from "@deck.gl/core";
import { LineLayer, PathLayer, ScatterplotLayer, TextLayer } from "@deck.gl/layers";
import { useCallback, useMemo } from "react";
import type { ExplainResponse, InstanceResponse, TraceFrame, Venue } from "../../api/types";
import { type PhiGrid, type Pos, nodePositions, phiAt, purple, routePath } from "../../lib/colony";
import { hhmm, num } from "../../lib/format";
import { DeckMap, STRAIGHT_LINES_NOTE } from "../DeckMap";
import { startLayer } from "../MapView";

export const EDGE_COLOR: [number, number, number] = [217, 119, 6]; // pheromone: amber
const BEST_COLOR: [number, number, number] = [28, 25, 23];
const BEFORE_LS_COLOR: [number, number, number] = [220, 38, 38];

interface Props {
  inst: InstanceResponse;
  frame: TraceFrame;
  phi: PhiGrid;
  phiBin: number;
  phiVmax: number;
  binMinutes: number;
  showAnts: boolean;
  showEdges: boolean;
  showBeforeLs: boolean;
  explain: ExplainResponse | null;
  startNode?: number; // replanning starts at the last visited venue
}

/** Colony state in one frame: pheromone edges, ant routes, best route, antipheromone. */
export function ColonyMap(p: Props) {
  const { inst, frame, phi, phiBin, phiVmax, binMinutes, showAnts, showEdges, showBeforeLs, explain } = p;
  const startNode = p.startNode ?? 0;
  const positions = useMemo(() => nodePositions(inst), [inst]);
  const byNode = useMemo(() => new Map(inst.venues.map((v) => [v.node, v])), [inst]);

  const layers = useMemo(() => {
    const edges = frame.edges.filter(([i, j]) => positions.has(i) && positions.has(j));
    const best = routePath(frame.best_route, positions, startNode);
    const before = frame.ls && showBeforeLs ? routePath(frame.ls.before, positions, startNode) : null;
    const cand = explain ? new Map(explain.candidates.map((c) => [c.node, c])) : null;
    return [
      new ScatterplotLayer<Venue>({
        id: "venues",
        data: inst.venues,
        getPosition: (v) => [v.lon, v.lat],
        radiusUnits: "pixels",
        getRadius: (v) => (phiAt(phi, v.node, phiBin) > 0 ? 7 : 3 + 3 * v.w),
        getFillColor: (v) => {
          const f = phiAt(phi, v.node, phiBin);
          return f > 0 ? purple(f, phiVmax) : [120, 113, 108, 140];
        },
        stroked: true,
        lineWidthUnits: "pixels",
        getLineWidth: (v) => (phiAt(phi, v.node, phiBin) > 0 ? 1 : 0),
        getLineColor: [126, 34, 234],
        pickable: true,
        updateTriggers: { getFillColor: [phi, phiBin, phiVmax], getRadius: [phi, phiBin], getLineWidth: [phi, phiBin] },
      }),
      showEdges &&
        new LineLayer<[number, number, number]>({
          id: "edges",
          data: edges,
          getSourcePosition: ([i]) => positions.get(i) as Pos,
          getTargetPosition: ([, j]) => positions.get(j) as Pos,
          getColor: ([, , w]) => [...EDGE_COLOR, Math.round(50 + 190 * w)],
          widthUnits: "pixels",
          getWidth: ([, , w]) => 1 + 7 * w,
        }),
      showAnts &&
        new PathLayer<number[]>({
          id: "ants",
          data: frame.ants,
          getPath: (r) => routePath(r, positions, startNode),
          getColor: [87, 83, 78, 90],
          widthUnits: "pixels",
          getWidth: 1.5,
        }),
      before &&
        new PathLayer<Pos[]>({
          id: "before-ls",
          data: [before],
          getPath: (d) => d,
          getColor: [...BEFORE_LS_COLOR, 220],
          widthUnits: "pixels",
          getWidth: 3,
        }),
      new PathLayer<Pos[]>({
        id: "best",
        data: best.length > 1 ? [best] : [],
        getPath: (d) => d,
        getColor: [...BEST_COLOR, 230],
        widthUnits: "pixels",
        getWidth: 3.5,
        jointRounded: true,
      }),
      cand &&
        new ScatterplotLayer<[number, number]>({
          id: "candidates",
          data: [...cand.values()].map((c) => [c.node, c.p_total] as [number, number]),
          getPosition: ([n]) => positions.get(n) as Pos,
          radiusUnits: "pixels",
          getRadius: ([, pr]) => 8 + 22 * Math.sqrt(pr),
          filled: false,
          stroked: true,
          lineWidthUnits: "pixels",
          getLineWidth: 2.5,
          getLineColor: [22, 163, 74, 230],
        }),
      new TextLayer<number>({
        id: "best-numbers",
        data: frame.best_route,
        getPosition: (n) => positions.get(n) as Pos,
        getText: (_n, { index }) => String(index + 1),
        getSize: 12,
        fontWeight: 700,
        getColor: [255, 255, 255],
        getTextAnchor: "middle",
        getAlignmentBaseline: "center",
        background: true,
        getBackgroundColor: [28, 25, 23, 230],
        backgroundPadding: [3, 1],
      }),
      startLayer(inst.start),
    ];
  }, [inst, frame, phi, phiBin, phiVmax, showAnts, showEdges, showBeforeLs, explain, positions, startNode]);

  const getTooltip = useCallback(
    ({ object, layer }: PickingInfo) => {
      if (!object || !layer || layer.id !== "venues") return null;
      const v = byNode.get((object as Venue).node);
      if (!v) return null;
      const f = phiAt(phi, v.node, phiBin);
      return {
        text: `${v.label}\nφ o ${hhmm(phiBin * binMinutes)}: ${num(f, 2)}${frame.best_route.includes(v.node) ? "\nna najlepszej trasie" : ""}`,
      };
    },
    [byNode, phi, phiBin, binMinutes, frame],
  );
  // zoom once per run, not per frame
  const fitTo = useMemo(() => [...positions.values()], [positions]);

  return (
    <DeckMap layers={layers} getTooltip={getTooltip} fitTo={fitTo}>
      <ColonyLegend binLabel={hhmm(phiBin * binMinutes)} />
    </DeckMap>
  );
}

function ColonyLegend({ binLabel }: { binLabel: string }) {
  return (
    <div className="absolute bottom-6 left-3 z-10 space-y-1 rounded bg-white/90 px-2 py-1.5 text-xs shadow">
      <LegendLine color="rgb(28,25,23)" width={3} label="najlepsza trasa do tej pory" />
      <LegendLine color="rgba(217,119,6,0.85)" width={5} label="feromon τ (grubość = siła)" />
      <LegendLine color="rgba(87,83,78,0.5)" width={1.5} label="trasy mrówek w tej iteracji" />
      <div className="flex items-center gap-2">
        <span className="inline-block h-3 w-3 rounded-full border border-purple-600" style={{ background: "rgb(126,34,234)" }} />
        antyferomon φ o {binLabel}
      </div>
      <div className="w-52 text-[10px] leading-tight text-stone-500">{STRAIGHT_LINES_NOTE}</div>
    </div>
  );
}

function LegendLine({ color, width, label }: { color: string; width: number; label: string }) {
  return (
    <div className="flex items-center gap-2">
      <span className="inline-block w-6" style={{ height: width, background: color }} />
      {label}
    </div>
  );
}
