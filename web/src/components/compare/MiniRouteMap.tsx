import { PathLayer, ScatterplotLayer, TextLayer } from "@deck.gl/layers";
import { useMemo } from "react";
import type { StartPoint, Visit } from "../../api/types";
import { crowdColor } from "../../lib/format";
import { DeckMap, type Pos, pos } from "../DeckMap";
import { ROUTE_COLOR, startLayer } from "../MapView";

/** Small route map for the comparison grid: route, visits coloured by crowd, start. */
export function MiniRouteMap({ start, visits }: { start: StartPoint; visits: Visit[] }) {
  const layers = useMemo(() => {
    const path: Pos[] = [pos(start), ...visits.map(pos), pos(start)];
    return [
      new PathLayer<Pos[]>({
        id: "route",
        data: [path],
        getPath: (d) => d,
        getColor: [...ROUTE_COLOR, 200],
        widthUnits: "pixels",
        getWidth: 2.5,
      }),
      new ScatterplotLayer<Visit>({
        id: "visits",
        data: visits,
        getPosition: pos,
        radiusUnits: "pixels",
        getRadius: 8,
        getFillColor: (v) => crowdColor(v.crowd),
        stroked: true,
        lineWidthUnits: "pixels",
        getLineWidth: 1.5,
        getLineColor: [255, 255, 255],
      }),
      new TextLayer<Visit>({
        id: "numbers",
        data: visits,
        getPosition: pos,
        getText: (_v, { index }) => String(index + 1),
        getSize: 10,
        fontWeight: 700,
        getColor: [28, 25, 23],
        getTextAnchor: "middle",
        getAlignmentBaseline: "center",
      }),
      startLayer(start),
    ];
  }, [start, visits]);
  const fitTo = useMemo(() => [pos(start), ...visits.map(pos)], [start, visits]);
  return <DeckMap layers={layers} fitTo={fitTo} />;
}
