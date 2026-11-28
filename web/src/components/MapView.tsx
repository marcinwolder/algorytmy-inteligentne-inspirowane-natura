import type { PickingInfo } from "@deck.gl/core";
import { GeoJsonLayer, PathLayer, ScatterplotLayer, TextLayer } from "@deck.gl/layers";
import { MapboxOverlay } from "@deck.gl/mapbox";
import maplibregl from "maplibre-gl";
import { useEffect, useRef } from "react";
import type { GeoJSON, StartPoint, Venue, Visit } from "../api/types";
import { crowdColor, hhmm, num } from "../lib/format";

// Vector style without an API key; override with VITE_MAP_STYLE (docs/12-ui.md 12.4).
const MAP_STYLE: string =
  import.meta.env.VITE_MAP_STYLE ?? "https://tiles.openfreemap.org/styles/positron";

const ROUTE_COLOR: [number, number, number] = [37, 99, 235];

interface Props {
  venues: Venue[];
  start: StartPoint | null;
  visits: Visit[];
  selected: number | null;
  picking: boolean;
  manhattan?: GeoJSON | null;
  onSelect: (node: number | null) => void;
  onPickStart: (lat: number, lon: number) => void;
}

type Pos = [number, number];
const pos = (p: { lat: number; lon: number }): Pos => [p.lon, p.lat];

export function MapView({
  venues,
  start,
  visits,
  selected,
  picking,
  manhattan,
  onSelect,
  onPickStart,
}: Props) {
  const container = useRef<HTMLDivElement | null>(null);
  const map = useRef<maplibregl.Map | null>(null);
  const overlay = useRef<MapboxOverlay | null>(null);

  // create the map once
  useEffect(() => {
    if (!container.current) return;
    const m = new maplibregl.Map({
      container: container.current,
      style: MAP_STYLE,
      center: [-73.975, 40.758],
      zoom: 12.2,
      attributionControl: { compact: true },
    });
    m.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-right");
    const o = new MapboxOverlay({ interleaved: false, layers: [] });
    m.addControl(o);
    map.current = m;
    overlay.current = o;
    return () => {
      m.remove();
      map.current = null;
      overlay.current = null;
    };
  }, []);

  // layers and handlers
  useEffect(() => {
    const o = overlay.current;
    if (!o) return;
    const onRoute = new Set(visits.map((v) => v.node));
    const routePath: Pos[] = start
      ? [pos(start), ...visits.map(pos), pos(start)]
      : visits.map(pos);

    const layers = [
      manhattan &&
        new GeoJsonLayer({
          id: "manhattan",
          data: manhattan as never,
          stroked: true,
          filled: picking,
          getFillColor: [37, 99, 235, 18],
          getLineColor: [120, 113, 108, 140],
          lineWidthUnits: "pixels",
          getLineWidth: 1,
        }),
      new ScatterplotLayer<Venue>({
        id: "venues",
        data: venues.filter((v) => !onRoute.has(v.node)),
        getPosition: pos,
        radiusUnits: "pixels",
        getRadius: (v) => 3 + 4 * v.w,
        getFillColor: (v) => (v.node === selected ? [28, 25, 23, 255] : [120, 113, 108, 150]),
        pickable: !picking,
        updateTriggers: { getFillColor: selected },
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
        pickable: !picking,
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
      start &&
        new ScatterplotLayer<StartPoint>({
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
        }),
    ].filter(Boolean);

    o.setProps({
      layers,
      onClick: (info: PickingInfo) => {
        if (picking) {
          if (info.coordinate) onPickStart(info.coordinate[1], info.coordinate[0]);
          return;
        }
        const obj = info.object as Venue | Visit | undefined;
        onSelect(obj ? obj.node : null);
      },
      getCursor: ({ isHovering }: { isHovering: boolean }) =>
        picking ? "crosshair" : isHovering ? "pointer" : "grab",
      getTooltip: ({ object, layer }: PickingInfo) => {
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
      },
    });
  }, [venues, start, visits, selected, picking, manhattan, onSelect, onPickStart]);

  // zoom to a new route
  useEffect(() => {
    const m = map.current;
    if (!m || visits.length === 0) return;
    const pts = [...visits.map(pos), ...(start ? [pos(start)] : [])];
    const lons = pts.map((p) => p[0]);
    const lats = pts.map((p) => p[1]);
    m.fitBounds(
      [
        [Math.min(...lons), Math.min(...lats)],
        [Math.max(...lons), Math.max(...lats)],
      ],
      { padding: 60, maxZoom: 15, duration: 600 },
    );
    // only when the route changes, not when the selection changes
  }, [visits]);

  return (
    <div className="relative h-full w-full">
      <div ref={container} className="h-full w-full" />
      {picking && (
        <div className="absolute left-1/2 top-3 -translate-x-1/2 rounded bg-blue-600 px-3 py-1 text-sm text-white shadow">
          Kliknij na mapie punkt startu (na Manhattanie)
        </div>
      )}
      <CrowdLegend />
    </div>
  );
}

function CrowdLegend() {
  return (
    <div className="absolute bottom-6 left-3 rounded bg-white/90 px-2 py-1 text-xs shadow">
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
    </div>
  );
}
