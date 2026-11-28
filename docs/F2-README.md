# Faza F2: frontend, widok Plan

Zakres zgodny z `docs/12-ui.md`: pakiet UI0 (część frontendowa i Docker) i UI2 (widok Plan). Backend z fazy F1 zostaje bez zmian.

Co działa w przeglądarce:

- **Panel ustawień:**
  - punkt startu (lista albo klik na mapie),
  - godzina startu, typ dnia, budżet,
  - persona albo suwaki wag 11 kategorii, kara za tłok λ,
  - N i ziarno instancji,
  - metoda, ziarno algorytmu, parametry zaawansowane ACS.
- **Mapa:**
  - miejsca instancji (szare, rozmiar = popularność),
  - trasa z numerami wizyt pokolorowanymi tłokiem w chwili przybycia,
  - punkt startu, obrys Manhattanu, podpowiedzi po najechaniu.
- **Podsumowanie:** zysk, wizyty, średni tłok, wizyty w szczycie, budżet, powrót, wykonalność trasy.
- **Oś czasu jak na wykresie E9:** kafelki wizyt, przejścia, koniec budżetu.
- **Tabela wizyt.**
- **Szczegóły miejsca** po kliknięciu (na mapie, osi czasu albo w tabeli): profil tłoku kategorii z zaznaczonym czasem wizyty i progiem zamknięcia.
- **Komunikaty:**
  - błędy API (422 / 503 / brak połączenia),
  - informacja, że ustawienia zmieniły się od ostatniego planu.

Zakładki Kolonia, Dzień i Porównanie są widoczne, ale wyłączone (fazy F3–F5).

## Zawartość paczki

| Ścieżka | Co to jest |
| --- | --- |
| `web/` | **nowy** frontend: Vite + React 18 + TypeScript, MapLibre + deck.gl, Zustand, TanStack Query, Recharts, Tailwind 4 |
| `web/src/api/types.ts` | typy kontraktu API (odpowiednik `antroute/api/schemas.py`) |
| `web/src/api/client.ts` | klient API z czytelnymi błędami |
| `web/src/store/plan.ts` | stan ustawień i zaznaczenia |
| `web/src/components/` | `MapView`, `Timeline`, `VisitsTable`, `SummaryCards`, `VenueDetails`, `SettingsPanel` |
| `web/src/lib/` | formatowanie, kolory tłoku, geometria osi czasu (+ testy) |
| `tests/test_ts_contract.py` | **nowy** test: pola w `types.ts` = pola w `schemas.py` |
| `deploy/Dockerfile`, `docker-compose.yml`, `.dockerignore` | jeden obraz: API + zbudowany frontend |

Żaden istniejący plik się nie zmienia.

## Uruchomienie krok po kroku

Potrzebny jest Node.js 20 lub nowszy (`node --version`).

**1. Skopiuj** zawartość paczki do katalogu głównego repozytorium (`web/`, `tests/test_ts_contract.py`, `deploy/Dockerfile`, `docker-compose.yml`, `.dockerignore`).

**2. Zainstaluj zależności frontendu** (raz):

```bash
cd web
npm install
```

Powstanie `web/package-lock.json`. Dodaj go do commita, żeby wszyscy mieli te same wersje.

**3. Uruchom backend** w pierwszym terminalu, w katalogu głównym repozytorium:

```bash
ANTROUTE_API_WORKERS=1 uv run uvicorn antroute.api.app:app --reload
```

W PowerShellu zamiast tego: `$env:ANTROUTE_API_WORKERS=1; uv run uvicorn antroute.api.app:app --reload`.

**4. Uruchom frontend** w drugim terminalu:

```bash
cd web
npm run dev
```

Otwórz http://localhost:5173. Vite przekazuje żądania `/api` do serwera na porcie 8000.

**5. Sprawdzenie:**

```bash
cd web
npm run typecheck        # TypeScript w trybie strict
npm test                 # testy funkcji pomocniczych (vitest)
cd ..
uv run pytest tests/test_ts_contract.py
```

## Wersja „jak na serwerze” (bez dwóch terminali)

```bash
cd web && npm run build && cd ..
uv run uvicorn antroute.api.app:app
```

Otwórz http://localhost:8000. FastAPI serwuje zbudowany frontend z `web/dist`, a API pod `/api`.

Albo w Dockerze (potrzebne `deploy/data` w repozytorium):

```bash
docker compose up --build
```

## Co sprawdzić ręcznie w przeglądarce

1. Po otwarciu strony mapa pokazuje szare punkty miejsc i czarny punkt startu na Times Square.
2. „Zaplanuj trasę” po ok. 1 s rysuje trasę, kafelki na osi czasu i tabelę. Zysk dla ustawień domyślnych powinien być taki sam jak w `uv run python -m antroute.solvers.aco --n 50 --start 08:00 --budget 480 --seed 1` (kryterium UK2).
3. Klik w punkt trasy podświetla go na mapie, osi czasu i w tabeli oraz pokazuje profil tłoku.
4. „Wybierz punkt na mapie” i klik np. w Central Park przenoszą punkt startu. Klik na Hudsonie albo w New Jersey daje komunikat o punkcie poza Manhattanem.
5. Zmiana N, ziarna albo godziny pokazuje żółty komunikat „Ustawienia zmieniły się…”.
6. Metoda „ACS-LS bez kary za tłok” daje wyraźnie bardziej czerwone kafelki niż metoda główna (E9).

## Uwagi

- **Podkład mapy** to darmowy styl wektorowy OpenFreeMap „positron”, bez klucza API. Przed publicznym demo sprawdźcie jego warunki użycia. Inny styl ustawia się zmienną `VITE_MAP_STYLE` w pliku `web/.env.local`, np. `VITE_MAP_STYLE=https://basemaps.cartocdn.com/gl/positron-gl-style/style.json`.
- **Typy API są napisane ręcznie**, a nie generowane z OpenAPI, jak przewidywał `docs/12-ui.md` (12.4). Tak jest prościej: nie trzeba uruchamiać generatora przed pierwszym buildem. Zgodność pilnuje `tests/test_ts_contract.py`, który nie przejdzie, gdy ktoś zmieni `schemas.py` bez `types.ts`. Warto dopisać tę zmianę do 12.4.
- **Trasa na mapie to linie proste** między miejscami. Model liczy czas przejścia z odległości w linii prostej × 1,3, więc mapa pokazuje to, co liczy model, a nie prawdziwe ulice.
- **Nazw miejsc nie ma w danych** (decyzja U7). UI pokazuje kategorię, numer węzła i identyfikator Foursquare.
