"""UI phase F5: /api/compare and the CP-SAT job (docs/12-ui.md 12.6). Needs data."""

from __future__ import annotations

import os
import time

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


INSTANCE = {"n": 25, "start": "times_square", "seed": 0}
PROBLEM = {"persona": "culture", "start_time": "09:00", "budget_min": 300, "day_type": "weekday"}


def test_compare_methods(client):
    body = {"instance": INSTANCE, "problem": PROBLEM, "seeds": 2,
            "methods": ["acs_ls", "greedy", "random", "acs_ls+static"],
            "override": {"iterations": 300}}
    r = client.post("/api/compare", json=body)
    assert r.status_code == 200, r.text
    out = r.json()
    res = {x["method"]: x for x in out["results"]}
    assert list(res) == body["methods"]
    assert all(x["runs"] == 2 for x in res.values())
    assert res["acs_ls"]["profit_mean"] >= res["greedy"]["profit_mean"] - 1e-9
    assert min(x["gap_pct"] for x in res.values()) == 0.0
    assert res["acs_ls+static"]["avg_crowd"] >= res["acs_ls"]["avg_crowd"] - 1e-9
    # the shown route is the run with the first seed, identical to /solve
    one = client.post("/api/solve", json={"instance": INSTANCE, "problem": PROBLEM,
                                          "solver": {"method": "acs_ls", "seed": 1,
                                                     "override": {"iterations": 300}}}).json()
    assert res["acs_ls"]["summary"]["profit"] == pytest.approx(one["summary"]["profit"])


@pytest.mark.parametrize("patch", [
    {"methods": []},
    {"methods": ["acs_ls", "acs_ls"]},
    {"methods": ["acs_ls", "greedy", "random", "acs_a", "acs_b"]},
    {"methods": ["cpsat"]},
    {"seeds": 9},
])
def test_compare_invalid(client, patch):
    body = {"instance": INSTANCE, "problem": PROBLEM, "methods": ["acs_ls"], **patch}
    assert client.post("/api/compare", json=body).status_code == 422


def test_exact_job(client):
    body = {"instance": INSTANCE, "problem": PROBLEM, "time_limit_s": 15,
            "solver": {"method": "acs_ls", "seed": 1, "override": {"iterations": 300}}}
    r = client.post("/api/jobs/exact", json=body)
    assert r.status_code == 202, r.text
    job = r.json()["job_id"]
    st = {}
    for _ in range(240):                       # CP-SAT limit 15 s + ACS + model building
        st = client.get(f"/api/jobs/{job}").json()
        if st["status"] in ("done", "failed"):
            break
        time.sleep(0.5)
    assert st["status"] == "done", st
    res = st["result"]
    assert res["cpsat_status"] in ("OPTIMAL", "FEASIBLE")
    assert res["gap_pct"] >= 0.0
    # the bound of the discrete model (D10) may be a little below a continuous profit
    assert res["bound"] >= res["acs_profit"] * 0.99
    assert res["cpsat"]["summary"]["n_visits"] > 0


@pytest.mark.parametrize("patch", [
    {"instance": {"n": 50, "start": "times_square", "seed": 0}},
    {"problem": {**PROBLEM, "scenario": {"events": [
        {"type": "traffic", "center": [40.758, -73.9855], "radius_m": 300,
         "window": ["10:00", "12:00"], "factor": 2}]}}},
    {"time_limit_s": 5},
])
def test_exact_invalid(client, patch):
    body = {"instance": INSTANCE, "problem": PROBLEM, "time_limit_s": 15, **patch}
    assert client.post("/api/jobs/exact", json=body).status_code == 422


def test_unknown_job(client):
    assert client.get("/api/jobs/nope").status_code == 404
    assert client.delete("/api/jobs/nope").status_code == 404
