"""UI phase F3: /api/explain (docs/12-ui.md 12.6, 12.8). Needs data, like test_api.py."""

from __future__ import annotations

import os

import pytest

os.environ["ANTROUTE_API_WORKERS"] = "0"
pytest.importorskip("fastapi")
pytest.importorskip("httpx")

from fastapi.testclient import TestClient  # noqa: E402

from antroute.api import service  # noqa: E402

pytestmark = pytest.mark.skipif(not service.data_available(),
                                reason="no data: run the pipeline or antroute.api.bundle")


@pytest.fixture(scope="module")
def client():
    from antroute.api.app import app

    with TestClient(app) as c:
        yield c


def base(method="acs_ls"):
    return {"instance": {"n": 25, "start": "times_square", "seed": 0},
            "problem": {"persona": "culture", "start_time": "09:00", "budget_min": 300,
                        "day_type": "weekday"},
            "solver": {"method": method, "seed": 1, "record": "full",
                       "override": {"iterations": 200}}}


def test_explain_every_step_of_a_frame(client):
    solved = client.post("/api/solve", json=base()).json()
    frame = solved["trace"]["frames"][-1]
    route = frame["best_route"]
    for k, nxt in enumerate(route):
        r = client.post("/api/explain", json={**base(), "iteration": frame["it"],
                                              "prefix": route[:k], "next": nxt})
        assert r.status_code == 200, r.text
        out = r.json()
        assert out["step"] == k + 1
        assert sum(c["p_total"] for c in out["candidates"]) == pytest.approx(1.0, abs=1e-4)
        assert sum(c["chosen"] for c in out["candidates"]) == 1
        assert sum(c["greedy_pick"] for c in out["candidates"]) == 1


def test_explain_first_iteration(client):
    out = client.post("/api/explain", json={**base(), "iteration": 1}).json()
    assert out["current_label"] == "start" and out["candidates"]
    assert all(c["tau_rel"] == pytest.approx(1.0) for c in out["candidates"])


@pytest.mark.parametrize("patch", [
    {"solver": {"method": "greedy", "seed": 1, "record": "none", "override": {}}},
    {"iteration": 999},                      # more than the 200 iterations of the run
    {"iteration": 0},
    {"prefix": [1, 1]},
    {"prefix": [0]},
    {"prefix": [9999]},
])
def test_explain_invalid(client, patch):
    body = {**base(), "iteration": 10, **patch}
    assert client.post("/api/explain", json=body).status_code == 422
