# Faza F5: porównanie metod, CP-SAT, notka o liniach prostych

Zakres zgodny z `docs/12-ui.md`: pakiety UI6 i UI7, plus notka pod mapami. Godziny otwarcia (pakiet H) są odłożone.

Nowe możliwości:

- **Zakładka Porównanie:**
  - te same ustawienia dnia (ze zdarzeniami i parametrami ACS z panelu) policzone 1–4 metodami, każda 1, 3 albo 5 razy (kolejne ziarna),
  - tabela: zysk (średnia i min–maks), luka do najlepszej metody, średni tłok, wizyty w szczycie, liczba wizyt, czas,
  - dla każdej metody mała mapa trasy i oś czasu we wspólnej skali.
  Domyślny zestaw (ACS-LS, zachłanna, losowa, ACS-LS bez kary za tłok) pokazuje główne wyniki E1 i E9.
- **Rozwiązanie dokładne (CP-SAT)** pod porównaniem:
  - przycisk „Policz optimum”, limit czasu 30–300 s,
  - zadanie liczy się w tle w osobnym procesie, a UI odpytuje jego stan co 1,5 s i pokazuje pasek postępu, pozycję w kolejce i przycisk anulowania,
  - wynik: optimum udowodnione albo najlepsza znaleziona trasa z górnym ograniczeniem, luka ACS-LS, czasy obu metod, osie czasu tras CP-SAT i ACS-LS,
  - ograniczenia modelu `exact.py`: N ≤ 30 (UI proponuje „Ustaw N = 25”), bez utrudnień w ruchu znanych od rana.
- **Notka pod legendami wszystkich map:** „Linie proste między miejscami: model nie zna ulic. Czas przejścia = odległość × 1,3 (siatka ulic), 5 km/h.”

**Backend:**
- `POST /api/compare`: jedno zadanie na (metodę, ziarno), równolegle w puli procesów,
- `POST /api/jobs/exact`, `GET /api/jobs/{id}`, `DELETE /api/jobs/{id}`,
- nowy moduł `antroute/api/jobs.py`: kolejka do 5 zadań, wyniki trzymane w pamięci przez godzinę, osobny proces CP-SAT rozgrzewany przy starcie serwera.

`exact.py` się nie zmienia.

## Pliki w paczce

Tylko pliki nowe i zmienione od F4. Skopiuj je z nadpisaniem. `web/vite.config.ts` się nie zmienia.

| Plik | Stan | Co się zmieniło |
| --- | --- | --- |
| `antroute/api/jobs.py` | nowy | menedżer zadań w tle |
| `antroute/api/service.py` | zmieniony | `compare_requests()`, `compare_summary()`, `exact_check()`, `exact()` |
| `antroute/api/schemas.py` | zmieniony | `CompareRequest/Result/Response`, `ExactRequest`, `ExactResult`, `JobStatus` |
| `antroute/api/app.py` | zmieniony | nowe endpointy; proces CP-SAT w `lifespan`; limit czasu porównania rośnie z liczbą uruchomień |
| `tests/test_jobs.py` | nowy | testy menedżera zadań (bez danych) |
| `tests/test_api_compare.py` | nowy | testy porównania i zadania CP-SAT (potrzebne dane; jedno zadanie CP-SAT ok. 15–30 s) |
| `tests/test_ts_contract.py` | zmieniony | nowe modele |
| `web/src/components/compare/*` | nowe | `CompareView`, `ExactPanel`, `MiniRouteMap` |
| `web/src/components/DeckMap.tsx` | zmieniony | stała z treścią notki o liniach prostych |
| `web/src/components/MapView.tsx`, `colony/ColonyMap.tsx`, `day/DayMap.tsx` | zmienione | notka w legendach |
| `web/src/App.tsx`, `api/types.ts`, `api/client.ts` | zmienione | zakładka Porównanie, typy i wywołania API |

Nowych bibliotek nie ma: OR-Tools jest już w `pyproject.toml`.

## Testy

```bash
uv run pytest tests/ -rs          # test CP-SAT trwa kilkadziesiąt sekund
uv run ruff check antroute tests
cd web && npm run typecheck && npm test
```

## Co sprawdzić ręcznie

1. **Porównanie:** zakładka *Porównanie*, domyślne metody, *Porównaj*.
   - ACS-LS ma „najlepsza”, zachłanna ok. 10–20% luki, losowa dużo więcej,
   - „ACS-LS bez kary za tłok” ma wyższy średni tłok i więcej czerwonych kafelków na osi czasu.
2. **5 uruchomień na metodę:** pojawia się kolumna min–maks. ACS-LS ma zwykle bardzo mały rozrzut, losowa duży.
3. **CP-SAT:**
   - przy N = 50 panel pokazuje „Ustaw N = 25”, klik zmienia N,
   - *Policz optimum*, limit 30 s: pasek postępu, potem wynik. Luka ACS-LS powinna być bliska 0% (E1: średnio 0,09%).
4. **Zadanie w tle:** w trakcie liczenia CP-SAT można przełączać zakładki i liczyć trasy, bo CP-SAT ma osobny proces. Po powrocie do *Porównania* stan zadania jest aktualny.
5. **Notka** o liniach prostych jest pod legendą w zakładkach Plan, Kolonia i Dzień oraz pod porównaniem.

## Uwagi

- **Liczba procesów:** przy `ANTROUTE_API_WORKERS=1` porównanie liczy uruchomienia po kolei. 4 metody × 5 ziaren przy N = 100 to ok. 20–40 s. Przy większej liczbie procesów porównanie liczy się szybciej.
- **Pamięć zadań:** zadania CP-SAT są w pamięci serwera. Restart serwera (także `--reload` po zapisaniu pliku) je kasuje i UI pokaże wtedy błąd 404 dla starego zadania. Wystarczy policzyć je ponownie.
- **Przerywanie:** zadania, które już się liczy, nie da się przerwać. CP-SAT kończy się najpóźniej po limicie czasu.
