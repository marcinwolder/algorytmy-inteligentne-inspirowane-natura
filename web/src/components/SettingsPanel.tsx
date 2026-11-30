import { type ReactNode, useEffect } from "react";
import type { AcoOverride, DayType, MetaResponse, Method, Venue } from "../api/types";
import { num } from "../lib/format";
import { isAcs, methodLabel, personaLabel, startLabel } from "../lib/labels";
import { usePlan } from "../store/plan";
import { EventsEditor } from "./EventsEditor";

interface Props {
  meta: MetaResponse;
  venues: Venue[];
  instanceError: string | null;
  busy: boolean;
  onSolve: () => void;
}

const CUSTOM = "__custom";

export function SettingsPanel({ meta, venues, instanceError, busy, onSolve }: Props) {
  const { instance, problem, solver, pickingStart, placing, events } = usePlan();
  const { setInstance, setProblem, setSolver, setPickingStart, setPlacing, reset } = usePlan();
  const picking = pickingStart || placing !== null;

  // Esc cancels choosing a point on the map
  useEffect(() => {
    if (!picking) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setPickingStart(false);
        setPlacing(null);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [picking, setPickingStart, setPlacing]);

  const startValue = typeof instance.start === "string" ? instance.start : "custom";
  const personaValue = typeof problem.persona === "string" ? problem.persona : CUSTOM;
  const lamDefault = Number(meta.defaults.lam ?? 0.8);
  const lam = problem.lam ?? lamDefault;

  const choosePersona = (value: string) => {
    if (value !== CUSTOM) return setProblem({ persona: value });
    // start the custom weights from the current persona
    const base = typeof problem.persona === "string" ? meta.personas[problem.persona] : problem.persona;
    setProblem({ persona: { ...base } });
  };

  return (
    <form
      className="space-y-5"
      // a click on any other control of the panel cancels choosing a point on the map; the buttons
      // that start choosing (data-picker) toggle it themselves
      onPointerDownCapture={(e) => {
        if (picking && !(e.target as HTMLElement).closest("[data-picker]")) {
          setPickingStart(false);
          setPlacing(null);
        }
      }}
      onSubmit={(e) => {
        e.preventDefault();
        onSolve();
      }}
    >
      <Section title="Start">
        <Field label="Punkt startu">
          <select
            className={INPUT}
            value={startValue}
            onChange={(e) => e.target.value !== "custom" && setInstance({ start: e.target.value })}
          >
            {Object.keys(meta.start_points).map((k) => (
              <option key={k} value={k}>
                {startLabel(k)}
              </option>
            ))}
            {startValue === "custom" && <option value="custom">{startLabel("custom")}</option>}
          </select>
        </Field>
        <button
          type="button"
          data-picker
          onClick={() => setPickingStart(!pickingStart)}
          className={`w-full rounded border px-2 py-1 text-sm ${pickingStart ? "border-blue-600 bg-blue-50 text-blue-700" : "border-stone-300 hover:bg-stone-100"}`}
        >
          {pickingStart ? "Anuluj wybór na mapie" : "Wybierz punkt na mapie"}
        </button>
        {typeof instance.start !== "string" && (
          <p className="text-xs text-stone-500">
            {instance.start[0].toFixed(5)}, {instance.start[1].toFixed(5)}
          </p>
        )}
        <div className="grid grid-cols-2 gap-2">
          <Field label="Godzina startu">
            <input
              type="time"
              className={INPUT}
              value={problem.start_time}
              onChange={(e) => e.target.value && setProblem({ start_time: e.target.value })}
            />
          </Field>
          <Field label="Typ dnia">
            <select
              className={INPUT}
              value={problem.day_type}
              onChange={(e) => setProblem({ day_type: e.target.value as DayType })}
            >
              <option value="weekday">dzień roboczy</option>
              <option value="weekend">weekend</option>
            </select>
          </Field>
        </div>
        <Field label={`Budżet czasu: ${num(problem.budget_min / 60, 1)} h`}>
          <input
            type="range"
            className="w-full"
            min={60}
            max={720}
            step={30}
            value={problem.budget_min}
            onChange={(e) => setProblem({ budget_min: Number(e.target.value) })}
          />
        </Field>
      </Section>

      <Section title="Preferencje">
        <Field label="Persona">
          <select className={INPUT} value={personaValue} onChange={(e) => choosePersona(e.target.value)}>
            {Object.keys(meta.personas).map((k) => (
              <option key={k} value={k}>
                {personaLabel(k)}
              </option>
            ))}
            <option value={CUSTOM}>Własne wagi…</option>
          </select>
        </Field>
        {typeof problem.persona !== "string" && (
          <div className="space-y-1">
            {meta.categories.map((c) => {
              const weights = problem.persona as Record<string, number>;
              const w = weights[c.name] ?? 0;
              return (
                <label key={c.name} className="flex items-center gap-2 text-xs">
                  <span className="w-28 shrink-0 truncate" title={c.name}>
                    {c.name}
                  </span>
                  <input
                    type="range"
                    className="min-w-0 flex-1"
                    min={0}
                    max={1}
                    step={0.1}
                    value={w}
                    onChange={(e) => setProblem({ persona: { ...weights, [c.name]: Number(e.target.value) } })}
                  />
                  <span className="w-7 shrink-0 text-right tabular-nums">{num(w, 1)}</span>
                </label>
              );
            })}
          </div>
        )}
        <Field label={`Kara za tłok λ = ${num(lam, 2)}${problem.lam == null ? " (domyślna)" : ""}`}>
          <input
            type="range"
            className="w-full"
            min={0}
            max={1}
            step={0.05}
            value={lam}
            onChange={(e) => setProblem({ lam: Number(e.target.value) })}
          />
        </Field>
        <p className="text-[11px] text-stone-400">λ = 0: tłok bez znaczenia; λ = 1: miejsce w szczycie nie daje zysku.</p>
      </Section>

      <Section title={`Zdarzenia${events.length ? ` (${events.length})` : ""}`}>
        <EventsEditor venues={venues} />
      </Section>

      <Section title="Instancja">
        <div className="grid grid-cols-2 gap-2">
          <Field label="Liczba miejsc N">
            <select
              className={INPUT}
              value={instance.n}
              onChange={(e) => setInstance({ n: Number(e.target.value) })}
            >
              {[25, 50, 100].map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Ziarno instancji">
            <input
              type="number"
              className={INPUT}
              min={0}
              value={instance.seed}
              onChange={(e) => setInstance({ seed: Math.max(0, Math.floor(Number(e.target.value) || 0)) })}
            />
          </Field>
        </div>
        {instanceError && <p className="text-xs text-red-700">{instanceError}</p>}
      </Section>

      <Section title="Algorytm">
        <Field label="Metoda">
          <select
            className={INPUT}
            value={solver.method}
            onChange={(e) => setSolver({ method: e.target.value as Method })}
          >
            {meta.methods.map((m) => (
              <option key={m} value={m}>
                {methodLabel(m)}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Ziarno algorytmu">
          <input
            type="number"
            className={INPUT}
            min={0}
            value={solver.seed}
            onChange={(e) => setSolver({ seed: Math.max(0, Math.floor(Number(e.target.value) || 0)) })}
          />
        </Field>
        {isAcs(solver.method) && (
          <details className="rounded border border-stone-200 bg-white px-2 py-1">
            <summary className="cursor-pointer text-sm">Parametry zaawansowane</summary>
            <div className="mt-2 grid grid-cols-2 gap-2 pb-1">
              <NumberParam k="iterations" label="Iteracje" step={100} min={1} max={5000} meta={meta} />
              <NumberParam k="m" label="Mrówki m" step={1} min={1} max={50} meta={meta} />
              <NumberParam k="beta" label="β" step={0.5} min={0} max={10} meta={meta} />
              <NumberParam k="q0" label="q₀" step={0.05} min={0} max={1} meta={meta} />
              <NumberParam k="rho" label="ρ" step={0.05} min={0.01} max={1} meta={meta} />
              <NumberParam k="gamma" label="γ (antyferomon)" step={0.5} min={0} max={10} meta={meta} />
            </div>
            <button
              type="button"
              className="mb-1 text-xs text-blue-700 hover:underline"
              onClick={() => setSolver({ override: {} })}
            >
              przywróć domyślne metody
            </button>
          </details>
        )}
      </Section>

      <div className="space-y-2">
        <button
          type="submit"
          disabled={busy}
          className="w-full rounded bg-blue-600 px-3 py-2 font-medium text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:bg-stone-400"
        >
          {busy ? "Liczę trasę…" : "Zaplanuj trasę"}
        </button>
        <button type="button" onClick={reset} className="w-full text-xs text-stone-500 hover:underline">
          ustawienia domyślne
        </button>
      </div>
    </form>
  );
}

interface NumberParamProps {
  k: keyof AcoOverride;
  label: string;
  step: number;
  min: number;
  max: number;
  meta: MetaResponse;
}

/** One ACS parameter; empty input = the method default (shown as placeholder). */
function NumberParam({ k, label, step, min, max, meta }: NumberParamProps) {
  const solver = usePlan((s) => s.solver);
  const setOverride = usePlan((s) => s.setOverride);
  const value = solver.override[k];
  return (
    <Field label={label}>
      <input
        type="number"
        className={INPUT}
        step={step}
        min={min}
        max={max}
        placeholder={defaultFor(k, solver.method, meta)}
        value={typeof value === "number" ? value : ""}
        onChange={(e) =>
          setOverride({ [k]: e.target.value === "" ? undefined : Number(e.target.value) } as AcoOverride)
        }
      />
    </Field>
  );
}

/** Default shown as a placeholder: q0 of acs_ls differs from the config value (docs 5.7). */
function defaultFor(k: keyof AcoOverride, method: string, meta: MetaResponse): string {
  if (k === "q0" && method.startsWith("acs_ls")) return "0.5";
  const v = meta.defaults[k];
  return v === undefined ? "" : String(v);
}

const INPUT =
  "w-full rounded border border-stone-300 bg-white px-2 py-1 text-sm focus:border-blue-500 focus:outline-none";

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <fieldset className="space-y-2">
      <legend className="mb-1 text-xs font-semibold uppercase tracking-wide text-stone-500">{title}</legend>
      {children}
    </fieldset>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-0.5 block text-xs text-stone-600">{label}</span>
      {children}
    </label>
  );
}
