# AntRoute

AntRoute planuje jednodniową trasę pieszą po Manhattanie, która omija tłok. Model to Time-Dependent Orienteering Problem z karą za tłok. Solver to Ant Colony System z antyferomonem, przeszukiwaniem lokalnym i ponownym planowaniem po zdarzeniu.

Projekt ma dwie części:

- **Pakiet `antroute` i eksperymenty:** dane, model, solvery, 14 eksperymentów i raport z wynikami.
- **Aplikacja webowa:** cała symulacja w przeglądarce. Użytkownik ustawia dzień, preferencje i zdarzenia, ogląda trasę na mapie, odtwarza pracę kolonii mrówek iteracja po iteracji, symuluje dzień z ponownym planowaniem i porównuje metody, także z rozwiązaniem dokładnym CP-SAT.

Dokumenty:

- Dokumentacja produktu: [`docs/`](docs/README.md).
- Zakres prac PoC: [`docs/11-zakres-prac-v1.md`](docs/11-zakres-prac-v1.md).
- Wyniki eksperymentów: [`results/SUMMARY.md`](results/SUMMARY.md).

## Instalacja

Projekt używa Python 3.12 i [uv](https://docs.astral.sh/uv/). Aplikacja webowa wymaga dodatkowo Node.js 20 lub nowszego.

```bash
uv sync
cd web && npm ci        # tylko dla aplikacji webowej
```

## Dane

Pliki surowe nie są w repozytorium (brak licencji zbioru, docs/02-dane.md).

1. Pobierz `dataset_tsmc2014.zip` ze strony zbioru [Foursquare Dataset](https://sites.google.com/site/yangdingqi/home/foursquare-dataset). Rozpakuj `dataset_TSMC2014_NYC.txt` do `data/raw/`.
2. Pobierz wielokąt Manhattanu z NYC Open Data do `data/raw/manhattan.geojson`:

```bash
curl -L -o data/raw/manhattan.geojson \
  "https://data.cityofnewyork.us/resource/gthc-hcne.geojson?boroname=Manhattan"
```

**Aplikacja webowa nie potrzebuje surowych plików.** Korzysta z danych zagregowanych w `deploy/data/`: profile tłoku, 774 miejsca i wielokąt Manhattanu. Po zmianie danych odśwież je poleceniem:

```bash
uv run python -m antroute.api.bundle        # data/processed + data/raw -> deploy/data
```

## Uruchomienie: potok i eksperymenty

Cały potok (dane → profile → eksperymenty → raport) jednym poleceniem:

```bash
uv run python run_all.py                                   # pełne wyniki w results/
uv run python run_all.py --seeds 3 --out runs/quick --no-cpsat   # szybkie sprawdzenie
```

Kroki osobno:

```bash
uv run python -m antroute.data.prepare                      # WP1: czas lokalny, Manhattan, kategorie
uv run python -m antroute.model.profiles --bootstrap 20     # WP2: profile P_c(h), wagi w_i
uv run python -m antroute.model.instance --n 50             # WP3: zapis instancji
uv run python -m antroute.solvers.aco --n 50 --start 08:00 --budget 480 --seed 1 \
    --scenario antroute/scenario/examples/all_events.yaml --warm   # jedna trasa
uv run python -m antroute.experiments.run E1 E2 E4          # WP9: eksperymenty
uv run python -m antroute.report.summary                    # WP10: results/SUMMARY.md
```

## Uruchomienie: aplikacja webowa

### Docker (najprościej)

```bash
docker compose up --build
```

Aplikacja jest pod adresem http://localhost:8000: API i zbudowany frontend w jednym obrazie. Gdy port 8000 jest zajęty, zmień w `docker-compose.yml` pierwszą liczbę w `ports`, np. `"8007:8000"`, i otwórz http://localhost:8007.

### Tryb deweloperski (dwa terminale)

```bash
# terminal 1: API
ANTROUTE_API_WORKERS=1 uv run uvicorn antroute.api.app:app --reload --port 8000

# terminal 2: frontend z automatycznym odświeżaniem
cd web
npm run dev                                   # http://localhost:5173
```

Gdy API działa na innym porcie, przekaż jego adres frontendowi: `ANTROUTE_API=http://127.0.0.1:8007 npm run dev`. Na Windowsie podawaj `127.0.0.1`, a nie `localhost`. Interaktywna dokumentacja API jest pod `/docs`, np. http://localhost:8000/docs.

Wersja „jak na serwerze” bez Dockera: `cd web && npm run build`, potem `uv run uvicorn antroute.api.app:app`. FastAPI serwuje zbudowany frontend z `web/dist`.

### Zmienne środowiskowe API

| Zmienna | Domyślnie | Znaczenie |
| --- | --- | --- |
| `ANTROUTE_API_WORKERS` | liczba rdzeni − 1 | procesy solverów; `0` = wątki procesu serwera (testy) |
| `ANTROUTE_API_TIMEOUT` | 30 | limit czasu żądania [s] |
| `ANTROUTE_OPENING_HOURS` | 1 | godziny otwarcia w aplikacji; `0` = model dokładnie jak w raporcie |
| `ANTROUTE_CORS` | `http://localhost:5173` | dozwolone adresy frontendu |
| `ANTROUTE_DATA_DIR` | `data/processed`, a gdy brak, `deploy/data` | katalog danych |

### Godziny otwarcia

Model ma opcjonalną tabelę godzin otwarcia dla kategorii: `data.opening_hours` w `config/default.yaml`. Flaga `data.opening_hours_enabled` jest w konfiguracji **wyłączona**, więc eksperymenty i `results/` liczą model z raportu. Aplikacja webowa włącza godziny sama, a `ANTROUTE_OPENING_HOURS=0` je wyłącza. Żeby przeliczyć eksperymenty z godzinami otwarcia, ustaw flagę na `true` i uruchom `run_all.py`.

## Testy i lint

```bash
uv run pytest
uv run ruff check antroute tests
NUMBA_DISABLE_JIT=1 uv run pytest tests/test_evaluate.py --cov=antroute.model.evaluate

cd web
npm run typecheck
npm test
```

Testy API korzystają z `data/processed` albo `deploy/data`. Bez danych są pomijane (`SKIPPED`). Typy TypeScript w `web/src/api/types.ts` muszą mieć te same pola co modele w `antroute/api/schemas.py`; pilnuje tego `tests/test_ts_contract.py`.

## Struktura

```text
antroute/
├── data/
│   └── prepare.py          # wczytanie TSV, czas lokalny, filtr Manhattanu
├── model/
│   ├── profiles.py         # profile tłoku P_c(h), wygładzanie, wagi w_i, bootstrap
│   ├── instance.py         # wybór N miejsc (losowanie warstwowe), macierz czasów przejścia
│   ├── evaluate.py         # jedyna funkcja oceny: C_i(t), S_i(a_i), t_ij(t), ograniczenia, godziny otwarcia
│   └── problem.py          # instancja + persona + budżet + zdarzenia znane planiście
├── scenario/
│   └── events.py           # zdarzenia YAML: crowd_surge, closure, traffic
├── solvers/
│   ├── aco.py              # ACS-A, ACS-B, antyferomon, warianty, przeszukiwanie lokalne
│   ├── iteration.py        # stan iteracji ACS dla migawek (argument trace w acs())
│   ├── explain.py          # wyjaśnienie decyzji mrówki (kandydaci, wagi, prawdopodobieństwa)
│   ├── replan.py           # ponowne planowanie po ogłoszeniu zdarzenia (zimny i ciepły start)
│   ├── greedy.py           # metoda porównawcza
│   ├── random_route.py     # metoda porównawcza
│   ├── brute.py            # pełny przegląd (N <= 8)
│   └── exact.py            # CP-SAT (best_known)
├── api/                    # aplikacja webowa: FastAPI
│   ├── app.py              # endpointy, pula procesów, kolejka zadań CP-SAT
│   ├── schemas.py          # kontrakt API (Pydantic)
│   ├── service.py          # wywołania pakietu antroute
│   ├── trace.py            # migawki kolonii dla odtwarzacza
│   ├── jobs.py             # zadania w tle (CP-SAT)
│   └── bundle.py           # eksport danych zagregowanych do deploy/data
├── experiments/            # konfiguracje YAML E1-E12, runner równoległy
└── report/                 # wykresy matplotlib i results/SUMMARY.md
web/                        # frontend: React + TypeScript + Vite, MapLibre + deck.gl
deploy/
├── data/                   # dane zagregowane dla aplikacji (bez surowych check-inów)
└── Dockerfile              # obraz: API + zbudowany frontend (docker-compose.yml w katalogu głównym)
```

Wszystkie parametry modelu i solverów są w `config/default.yaml`.