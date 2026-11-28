import type { PickingInfo } from "@deck.gl/core";
import { MapboxOverlay } from "@deck.gl/mapbox";
import maplibregl from "maplibre-gl";
import { type ReactNode, useEffect, useRef } from "react";

// Vector style without an API key; override with VITE_MAP_STYLE (docs/12-ui.md 12.4).
const MAP_STYLE: string =
  import.meta.env.VITE_MAP_STYLE ?? "https://tiles.openfreemap.org/styles/positron";

export type Pos = [number, number]; // [lon, lat]

/** The model has no street network (docs 02, 09): say so under every map legend. */
export const STRAIGHT_LINES_NOTE = "Linie proste między miejscami: model nie zna ulic. Czas przejścia = odległość × 1,3 (siatka ulic), 5 km/h.";
export const pos = (p: { lat: number; lon: number }): Pos => [p.lon, p.lat];

export interface Tooltip {
  text: string;
}

interface Props {
  layers: unknown[];
  onClick?: (info: PickingInfo) => void;
  getCursor?: (s: { isHovering: boolean }) => string;
  getTooltip?: (info: PickingInfo) => Tooltip | null;
  /** zoom to these points whenever the array object changes */
  fitTo?: Pos[] | null;
  children?: ReactNode;
}

/** MapLibre base map with a deck.gl overlay. The map is created once; layers are replaced. */
export function DeckMap({ layers, onClick, getCursor, getTooltip, fitTo, children }: Props) {
  const container = useRef<HTMLDivElement | null>(null);
  const map = useRef<maplibregl.Map | null>(null);
  const overlay = useRef<MapboxOverlay | null>(null);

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

  useEffect(() => {
    overlay.current?.setProps({
      layers: layers.filter(Boolean),
      onClick,
      getCursor: getCursor ?? (({ isHovering }: { isHovering: boolean }) => (isHovering ? "pointer" : "grab")),
      getTooltip,
    });
  }, [layers, onClick, getCursor, getTooltip]);

  useEffect(() => {
    const m = map.current;
    if (!m || !fitTo || fitTo.length === 0) return;
    const lons = fitTo.map((p) => p[0]);
    const lats = fitTo.map((p) => p[1]);
    m.fitBounds(
      [
        [Math.min(...lons), Math.min(...lats)],
        [Math.max(...lons), Math.max(...lats)],
      ],
      { padding: 60, maxZoom: 15, duration: 600 },
    );
  }, [fitTo]);

  return (
    <div className="relative h-full w-full">
      <div ref={container} className="h-full w-full" />
      {children}
    </div>
  );
}
