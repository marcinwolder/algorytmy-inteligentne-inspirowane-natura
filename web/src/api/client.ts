import type {
  CompareRequest,
  CompareResponse,
  DayRequest,
  DayResponse,
  ExactRequest,
  ExplainRequest,
  ExplainResponse,
  InstanceRequest,
  InstanceResponse,
  JobStatus,
  MetaResponse,
  ScenarioParseResponse,
  SolveRequest,
  SolveResponse,
} from "./types";

// Empty = same origin (Vite proxy in development, FastAPI serving the build in production).
const BASE: string = import.meta.env.VITE_API_BASE ?? "";

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

interface ValidationItem {
  loc?: (string | number)[];
  msg?: string;
}

/** FastAPI error body -> one readable line. */
export function formatDetail(detail: unknown): string {
  if (typeof detail === "string") return detail;
  if (Array.isArray(detail)) {
    return detail
      .map((d: ValidationItem) => {
        const loc = (d.loc ?? []).filter((x) => x !== "body").join(".");
        return loc ? `${loc}: ${d.msg ?? ""}` : (d.msg ?? "");
      })
      .join("; ");
  }
  return "nieznany błąd";
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${BASE}/api${path}`, {
      ...init,
      headers: { "content-type": "application/json", ...(init?.headers ?? {}) },
    });
  } catch {
    throw new ApiError(0, "Brak połączenia z API. Czy serwer działa (uvicorn na porcie 8000)?");
  }
  if (!res.ok) {
    let message = `${res.status} ${res.statusText}`;
    try {
      const body = (await res.json()) as { detail?: unknown };
      if (body.detail !== undefined) message = formatDetail(body.detail);
    } catch {
      /* body is not JSON */
    }
    throw new ApiError(res.status, message);
  }
  return (await res.json()) as T;
}

export const api = {
  meta: () => request<MetaResponse>("/meta"),
  instance: (body: InstanceRequest) =>
    request<InstanceResponse>("/instances", { method: "POST", body: JSON.stringify(body) }),
  solve: (body: SolveRequest) =>
    request<SolveResponse>("/solve", { method: "POST", body: JSON.stringify(body) }),
  day: (body: DayRequest) => request<DayResponse>("/day", { method: "POST", body: JSON.stringify(body) }),
  parseScenario: (text: string) =>
    request<ScenarioParseResponse>("/scenario/parse", { method: "POST", body: JSON.stringify({ text }) }),
  compare: (body: CompareRequest) =>
    request<CompareResponse>("/compare", { method: "POST", body: JSON.stringify(body) }),
  submitExact: (body: ExactRequest) =>
    request<JobStatus>("/jobs/exact", { method: "POST", body: JSON.stringify(body) }),
  job: (id: string) => request<JobStatus>(`/jobs/${id}`),
  cancelJob: (id: string) => request<JobStatus>(`/jobs/${id}`, { method: "DELETE" }),
  explain: (body: ExplainRequest) =>
    request<ExplainResponse>("/explain", { method: "POST", body: JSON.stringify(body) }),
};
