import type { PickingInfo } from "@deck.gl/core";
import { GeoJsonLayer, PathLayer, ScatterplotLayer, TextLayer } from "@deck.gl/layers";
import { useCallback, useMemo } from "react";
import type { GeoJSON, StartPoint, Venue, Visit } from "../api/types";
import { crowdColor, hhmm, num } from "../lib/format";
import type { EventType } from "../lib/scenario";
import { DeckMap, type Pos, pos, STRAIGHT_LINES_NOTE } from "./DeckMap";
import { type EventMarker, eventLayers } from "./eventLayers";

export const ROUTE_COLOR: [number, number, number] = [37, 99, 235];

export interface PlaceTarget {
  venue_id?: string; // venue events: the clicked venue
  lat: number;
  lon: number;
}

interface Props {
  venues: Venue[];
  start: StartPoint | null; // current start point (settings): the black marker
  routeStart: StartPoint | null; // start point of the shown route (may be an older one)
  visits: Visit[];
  selected: number | null;
  picking: boolean;
  placing: EventType | null;
  events: EventMarker[];
  manhattan?: GeoJSON | null;
  onSelect: (node: number | null) => void;
  onPickStart: (lat: number, lon: number) => void;
  onPlace: (target: PlaceTarget) => void;
}

/** Plan view map: venues, route coloured by crowd, start point, events; custom start and event
 * placement by clicking. */
export function MapView(props: Props) {
  const { venues, start, routeStart, visits, selected, picking, placing, events, manhattan } = props;
  const { onSelect, onPickStart, onPlace } = props;
  const venuePick = placing !== null && placing !== "traffic"; // click a venue
  const areaPick = picking || placing === "traffic"; // click anywhere

  const layers = useMemo(() => {
    const onRoute = new Set(visits.map((v) => v.node));
    const from = routeStart ?? start;
    const routePath: Pos[] = from ? [pos(from), ...visits.map(pos), pos(from)] : visits.map(pos);
    return [
      manhattan && manhattanLayer(manhattan, areaPick),
      ...eventLayers(events),
      new ScatterplotLayer<Venue>({
        id: "venues",
        data: venues.filter((v) => !onRoute.has(v.node)),
        getPosition: pos,
        radiusUnits: "pixels",
        getRadius: (v) => (venuePick ? 5 + 4 * v.w : 3 + 4 * v.w),
        getFillColor: (v) => (v.node === selected ? [28, 25, 23, 255] : [120, 113, 108, venuePick ? 220 : 150]),
        pickable: !areaPick,
        updateTriggers: { getFillColor: [selected, venuePick], getRadius: venuePick },
      }),
      new PathLayer<{ path: Pos[] }>({
        id: "route",
        data: routePath.length > 1 ? [{ path: routePath }] : [],
        getPath: (d) => d.path,
        getColor: [...ROUTE_COLOR, 200],
        widthUnits: "pixels",
        getWidth: 3,
        jointRounded: true,
        capRounded: true,
      }),
      new ScatterplotLayer<Visit>({
        id: "visits",
        data: visits,
        getPosition: pos,
        radiusUnits: "pixels",
        getRadius: (v) => (v.node === selected ? 13 : 10),
        getFillColor: (v) => crowdColor(v.crowd),
        stroked: true,
        lineWidthUnits: "pixels",
        getLineWidth: (v) => (v.node === selected ? 3 : 2),
        getLineColor: (v) => (v.node === selected ? [28, 25, 23] : [255, 255, 255]),
        pickable: !areaPick,
        updateTriggers: { getRadius: selected, getLineWidth: selected, getLineColor: selected },
      }),
      new TextLayer<Visit>({
        id: "visit-numbers",
        data: visits,
        getPosition: pos,
        getText: (_v, { index }) => String(index + 1),
        getSize: 12,
        fontWeight: 700,
        getColor: [28, 25, 23],
        getTextAnchor: "middle",
        getAlignmentBaseline: "center",
      }),
      start && startLayer(start),
    ];
  }, [venues, start, routeStart, visits, selected, areaPick, venuePick, events, manhattan]);

  const onClick = useCallback(
    (info: PickingInfo) => {
      const [lon, lat] = info.coordinate ?? [];
      if (picking) {
        if (lat !== undefined) onPickStart(lat, lon);
        return;
      }
      if (placing === "traffic") {
        if (lat !== undefined) onPlace({ lat, lon });
        return;
      }
      const obj = info.object as Venue | Visit | undefined;
      if (placing) {
        if (obj?.venue_id) onPlace({ venue_id: obj.venue_id, lat: obj.lat, lon: obj.lon });
        return; // a click next to a venue keeps the placing mode
      }
      onSelect(obj ? obj.node : null);
    },
    [picking, placing, onPickStart, onPlace, onSelect],
  );
  const getCursor = useCallback(
    ({ isHovering }: { isHovering: boolean }) => (areaPick ? "crosshair" : isHovering ? "pointer" : "grab"),
    [areaPick],
  );
  // zoom only when the route changes, not when the selection or the start point changes
  const fitTo = useMemo(
    () => (visits.length ? [...visits.map(pos), ...(routeStart ? [pos(routeStart)] : [])] : null),
    [visits],
  );
  const banner = picking
    ? "Kliknij na mapie punkt startu (na Manhattanie)"
    : placing === "traffic"
      ? "Kliknij środek obszaru utrudnienia w ruchu"
      : placing
        ? "Kliknij miejsce (punkt na mapie), którego dotyczy zdarzenie"
        : null;

  return (
    <DeckMap layers={layers} onClick={onClick} getCursor={getCursor} getTooltip={tooltip} fitTo={fitTo}>
      {banner && (
        <div className="absolute left-1/2 top-3 z-10 -translate-x-1/2 rounded bg-blue-600 px-3 py-1 text-sm text-white shadow">
          {banner}
        </div>
      )}
      <CrowdLegend />
    </DeckMap>
  );
}

function tooltip({ object, layer }: PickingInfo) {
  if (!object || !layer) return null;
  if (layer.id === "visits") {
    const v = object as Visit;
    return {
      text: `${v.label}\n${hhmm(v.arrival)}–${hhmm(v.depart)}\ntłok ${num(v.crowd, 2)}, zysk ${num(v.profit)}`,
    };
  }
  if (layer.id === "venues") {
    const v = object as Venue;
    return { text: `${v.label}\nwaga w = ${num(v.w, 2)}, pobyt ${v.stay_min} min` };
  }
  return null;
}

export function manhattanLayer(manhattan: GeoJSON, filled = false) {
  return new GeoJsonLayer({
    id: "manhattan",
    data: manhattan as never,
    stroked: true,
    filled,
    getFillColor: [37, 99, 235, 18],
    getLineColor: [120, 113, 108, 140],
    lineWidthUnits: "pixels",
    getLineWidth: 1,
  });
}

export function startLayer(start: StartPoint) {
  return new ScatterplotLayer<StartPoint>({
    id: "start",
    data: [start],
    getPosition: pos,
    radiusUnits: "pixels",
    getRadius: 9,
    getFillColor: [28, 25, 23],
    stroked: true,
    lineWidthUnits: "pixels",
    getLineWidth: 3,
    getLineColor: [255, 255, 255],
  });
}

function CrowdLegend() {
  return (
    <div className="absolute bottom-6 left-3 z-10 rounded bg-white/90 px-2 py-1 text-xs shadow">
      <div className="mb-1 font-medium">Tłok w chwili przybycia</div>
      <div
        className="h-2 w-40 rounded"
        style={{ background: "linear-gradient(90deg, rgb(22,163,74), rgb(234,179,8), rgb(220,38,38))" }}
      />
      <div className="flex w-40 justify-between text-stone-500">
        <span>0</span>
        <span>0,5</span>
        <span>1</span>
      </div>
      <div className="mt-1 w-40 text-[10px] leading-tight text-stone-500">{STRAIGHT_LINES_NOTE}</div>
    </div>
  );
}
