import { ScatterplotLayer, TextLayer } from "@deck.gl/layers";
import type { EventSpec, Venue } from "../api/types";
import type { EventType } from "../lib/scenario";

// Map markers of scenario events, shared by the Plan view (editor) and the Day view.

export interface EventMarker {
  id: number; // index in the scenario
  type: EventType;
  lat: number;
  lon: number;
  radius_m: number; // traffic area
  strong: boolean; // selected (editor) or active now (Day view)
  faded: boolean; // not yet announced (Day view, "show the truth")
}

export const EVENT_COLORS: Record<EventType, [number, number, number]> = {
  crowd_surge: [234, 88, 12],
  closure: [220, 38, 38],
  traffic: [190, 18, 60],
};

const GLYPH: Record<EventType, string> = { crowd_surge: "!", closure: "X", traffic: "" };

/** Markers from the editor events (venue events need the venue position from the instance). */
export function editorMarkers(events: EventSpec[], byVenueId: Map<string, Venue>, selected: number | null): EventMarker[] {
  const out: EventMarker[] = [];
  events.forEach((e, i) => {
    let lat: number | undefined;
    let lon: number | undefined;
    if (e.type === "traffic" && e.center) [lat, lon] = e.center;
    else if (e.venue) {
      const v = byVenueId.get(e.venue);
      if (v) [lat, lon] = [v.lat, v.lon];
    }
    if (lat === undefined || lon === undefined) return; // e.g. "@top:<Category>" from a YAML file
    out.push({ id: i, type: e.type, lat, lon, radius_m: e.radius_m ?? 0, strong: i === selected, faded: false });
  });
  return out;
}

export function eventLayers(markers: EventMarker[], idPrefix = "events") {
  const alpha = (m: EventMarker, a: number) => Math.round(m.faded ? a * 0.35 : a);
  const areas = markers.filter((m) => m.type === "traffic");
  const venues = markers.filter((m) => m.type !== "traffic");
  return [
    new ScatterplotLayer<EventMarker>({
      id: `${idPrefix}-areas`,
      data: areas,
      getPosition: (m) => [m.lon, m.lat],
      radiusUnits: "meters",
      getRadius: (m) => m.radius_m,
      getFillColor: (m) => [...EVENT_COLORS[m.type], alpha(m, m.strong ? 70 : 40)],
      stroked: true,
      lineWidthUnits: "pixels",
      getLineWidth: (m) => (m.strong ? 3 : 1.5),
      getLineColor: (m) => [...EVENT_COLORS[m.type], alpha(m, 230)],
      updateTriggers: { getFillColor: markers, getLineWidth: markers, getLineColor: markers },
    }),
    new ScatterplotLayer<EventMarker>({
      id: `${idPrefix}-venues`,
      data: venues,
      getPosition: (m) => [m.lon, m.lat],
      radiusUnits: "pixels",
      getRadius: (m) => (m.strong ? 19 : 15),
      filled: false,
      stroked: true,
      lineWidthUnits: "pixels",
      getLineWidth: (m) => (m.strong ? 4 : 2.5),
      getLineColor: (m) => [...EVENT_COLORS[m.type], alpha(m, 240)],
      updateTriggers: { getRadius: markers, getLineWidth: markers, getLineColor: markers },
    }),
    new TextLayer<EventMarker>({
      id: `${idPrefix}-glyphs`,
      data: venues,
      getPosition: (m) => [m.lon, m.lat],
      getText: (m) => GLYPH[m.type],
      getSize: 13,
      fontWeight: 700,
      getColor: (m) => [...EVENT_COLORS[m.type], alpha(m, 255)],
      getPixelOffset: [14, -14],
      getTextAnchor: "middle",
      getAlignmentBaseline: "center",
    }),
  ];
}
