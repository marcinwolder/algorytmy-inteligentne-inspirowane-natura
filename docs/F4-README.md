# Faza F4: zdarzenia, ponowne planowanie, widok Dzień

Zakres zgodny z `docs/12-ui.md`: pakiet UI5, plus poprawka czarnej kropki startu z F2.

Nowe możliwości:

- **Edytor zdarzeń** w panelu bocznym (sekcja *Zdarzenia*):
  - przyciski *Skok tłoku*, *Zamknięcie*, *Utrudnienie w ruchu*, potem kliknięcie na mapie: w miejsce (punkt) albo w środek obszaru,
  - formularz zdarzenia: okno czasu; „ogłoszone w trakcie dnia” z godziną; siła i czas spadku dla skoku tłoku; promień i mnożnik czasu przejścia dla utrudnienia,
  - zdarzenia na mapie: pomarańczowy pierścień „!” = skok tłoku, czerwony „X” = zamknięcie, czerwone koło = obszar utrudnienia,
  - **Wczytaj / Pobierz YAML** w tym samym formacie co pliki w `antroute/scenario/examples/`.
- **Widok Plan uwzględnia zdarzenia**, ale tylko te znane o godzinie startu. Zdarzenia ogłaszane później wpływają tylko na zysk na prawdziwym przebiegu dnia (komunikat w podsumowaniu).
- **Zakładka Dzień**, przycisk *Symuluj dzień*:
  - zegar od startu do końca budżetu, tempo 5–60 min/s, fioletowe znaczniki ogłoszeń na suwaku,
  - na mapie: kolory miejsc = tłok w danej chwili, niebieska kropka = użytkownik, czarna linia = przebyta trasa, niebieska = plan w mocy, szara = poprzedni plan,
  - przy ogłoszeniu zegar się zatrzymuje, a okienko pokazuje zdarzenie i skutek ponownego planowania (ile miejsc zostaje, ile iteracji, ciepły/zimny start),
  - trzy osie czasu z kursorem zegara: *Bez zdarzeń*, *Plan bez zmian* (z czerwoną ramką „zamknięte!” przy wizycie w zamkniętym miejscu), *Z ponownym planowaniem*,
  - koszt zdarzeń i koszt planu bez zmian, liczone jak w E10–E12,
  - karty kolejnych planów i **▶ iteracje kolonii** dla każdego planu: odtwarzacz kolonii na podproblemie, mrówki startują w ostatnim odwiedzonym miejscu,
  - opcje: ciepły start, 10/50/200 iteracji ponownego planowania, „pokaż zdarzenia przed ogłoszeniem”.
- **Poprawka z F2:** czarna kropka zawsze pokazuje bieżący punkt startu z ustawień. Stara trasa nadal zamyka się w swoim starym punkcie startu, dopóki nie przeliczysz planu.

**Backend:**
- `POST /api/day`: `plan_day` z migawkami każdego planu, plan „fixed”, trasa bez zdarzeń, tłok wszystkich miejsc co 10 min,
- `POST /api/scenario/parse`: YAML → zdarzenia, z tą samą walidacją co eksperymenty.

`replan.py` i `evaluate.py` się nie zmieniają.

## Pliki w paczce

Tylko pliki nowe i zmienione od F3. Skopiuj je z nadpisaniem. **`web/vite.config.ts` się nie zmienia**, więc twój port zostaje.

| Plik | Stan | Co się zmieniło |
| --- | --- | --- |
| `antroute/api/service.py` | zmieniony | `day()`, `scenario_parse()`, `crowd_timeline()`; wspólne `route_payload()` dla `/solve` i `/day` (odpowiedź `/solve` bez zmian) |
| `antroute/api/schemas.py` | zmieniony | `DayRequest`, `DayResponse`, `DayPlan`, `DayEvent`, `DayRoute`, `CrowdTimeline`, `ScenarioParse*`; pole `Visit.issue` |
| `antroute/api/app.py` | zmieniony | endpointy `/api/day`, `/api/scenario/parse` |
| `tests/test_api_day.py` | nowy | testy `/day` i parsera YAML (potrzebne dane) |
| `tests/test_ts_contract.py` | zmieniony | nowe modele |
| `web/src/components/day/*` | nowe | `DayView`, `DayMap`, `ClockPlayer`, `ReplanReplay` |
| `web/src/components/EventsEditor.tsx`, `eventLayers.ts` | nowe | edytor zdarzeń, warstwy zdarzeń na mapie |
| `web/src/lib/day.ts`, `scenario.ts`, `day.test.ts` | nowe | pozycja użytkownika, tłok w czasie, eksport YAML + testy |
| `web/src/components/MapView.tsx`, `PlanView.tsx` | zmienione | poprawka startu, zdarzenia, wstawianie zdarzeń kliknięciem |
| `web/src/components/Timeline.tsx` | zmieniony | opcjonalny kursor, znaczniki ogłoszeń, oznaczenie wizyt w zamkniętych miejscach |
| `web/src/components/colony/ColonyMap.tsx`, `ColonyView.tsx` | zmienione | start mrówek w dowolnym miejscu (podproblem); instancja z miejscami zdarzeń |
| `web/src/components/SettingsPanel.tsx`, `App.tsx` | zmienione | sekcja Zdarzenia, zakładka Dzień, `include` miejsc zdarzeń |
| `web/src/store/plan.ts`, `api/types.ts`, `api/client.ts`, `lib/format.ts`, `lib/colony.ts` | zmienione | zdarzenia i opcje dnia w stanie, typy i wywołania API, formatowanie godzin po północy |

Nowych bibliotek nie ma.

## Testy

```bash
uv run pytest tests/ -rs
uv run ruff check antroute tests
cd web && npm run typecheck && npm test
```

## Co sprawdzić ręcznie

1. **Poprawka startu:** zaplanuj trasę, potem „Wybierz punkt na mapie” i kliknij gdzie indziej. Czarna kropka przenosi się od razu, a stara trasa zostaje przy starym starcie z żółtym komunikatem.
2. **Zamknięcie ogłoszone w trakcie dnia** (jak E11/E12):
   - zaplanuj trasę (start 09:00),
   - *+ Zamknięcie* i klik w trzecie lub czwarte miejsce trasy,
   - okno od godziny przed wizytą do 23:00, zaznacz „ogłoszone w trakcie dnia” z godziną ok. 1,5 h przed wizytą,
   - *Dzień → Symuluj dzień → ▶ start*: zegar staje w chwili ogłoszenia, niebieski plan omija to miejsce, oś *Plan bez zmian* ma czerwone „zamknięte!”, a ten plan jest niewykonalny.
3. **Skok tłoku znany od rana** (E10): na osi *Z ponownym planowaniem* wizyta w tym miejscu przesuwa się poza okno albo znika. Koszt zdarzeń jest mały (rzędu 0,01–0,1).
4. **Utrudnienie w ruchu** (np. ×50, promień 300 m na trasie, ogłoszone w trakcie dnia): nowy plan omija przejścia przez obszar.
5. **▶ iteracje kolonii** na karcie ponownego planowania: mrówki startują w ostatnim odwiedzonym miejscu. Przy 10 iteracjach widać różnicę ciepły/zimny start (E13b).
6. **YAML:** *Pobierz YAML*, *usuń wszystkie*, *Wczytaj YAML* tego pliku przywraca te same zdarzenia. Wczytaj też np. `antroute/scenario/examples/all_events.yaml`. Zdarzenia z `@top:<Kategoria>` działają, ale nie mają znacznika na mapie, dopóki nie przeliczysz dnia.
7. **Błędny YAML** (np. nieznany typ zdarzenia) daje czerwony komunikat pod przyciskami.

## Uwaga o ocenie przerwanego przejścia (do decyzji zespołu)

Przy ogłoszeniu w trakcie przejścia (D7) nowy plan zaczyna się w ostatnim odwiedzonym miejscu o godzinie ogłoszenia. Ostateczna trasa jest jednak oceniana przez `evaluate_route(truth, trasa)` jako ciągła trasa: z ostatniego miejsca idzie od razu do nowego celu, zaraz po końcu pobytu, a nie od godziny ogłoszenia. Taka ocena nie liczy czasu straconego na przerwane przejście, więc jest trochę optymistyczna.

W widoku Dzień widać to jako użytkownika, który przed ogłoszeniem idzie już do nowego celu. To nie jest błąd UI: oś czasu i zysk pokazują dokładnie to, co liczy model. Jeśli zespół chce to poprawić, trzeba zmienić ocenę w `replan.py` / `common.py` (np. doliczyć czas oczekiwania do chwili ogłoszenia), a to zmieni wyniki E11–E13b.
