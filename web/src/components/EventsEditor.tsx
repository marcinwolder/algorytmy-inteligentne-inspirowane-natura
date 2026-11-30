import { useRef, useState } from "react";
import { api } from "../api/client";
import type { DayType, EventSpec, Venue } from "../api/types";
import { num, padHhmm } from "../lib/format";
import { EVENT_LABELS, type EventType, scenarioToYaml } from "../lib/scenario";
import { usePlan } from "../store/plan";
import { EVENT_COLORS } from "./eventLayers";

interface Props {
  venues: Venue[]; // of the current instance (labels of venue events)
}

const INPUT = "w-full rounded border border-stone-300 bg-white px-1.5 py-0.5 text-xs focus:border-blue-500 focus:outline-none";
const TYPES: EventType[] = ["crowd_surge", "closure", "traffic"];

/** Scenario editor (docs/12-ui.md 12.5): add events on the map, edit them, YAML in/out. */
export function EventsEditor({ venues }: Props) {
  const { events, placing, selectedEvent, scenarioName, problem } = usePlan();
  const { setPlacing, updateEvent, removeEvent, selectEvent, setScenario, setProblem } = usePlan();
  const [yamlError, setYamlError] = useState<string | null>(null);
  const file = useRef<HTMLInputElement | null>(null);
  const byId = new Map(venues.map((v) => [v.venue_id, v]));

  const where = (e: EventSpec) => {
    if (e.type === "traffic") return e.center ? `${e.center[0].toFixed(4)}, ${e.center[1].toFixed(4)}` : "?";
    if (!e.venue) return "?";
    if (e.venue.startsWith("@top:")) return `najpopularniejsze: ${e.venue.slice(5)}`;
    return byId.get(e.venue)?.label ?? e.venue;
  };

  const load = async (f: File) => {
    setYamlError(null);
    try {
      const out = await api.parseScenario(await f.text());
      const evs = out.events.map((e) => ({
        ...e,
        window: [padHhmm(e.window[0]), padHhmm(e.window[1])] as [string, string],
        announced: e.announced ? padHhmm(e.announced) : null,
      }));
      setScenario(out.name, evs);
      if (out.day_type === "weekday" || out.day_type === "weekend") setProblem({ day_type: out.day_type as DayType });
    } catch (err) {
      setYamlError(err instanceof Error ? err.message : String(err));
    }
  };

  const download = () => {
    const blob = new Blob([scenarioToYaml(scenarioName, problem.day_type, events)], { type: "text/yaml" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `${scenarioName.replace(/[^\w-]+/g, "_") || "scenariusz"}.yaml`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  return (
    <div className="space-y-2">
      <div className="grid grid-cols-3 gap-1">
        {TYPES.map((t) => (
          <button
            key={t}
            type="button"
            data-picker
            onClick={() => setPlacing(placing === t ? null : t)}
            className={`rounded border px-1 py-1 text-[11px] leading-tight ${placing === t ? "border-blue-600 bg-blue-50 text-blue-700" : "border-stone-300 bg-white hover:bg-stone-100"}`}
            title={t === "traffic" ? "Kliknij środek obszaru na mapie" : "Kliknij miejsce na mapie"}
          >
            <span style={{ color: rgb(EVENT_COLORS[t]) }}>●</span> {EVENT_LABELS[t]}
          </button>
        ))}
      </div>
      {placing && (
        <p className="text-[11px] text-blue-700">Kliknij na mapie… (Esc albo kliknięcie w panelu anuluje)</p>
      )}

      {events.length === 0 && !placing && (
        <p className="text-[11px] text-stone-500">
          Brak zdarzeń. Dodaj zdarzenie przyciskiem i kliknięciem na mapie albo wczytaj plik YAML.
        </p>
      )}

      <ul className="space-y-1">
        {events.map((e, i) => (
          <li key={i} className={`rounded border ${i === selectedEvent ? "border-blue-500 bg-white" : "border-stone-200 bg-white"}`}>
            <div className="flex items-start gap-1 px-2 py-1">
              <button type="button" className="flex-1 text-left text-xs" onClick={() => selectEvent(i === selectedEvent ? null : i)}>
                <span style={{ color: rgb(EVENT_COLORS[e.type]) }}>●</span> <b>{EVENT_LABELS[e.type]}</b> {e.window[0]}–{e.window[1]}
                <div className="truncate text-[11px] text-stone-500">
                  {where(e)} · {e.announced ? `ogłoszone o ${e.announced}` : "znane od rana"}
                </div>
              </button>
              <button type="button" className="text-stone-400 hover:text-red-600" onClick={() => removeEvent(i)} aria-label="Usuń">
                ✕
              </button>
            </div>
            {i === selectedEvent && <EventForm e={e} onChange={(patch) => updateEvent(i, patch)} />}
          </li>
        ))}
      </ul>

      <div className="flex gap-2 text-xs">
        <button type="button" className="text-blue-700 hover:underline" onClick={() => file.current?.click()}>
          Wczytaj YAML
        </button>
        <button type="button" className="text-blue-700 hover:underline disabled:text-stone-400" onClick={download} disabled={!events.length}>
          Pobierz YAML
        </button>
        {events.length > 0 && (
          <button type="button" className="ml-auto text-stone-500 hover:underline" onClick={() => setScenario(scenarioName, [])}>
            usuń wszystkie
          </button>
        )}
        <input
          ref={file}
          type="file"
          accept=".yaml,.yml,text/yaml"
          className="hidden"
          onChange={(ev) => {
            const f = ev.target.files?.[0];
            if (f) void load(f);
            ev.target.value = "";
          }}
        />
      </div>
      {yamlError && <p className="text-[11px] text-red-700">{yamlError}</p>}
    </div>
  );
}

function EventForm({ e, onChange }: { e: EventSpec; onChange: (patch: Partial<EventSpec>) => void }) {
  return (
    <div className="space-y-1.5 border-t border-stone-100 px-2 py-2 text-[11px]">
      <div className="grid grid-cols-2 gap-1">
        <label>
          od
          <input type="time" className={INPUT} value={timeValue(e.window[0])} onChange={(ev) => ev.target.value && onChange({ window: [ev.target.value, e.window[1]] })} />
        </label>
        <label>
          do
          <input type="time" className={INPUT} value={timeValue(e.window[1])} onChange={(ev) => ev.target.value && onChange({ window: [e.window[0], ev.target.value] })} />
        </label>
      </div>
      {e.window[1] <= e.window[0] && <p className="text-red-700">Koniec okna musi być po początku.</p>}
      <label className="flex items-center gap-1.5">
        <input type="checkbox" checked={!!e.announced} onChange={(ev) => onChange({ announced: ev.target.checked ? e.window[0] : null })} />
        ogłoszone w trakcie dnia
      </label>
      {e.announced && (
        <label className="block">
          godzina ogłoszenia
          <input type="time" className={INPUT} value={timeValue(e.announced)} onChange={(ev) => ev.target.value && onChange({ announced: ev.target.value })} />
        </label>
      )}
      {e.type === "crowd_surge" && (
        <>
          <label className="block">
            siła s = {num(e.strength ?? 1, 1)}
            <input type="range" className="w-full" min={0.1} max={1} step={0.1} value={e.strength ?? 1} onChange={(ev) => onChange({ strength: Number(ev.target.value) })} />
          </label>
          <label className="block">
            spadek po oknie T_d [min]
            <input type="number" className={INPUT} min={5} max={600} value={e.decay_min ?? 60} onChange={(ev) => onChange({ decay_min: Math.max(5, Number(ev.target.value) || 60) })} />
          </label>
        </>
      )}
      {e.type === "traffic" && (
        <>
          <label className="block">
            promień {Math.round(e.radius_m ?? 300)} m
            <input type="range" className="w-full" min={100} max={1500} step={50} value={e.radius_m ?? 300} onChange={(ev) => onChange({ radius_m: Number(ev.target.value) })} />
          </label>
          <label className="block">
            mnożnik czasu przejścia ×{num(e.factor ?? 3, 1)}
            <input type="range" className="w-full" min={1.5} max={50} step={0.5} value={e.factor ?? 3} onChange={(ev) => onChange({ factor: Number(ev.target.value) })} />
          </label>
          <p className="text-stone-500">Przejścia przez obszar w oknie trwają ×{num(e.factor ?? 3, 1)} dłużej (×50 = praktycznie zamknięte).</p>
        </>
      )}
      {e.type === "closure" && <p className="text-stone-500">Miejsce jest zamknięte w całym oknie; wizyta nie może się z nim nakładać.</p>}
    </div>
  );
}

/** <input type="time"> accepts only 00:00-23:59; a window end after midnight is shown as 23:59. */
function timeValue(v: string): string {
  return v > "23:59" ? "23:59" : v;
}

function rgb([r, g, b]: [number, number, number]): string {
  return `rgb(${r}, ${g}, ${b})`;
}
