// Polish labels for identifiers coming from the API. Unknown keys fall back to the key.

const START_POINTS: Record<string, string> = {
  times_square: "Times Square",
  union_square: "Union Square",
  wall_street: "Wall Street",
  met_museum: "Metropolitan Museum",
  custom: "Własny punkt",
};

const PERSONAS: Record<string, string> = {
  balanced: "Zrównoważony",
  culture: "Turysta kulturalny",
  foodie: "Smakosz",
  night_owl: "Nocny marek",
};

const METHODS: Record<string, string> = {
  acs_ls: "ACS-LS (metoda główna)",
  acs_a: "ACS-A",
  acs_b: "ACS-B (feromon wg pory dnia)",
  "acs_ls+nophi": "ACS-LS bez antyferomonu",
  "acs_ls+static": "ACS-LS bez kary za tłok",
  "acs_a+nophi": "ACS-A bez antyferomonu",
  "acs_a+static": "ACS-A bez kary za tłok",
  greedy: "Zachłanna",
  random: "Losowa",
};

const VIOLATIONS: Record<string, string> = {
  ok: "trasa wykonalna",
  "duplicate venue": "miejsce odwiedzone dwa razy",
  "venue not allowed": "miejsce niedozwolone",
  "category limit K_c": "przekroczony limit kategorii",
  "venue closed during stay": "miejsce zamknięte w trakcie pobytu",
  "return after T_0 + T_max": "powrót po czasie",
  "invalid node": "błędny węzeł",
};

export const startLabel = (k: string) => START_POINTS[k] ?? k;
export const personaLabel = (k: string) => PERSONAS[k] ?? k;
export const methodLabel = (k: string) => METHODS[k] ?? k;
export const violationLabel = (k: string) => VIOLATIONS[k] ?? k;
export const isAcs = (method: string) => method.startsWith("acs_");
