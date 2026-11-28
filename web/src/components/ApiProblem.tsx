import { ApiError } from "../api/client";

/** API error box with a hint for the most common causes. */
export function ApiProblem({ error }: { error: Error }) {
  const status = error instanceof ApiError ? error.status : 0;
  return (
    <div className="max-w-xl rounded border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-800">
      <div className="font-medium">
        {status === 503 ? "Serwer nie ma danych" : status === 422 ? "Błędne ustawienia" : "Błąd API"}
      </div>
      <div>{error.message}</div>
      {status === 503 && (
        <div className="mt-1 text-xs">
          Uruchom potok danych albo <code>uv run python -m antroute.api.bundle</code> i zrestartuj serwer.
        </div>
      )}
    </div>
  );
}
