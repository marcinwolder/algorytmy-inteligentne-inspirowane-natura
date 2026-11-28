"""UI phase F1: API contract (docs/12-ui.md 12.6, 12.13).

Runs the app in-process (ANTROUTE_API_WORKERS=0). Needs data: data/processed or deploy/data.
"""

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


def req(method="acs_ls", record="none", n=25, seed=1, events=None, **problem):
    return {"instance": {"n": n, "start": "times_square", "seed": 0},
            "problem": {"persona": "culture", "start_time": "09:00", "budget_min": 300,
                        "day_type": "weekday", **problem,
                        **({"scenario": {"events": events}} if events else {})},
            "solver": {"method": method, "seed": seed, "record": record,
                       "override": {"iterations": 300}}}


# ---------------------------------------------------------------- meta, health, instances


def test_health_and_meta(client):
    assert client.get("/api/health").json()["data"] is True
    m = client.get("/api/meta").json()
    assert len(m["categories"]) == 11
    assert set(m["profiles"]) >= {"weekday", "weekend"}
    assert all(len(v) == 24 for v in m["profiles"]["weekday"].values())
    assert "acs_ls" in m["methods"] and "culture" in m["personas"]
    assert client.get("/openapi.json").status_code == 200


def test_instances_are_deterministic(client):
    body = {"n": 25, "start": "times_square", "seed": 3}
    a, b = client.post("/api/instances", json=body).json(), client.post("/api/instances",
                                                                        json=body).json()
    assert a == b
    assert len(a["venues"]) == 25 and a["start"]["name"] == "times_square"
    assert [v["node"] for v in a["venues"]] == list(range(1, 26))


def test_custom_start(client):
    ok = client.post("/api/instances", json={"n": 25, "start": [40.7484, -73.9857], "seed": 0})
    assert ok.status_code == 200 and ok.json()["start"]["name"] == "custom"
    # inside the bounding box, but in New Jersey across the Hudson
    bad = client.post("/api/instances", json={"n": 25, "start": [40.7400, -74.0290], "seed": 0})
    assert bad.status_code == 422


# ---------------------------------------------------------------- solve


@pytest.mark.parametrize("method", ["greedy", "random", "acs_a", "acs_ls"])
def test_solve_profit_matches_evaluate(client, method):
    from antroute.model.evaluate import evaluate_route

    body = req(method)
    r = client.post("/api/solve", json=body)
    assert r.status_code == 200, r.text
    out = r.json()
    problem, _ = service.build_problem(
        {"instance": body["instance"], "problem": {**body["problem"], "lam": None,
                                                   "scenario": None}})
    rep = evaluate_route(problem.with_events(None), [v["node"] for v in out["visits"]])
    assert out["summary"]["profit"] == pytest.approx(rep.profit, abs=1e-5)
    assert out["summary"]["feasible"] is True


def test_same_seed_same_response(client):
    a = client.post("/api/solve", json=req()).json()
    b = client.post("/api/solve", json=req()).json()
    assert a["visits"] == b["visits"] and a["summary"]["profit"] == b["summary"]["profit"]


def test_acs_ls_not_worse_than_greedy(client):
    g = client.post("/api/solve", json=req("greedy")).json()["summary"]["profit"]
    a = client.post("/api/solve", json=req("acs_ls")).json()["summary"]["profit"]
    assert a >= g - 1e-9


def test_record_full_trace(client):
    out = client.post("/api/solve", json=req(record="full")).json()
    tr = out["trace"]
    assert tr["iterations_total"] == 300 and len(tr["history"]) == 300
    assert 50 <= len(tr["frames"]) <= 300
    assert tr["frames"][-1]["best_profit"] == pytest.approx(out["summary"]["planner_profit"],
                                                            abs=1e-5)
    assert all(len(f["edges"]) <= 500 for f in tr["frames"])


def test_record_summary_and_none(client):
    s = client.post("/api/solve", json=req(record="summary")).json()
    assert len(s["history"]) == 300 and "trace" not in s
    n = client.post("/api/solve", json=req(record="none")).json()
    assert "history" not in n and "trace" not in n


def test_crowd_penalty_off_gives_more_crowd(client):
    on = client.post("/api/solve", json=req("acs_ls")).json()["summary"]
    off = client.post("/api/solve", json=req("acs_ls+static")).json()["summary"]
    assert off["avg_crowd"] >= on["avg_crowd"] - 1e-9


def test_events_known_and_announced(client):
    ev = {"type": "closure", "venue": "@top:Coffee Shop", "window": ["08:00", "20:00"]}
    known = client.post("/api/solve", json=req(events=[ev])).json()
    assert known["summary"]["events_unknown_to_planner"] == 0
    assert known["summary"]["feasible"] is True
    late = client.post("/api/solve", json=req(events=[{**ev, "announced": "12:00"}])).json()
    assert late["summary"]["events_unknown_to_planner"] == 1


# ---------------------------------------------------------------- validation (422)


@pytest.mark.parametrize("patch", [
    {"instance": {"n": 5, "start": "times_square", "seed": 0}},
    {"instance": {"n": 25, "start": "nowhere", "seed": 0}},
    {"solver": {"method": "cpsat"}},
    {"solver": {"method": "acs_ls", "override": {"iterations": 99999}}},
    {"solver": {"method": "acs_ls", "override": {"colour": 1}}},
    {"problem": {"start_time": "25:00"}},
    {"problem": {"persona": "astronaut"}},
    {"problem": {"persona": {"Coffee Shop": 2.0}}},
    {"problem": {"persona": {"Zoo": 1.0}}},
    {"problem": {"scenario": {"events": [{"type": "flood", "window": ["10:00", "11:00"]}]}}},
    {"problem": {"scenario": {"events": [{"type": "closure", "window": ["10:00", "11:00"]}]}}},
    {"problem": {"scenario": {"events": [{"type": "closure", "venue": "no-such-venue",
                                          "window": ["10:00", "11:00"]}]}}},
])
def test_invalid_requests(client, patch):
    body = req()
    for k, v in patch.items():
        body[k] = {**body[k], **v}
    assert client.post("/api/solve", json=body).status_code == 422
