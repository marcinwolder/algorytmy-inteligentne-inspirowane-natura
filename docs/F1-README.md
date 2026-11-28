# Faza F1: backend UI (FastAPI)

Zakres zgodny z `docs/12-ui.md`: pakiety UI0 (część serwerowa), UI1 i serwerowa część UI3.

- endpointy `GET /api/health`, `GET /api/meta`, `POST /api/instances`, `POST /api/solve`,
- argument `trace` i `stop_at` w `acs()`,
- rejestrator migawek z próbkowaniem i kompresją,
- eksport danych zagregowanych do `deploy/data`,
- testy.

Endpointy `/day`, `/explain`, `/compare` i `/jobs/exact` (CP-SAT) to następne fazy (F3, F4, F5).

## Zawartość paczki

| Plik | Co robi |
| --- | --- |
| `antroute/solvers/iteration.py` | **nowy**: `IterationTrace`, stan jednej iteracji ACS przekazywany do `trace` |
| `patches/0001-acs-trace.patch` | **zmiana** `antroute/solvers/aco.py`: argumenty `trace` i `stop_at` w `acs()` |
| `antroute/api/__init__.py` | **nowy** pakiet |
| `antroute/api/schemas.py` | kontrakt API: modele Pydantic żądań i odpowiedzi, limity |
| `antroute/api/service.py` | logika: dane, instancja, problem, `solve`, `meta`, rozgrzewka Numba |
| `antroute/api/trace.py` | rejestrator migawek (docs 12.7) |
| `antroute/api/app.py` | aplikacja FastAPI, pula procesów, limit czasu, mapowanie błędów (422/503/504), gzip, CORS |
| `antroute/api/bundle.py` | `python -m antroute.api.bundle` → `deploy/data/` |
| `tests/test_trace.py` | testy rejestratora i łatki `acs` (bez danych, z `conftest.py`) |
| `tests/test_api.py` | testy kontraktu API (potrzebne dane: `data/processed` albo `deploy/data`) |

## Wdrożenie krok po kroku

Wszystkie polecenia uruchamiaj w katalogu głównym repozytorium.

**1. Skopiuj pliki** z paczki do repozytorium, z zachowaniem ścieżek (`antroute/...`, `tests/...`).

**2. Nałóż łatkę na `aco.py`:**

```bash
git apply --verbose patches/0001-acs-trace.patch
```

Numery linii w łatce są przybliżone. `git apply` sam znajduje właściwe miejsce i wypisuje „succeeded at … (offset …)”. Jeśli łatka się nie nałoży, zrób zmianę ręcznie (niżej, „Zmiana w aco.py ręcznie”).

**3. Dodaj zależności:**

```bash
uv add fastapi "uvicorn[standard]"
uv add --dev httpx
```

**4. (Opcjonalnie) dopisz ścieżkę paczki danych** w `config/default.yaml`, w sekcji `paths`:

```yaml
paths:
  ...
  bundle: deploy/data            # dane zagregowane dla API (docs 12.9)
```

Bez tego wpisu kod i tak używa `deploy/data`.

**5. Zbuduj paczkę danych** (potrzebny wynik potoku danych w `data/processed/` i `data/raw/manhattan.geojson`):

```bash
uv run python -m antroute.api.bundle
git add deploy/data
```

Sprawdź, że `.gitignore` nie ignoruje `deploy/`.

**6. Testy:**

```bash
uv run pytest tests/test_trace.py tests/test_api.py
uv run pytest                      # wszystkie: stare testy muszą przejść bez zmian
uv run ruff check antroute tests
```

**7. Uruchom serwer:**

```bash
uv run uvicorn antroute.api.app:app --reload
# dokumentacja interaktywna: http://localhost:8000/docs
```

Pierwsze uruchomienie trwa kilkanaście sekund, bo każdy proces puli kompiluje jądra Numba (rozgrzewka przy starcie, nie przy pierwszym żądaniu). Przy `--reload` warto ustawić `ANTROUTE_API_WORKERS=1`.

## Przykładowe żądania

```bash
curl -s localhost:8000/api/health

curl -s -X POST localhost:8000/api/instances -H 'content-type: application/json' \
  -d '{"n": 50, "start": "times_square", "seed": 0}' | head -c 400

curl -s -X POST localhost:8000/api/solve -H 'content-type: application/json' -d '{
  "instance": {"n": 50, "start": "times_square", "seed": 0},
  "problem": {"persona": "culture", "start_time": "08:00", "budget_min": 480,
              "scenario": {"events": [{"type": "closure", "venue": "@top:Art Museum",
                                       "window": ["08:00", "12:00"]}]}},
  "solver": {"method": "acs_ls", "seed": 1, "record": "summary"}
}'
```

`record`:
- `"none"`: tylko trasa i podsumowanie,
- `"summary"`: plus krzywa zbieżności (`history`),
- `"full"`: plus migawki dla odtwarzacza (`trace`).

Dla N = 100 i 2000 iteracji odpowiedź z `"full"` ma ok. 130 klatek i ok. 50 KB po kompresji gzip.

## Zachowanie, które warto znać

- **`/solve` liczy plan poranny.** Planista zna zdarzenia ogłoszone najpóźniej o godzinie startu. Trasa jest oceniana na prawdzie, czyli ze wszystkimi zdarzeniami. Liczba zdarzeń nieznanych planiście jest w `summary.events_unknown_to_planner`. Ponowne planowanie w ciągu dnia to `/day` (faza F4).
- **Dwa zyski:**
  - `summary.profit`: zysk na prawdzie,
  - `summary.planner_profit`: zysk na problemie, który widział planista; tę wartość pokazuje ostatnia klatka migawek.
  Bez zdarzeń ogłaszanych później obie wartości są równe.
- **Kody błędów:**
  - 422: błędne dane, czyli zła walidacja schematu, nieznana persona, punkt startu poza Manhattanem, błędne zdarzenie albo miejsce spoza zbioru,
  - 503: brak danych,
  - 504: przekroczony limit czasu (`ANTROUTE_API_TIMEOUT`, domyślnie 30 s).
- **Limit czasu ACS** w API to 25 s (`time_limit_s` jest obcinany). Przekroczenie limitu żądania nie przerywa obliczeń w procesie puli, tylko zwalnia odpowiedź. Dlatego ACS ma własny limit poniżej 30 s.
- **Determinizm:** te same parametry i ziarno dają tę samą odpowiedź, a `trace` nie zmienia przebiegu (test `test_trace_does_not_change_the_run`). Na tym będzie się opierać `/explain` w fazie F3 (`stop_at`).
- **Miejsca ze zdarzeń** podane jako Venue ID są dodawane do instancji (`include` w `build_instance`), tak jak w eksperymentach.

## Zmienne środowiskowe

| Zmienna | Domyślnie | Znaczenie |
| --- | --- | --- |
| `ANTROUTE_API_WORKERS` | liczba rdzeni − 1 | procesy solvera; `0` = wątki procesu serwera (testy) |
| `ANTROUTE_API_TIMEOUT` | 30 | limit czasu żądania [s] |
| `ANTROUTE_CORS` | `http://localhost:5173` | dozwolone adresy frontendu (Vite), po przecinku |
| `ANTROUTE_DATA_DIR` | `data/processed`, a gdy brak, `deploy/data` | katalog danych |

## Zmiana w `aco.py` ręcznie

Gdyby łatka się nie nałożyła, zmiany w `antroute/solvers/aco.py` są takie:

1. Import obok `SolverResult`:
   ```python
   from antroute.solvers.iteration import IterationTrace
   ```
2. Dwa nowe argumenty `acs()` po `on_iteration`:
   ```python
   trace: Callable[[IterationTrace], None] | None = None, stop_at: int | None = None,
   ```
3. W pętli iteracji:
   ```python
   it_r, it_p = routes[a, :lens[a]].copy(), float(profits[a])
   it_before = it_r                                   # nowe
   if aco.get("local_search") and tuple(it_r) not in ls_done:
       ...
   improved = it_p > best_p + 1e-12                   # było: if it_p > best_p + 1e-12:
   if improved:
       best_r, best_p = it_r, float(it_p)
   ...
   if on_iteration is not None:
       ...                                            # bez zmian
   if trace is not None:                              # nowe
       trace(IterationTrace(it=it, routes=routes, lens=lens, profits=profits,
                            it_before_ls=it_before, it_route=np.asarray(it_r),
                            it_profit=float(it_p), best_route=best_r, best_profit=best_p,
                            improved=bool(improved), tau=tau, tau0=tau0, phi_ev=phi_ev,
                            phi_ants=phi_ants))
   if stop_at is not None and it >= stop_at:          # nowe
       break
   if time.perf_counter() - t_start > time_limit:     # bez zmian
       break
   ```

## Różnice względem `docs/12-ui.md`

- `ProblemSpec.day_type` ma wartość domyślną `weekday` zamiast „z scenariusza”. Frontend zawsze wysyła typ dnia.
- `/instances` nie trzyma stanu po stronie serwera. `instance_id` służy tylko do opisu, a każde żądanie `/solve` podaje parametry instancji ponownie. Serwer i tak ma cache instancji (LRU 64), więc nic nie liczy dwa razy.
- Pole `knowledge` zdarzeń jeszcze nie istnieje. Dochodzi w pakiecie A (docs 12.11).
