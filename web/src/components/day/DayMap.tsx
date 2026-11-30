import type { PickingInfo } from "@deck.gl/core";
import { PathLayer, ScatterplotLayer, TextLayer } from "@deck.gl/layers";
import { useCallback, useMemo } from "react";
import type { DayResponse, InstanceResponse, Venue } from "../../api/types";
import { nodePositions, type Pos, routePath } from "../../lib/colony";
import { activePlan, crowdAt, eventActive, eventVisible, userAt } from "../../lib/day";
import { crowdColor, hhmm, num } from "../../lib/format";
import { DeckMap, STRAIGHT_LINES_NOTE } from "../DeckMap";
import { type EventMarker, eventLayers } from "../eventLayers";
import { ROUTE_COLOR, startLayer } from "../MapView";

interface Props {
  inst: InstanceResponse;
  day: DayResponse;
  t: number;
  truth: boolean; // show events before they are announced
}

/** The day at clock time t: crowd now, plan in force, the route so far, the user, the events. */
export function DayMap({ inst, day, t, truth }: Props) {
  const positions = useMemo(() => nodePositions(inst), [inst]);
  const start = useMemo<Pos>(() => [day.start.lon, day.start.lat], [day]);
  const visits = day.final.visits;
  const user = userAt(visits, start, day.start_time, day.final.summary.end_time, t);
  const k = activePlan(day.plans, t);
  const plan = day.plans[k];
  const previous = k > 0 ? day.plans[k - 1] : null;

  const layers = useMemo(() => {
    const trail: Pos[] = [start, ...visits.filter((v) => v.arrival <= t).map((v) => [v.lon, v.lat] as Pos), user.pos];
    const markers: EventMarker[] = day.events
      .filter((e) => e.lat !== null && e.lon !== null && eventVisible(e, t, truth))
      .map((e) => ({
        id: e.index,
        type: e.type,
        lat: e.lat as number,
        lon: e.lon as number,
        radius_m: e.radius_m,
        strong: eventActive(e, t),
        faded: !eventVisible(e, t, false),
      }));
    return [
      new ScatterplotLayer<Venue>({
        id: "venues",
        data: inst.venues,
        getPosition: (v) => [v.lon, v.lat],
        radiusUnits: "pixels",
        getRadius: (v) => 3 + 3 * v.w,
        getFillColor: (v) => [...crowdColor(crowdAt(day.crowd, v.node, t)), 190],
        pickable: true,
        updateTriggers: { getFillColor: t },
      }),
      ...eventLayers(markers, "day-events"),
      previous &&
        new PathLayer<Pos[]>({
          id: "previous-plan",
          data: [routePath(previous.route, positions)],
          getPath: (d) => d,
          getColor: [120, 113, 108, 150],
          widthUnits: "pixels",
          getWidth: 2.5,
        }),
      new PathLayer<Pos[]>({
        id: "plan",
        data: [routePath(plan.route, positions)],
        getPath: (d) => d,
        getColor: [...ROUTE_COLOR, 170],
        widthUnits: "pixels",
        getWidth: 3,
        jointRounded: true,
      }),
      new PathLayer<Pos[]>({
        id: "trail",
        data: [trail],
        getPath: (d) => d,
        getColor: [28, 25, 23, 230],
        widthUnits: "pixels",
        getWidth: 4,
        jointRounded: true,
        capRounded: true,
      }),
      new TextLayer<number>({
        id: "plan-numbers",
        data: plan.route,
        getPosition: (n) => positions.get(n) as Pos,
        getText: (_n, { index }) => String(index + 1),
        getSize: 11,
        fontWeight: 700,
        getColor: [255, 255, 255],
        background: true,
        getBackgroundColor: [...ROUTE_COLOR, 230],
        backgroundPadding: [3, 1],
        getPixelOffset: [0, -16],
        getTextAnchor: "middle",
        getAlignmentBaseline: "center",
      }),
      startLayer(day.start),
      new ScatterplotLayer<Pos>({
        id: "user",
        data: [user.pos],
        getPosition: (p) => p,
        radiusUnits: "pixels",
        getRadius: 9,
        getFillColor: [37, 99, 235],
        stroked: true,
        lineWidthUnits: "pixels",
        getLineWidth: 3,
        getLineColor: [255, 255, 255],
      }),
    ];
  }, [inst, day, t, truth, positions, plan, previous, visits, user.pos, start]);

  const getTooltip = useCallback(
    ({ object, layer }: PickingInfo) => {
      if (!object || !layer || layer.id !== "venues") return null;
      const v = object as Venue;
      return { text: `${v.label}\ntłok o ${hhmm(t)}: ${num(crowdAt(day.crowd, v.node, t), 2)}` };
    },
    [day, t],
  );
  const fitTo = useMemo(() => [...positions.values()], [positions]);

  return (
    <DeckMap layers={layers} getTooltip={getTooltip} fitTo={fitTo}>
      <div className="absolute bottom-6 left-3 z-10 space-y-1 rounded bg-white/90 px-2 py-1.5 text-xs shadow">
        <div className="flex items-center gap-2">
          <span className="inline-block h-3 w-3 rounded-full border-2 border-white bg-blue-600 shadow" /> użytkownik
        </div>
        <Line color="rgb(28,25,23)" label="przebyta trasa" />
        <Line color="rgba(37,99,235,0.7)" label={plan.kind === "morning" ? "plan poranny" : `plan z ${plan.t_hhmm}`} />
        {previous && <Line color="rgba(120,113,108,0.6)" label="poprzedni plan" />}
        <div className="text-stone-500">kolor miejsc: tłok o {hhmm(t)}</div>
        <div className="w-48 text-[10px] leading-tight text-stone-500">{STRAIGHT_LINES_NOTE}</div>
      </div>
    </DeckMap>
  );
}

function Line({ color, label }: { color: string; label: string }) {
  return (
    <div className="flex items-center gap-2">
      <span className="inline-block h-1 w-6" style={{ background: color }} />
      {label}
    </div>
  );
}
