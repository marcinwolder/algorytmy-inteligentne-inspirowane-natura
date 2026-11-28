# Faza F3: widok Kolonia i wyjaśnienie kroku mrówki

Zakres zgodny z `docs/12-ui.md`: pakiety UI3 (część frontendowa) i UI4.

Nowe możliwości:

- **Zakładka Kolonia** odtwarza zapisany przebieg ACS:
  - odtwarzacz: start/pauza, klatka po klatce, „następna poprawa”, suwak, tempo 0,5–4×,
  - mapa w każdej klatce: feromon τ (grubość krawędzi), trasy 10 mrówek z danej iteracji, najlepsza trasa do tej pory, antyferomon φ w wybranej porze dnia,
  - przełącznik „trasa przed przeszukiwaniem lokalnym” (czerwona) dla klatek, w których LS poprawiło trasę.
- **Krzywa zbieżności** jak w E2, z kursorem zsynchronizowanym z odtwarzaczem. Klik w wykres skacze do danej iteracji.
- **Mapa ciepła antyferomonu:** miejsca × 30-minutowe przedziały dnia. Klik w kolumnę pokazuje ją na mapie.
- **„Wyjaśnij krok mrówki”:** dla każdego kroku najlepszej trasy z bieżącej klatki tabela kandydatów z kolumnami:
  - godzina przybycia, tłok, η (zysk na minutę), τ/τ₀, φ,
  - waga `τ·η^β·(1+φ)^(−γ)`, prawdopodobieństwo wyboru,
  - oznaczenia: ★ = największa waga (wybierana z prawdopodobieństwem q₀), ✓ = wybór, który jest na trasie.
  Na mapie kandydaci są zaznaczeni zielonymi kółkami, a ich rozmiar odpowiada prawdopodobieństwu.
- **Backend:** endpoint `POST /api/explain` i moduł `antroute/solvers/explain.py`.

Stan kolonii dla iteracji k serwer odtwarza, uruchamiając ten sam ACS z tym samym ziarnem przez k − 1 iteracji (decyzja U8). To działa, bo przebieg jest deterministyczny (test K7). Wyniki wyjaśnienia liczą te same jądra co `build_route`.

## Pliki w paczce

Paczka zawiera tylko pliki nowe i zmienione. Skopiuj je do repozytorium z nadpisaniem.

| Plik | Stan | Co się zmieniło |
| --- | --- | --- |
| `antroute/solvers/explain.py` | nowy | `colony_state()` i `explain_step()` |
| `antroute/api/schemas.py` | zmieniony | modele `ExplainRequest`, `ExplainCandidate`, `ExplainResponse` |
| `antroute/api/service.py` | zmieniony | funkcja `explain()`; poprawiona kolejność importów w `solve()` (zgłaszał ją ruff) |
| `antroute/api/app.py` | zmieniony | endpoint `POST /api/explain` |
| `tests/test_explain.py` | nowy | testy `explain_step` na sztucznych problemach (bez danych) |
| `tests/test_api_explain.py` | nowy | testy endpointu (potrzebne dane) |
| `tests/test_ts_contract.py` | zmieniony | dopisane modele `Explain*` |
| `web/src/components/colony/*` | nowe | `ColonyView`, `ColonyMap`, `Player`, `ConvergenceChart`, `PhiHeatmap`, `ExplainPanel` |
| `web/src/components/DeckMap.tsx` | nowy | wspólna mapa MapLibre + deck.gl (wydzielona z `MapView`) |
| `web/src/components/PlanView.tsx` | nowy | widok Plan przeniesiony z `App.tsx`, bez zmian w działaniu |
| `web/src/components/ApiProblem.tsx` | nowy | komunikat błędu API (przeniesiony z `App.tsx`) |
| `web/src/components/MapView.tsx` | zmieniony | korzysta z `DeckMap`, działa tak samo |
| `web/src/App.tsx` | zmieniony | działające zakładki Plan i Kolonia |
| `web/src/api/types.ts`, `client.ts` | zmienione | typy i wywołanie `/explain` |
| `web/src/lib/colony.ts`, `colony.test.ts` | nowe | funkcje pomocnicze widoku Kolonia + testy |
| `web/src/store/plan.ts` | zmieniony | domyślnie `record: "full"`: jedno uruchomienie zasila oba widoki |
| `web/vite.config.ts` | zmieniony | domyślny adres backendu `http://127.0.0.1:8000` zamiast `localhost` |

Nowych bibliotek nie ma (`package.json` i `pyproject.toml` bez zmian).

> **Uwaga na port:** nadpisanie `web/vite.config.ts` przywraca domyślny port 8000. Przy backendzie na 8007 uruchamiaj frontend tak:
> ```bash
> ANTROUTE_API=http://127.0.0.1:8007 npm run dev
> ```
> albo zmień port w tej jednej linii pliku, jak poprzednio.

## Uruchomienie i testy

```bash
# backend: testy (z katalogu głównego)
uv run pytest tests/ -rs
uv run ruff check antroute tests

# frontend: typy i testy
cd web
npm run typecheck
npm test

# aplikacja: dwa terminale
ANTROUTE_API_WORKERS=1 uv run uvicorn antroute.api.app:app --reload --port 8007
cd web && ANTROUTE_API=http://127.0.0.1:8007 npm run dev
```

## Co sprawdzić ręcznie w przeglądarce

1. **Plan działa jak wcześniej:** lista kontrolna z `F2-README.md`. Mapa jest teraz osobnym komponentem, więc warto to sprawdzić.
2. **Kolonia:** „Zaplanuj trasę” z metodą ACS-LS, potem zakładka *Kolonia*. Na mapie widać pierwszą klatkę: szare trasy mrówek i czarną najlepszą trasę.
3. **▶ odtwórz:** pomarańczowe krawędzie feromonu skupiają się wokół najlepszej trasy, a kursor na krzywej zbieżności przesuwa się. Przy ACS-LS najlepsza trasa zwykle przestaje się zmieniać po kilkudziesięciu iteracjach (jak w E2).
4. **„następna poprawa ⏭”** skacze do klatek ze strzałką „↑ poprawa w tej iteracji”. Klik w wykres zbieżności przenosi odtwarzacz.
5. **Przeszukiwanie lokalne:** w klatce z napisem „przeszukiwanie lokalne poprawiło trasę iteracji” włącz „trasa przed przeszukiwaniem lokalnym”. Pojawi się czerwona trasa przed LS.
6. **Wyjaśnienie:**
   - w pierwszej klatce kliknij „start → #…”: wszystkie τ/τ₀ są równe 1,00 (feromon jeszcze się nie zmienił), a ★ ma miejsce z największym η,
   - w późniejszej klatce τ/τ₀ na krawędziach trasy jest wyraźnie większe niż 1,
   - prawdopodobieństwa w kolumnie P(wybór) sumują się do 100%,
   - przycisk „… → powrót” pokazuje, dlaczego mrówka kończy trasę.
7. **Metoda zachłanna albo losowa:** zakładka Kolonia pokazuje komunikat, że animacja jest tylko dla ACS.
8. **Porównanie z ACS-A** (metoda „ACS-A”, q₀ = 0,9): zbieżność jest wolniejsza i bardziej schodkowa, a feromon skupia się mocniej (E2, E4).

## Czego się spodziewać po antyferomonie

W scenariuszu bez zdarzeń antyferomon pochodzi tylko od mrówek: z wizyt w miejscach z tłokiem C > θ = 0,7. Metoda główna unika tłoku, więc mapa ciepła bywa prawie pusta. Mocniej widać go przy metodzie „ACS-LS bez kary za tłok” albo przy starcie w godzinach szczytu, np. 17:00. Pod mapą ciepła jest nota, że w E1 i E13 antyferomon nie zmieniał tras (decyzja U10). Zdarzenia i tryb przybliżonej wiedzy dochodzą w F4 i pakiecie A.
