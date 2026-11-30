"""UI phase F4: /api/day and /api/scenario/parse (docs/12-ui.md 12.5, 12.6). Needs data."""

from __future__ import annotations

import os

import pytest

os.environ["ANTROUTE_API_WORKERS"] = "0"
pytest.importorskip("fastapi")
pytest.importorskip("httpx")

from fastapi.testclient import TestClient  # noqa: E402

from antroute.api import service  # noqa: E402
from antroute.config import fmt_hhmm  # noqa: E402

pytestmark = pytest.mark.skipif(not service.data_available(),
                                reason="no data: run the pipeline or antroute.api.bundle")


@pytest.fixture(scope="module")
def client():
    from antroute.api.app import app

    with TestClient(app) as c:
        yield c


def base(events=None, method="acs_ls", record="none", **extra):
    return {"instance": {"n": 50, "start": "times_square", "seed": 0},
            "problem": {"persona": "culture", "start_time": "09:00", "budget_min": 480,
                        "day_type": "weekday",
                        **({"scenario": {"events": events}} if events is not None else {})},
            "solver": {"method": method, "seed": 0, "record": record,
                       "override": {"iterations": 400}},
            **extra}


@pytest.fixture(scope="module")
def closure_case(client):
    """A venue of the plan without events, closed from before its visit, announced later."""
    plan = client.post("/api/solve", json=base()).json()
    visits = [v for v in plan["visits"] if v["arrival"] >= 9 * 60 + 150]
    assert visits, "the plan has no visit late enough for the test"
    target = visits[0]
    event = {"type": "closure", "venue": target["venue_id"],
             "window": [fmt_hhmm(target["arrival"] - 60), "23:00"],
             "announced": fmt_hhmm(target["arrival"] - 90)}
    return plan, target, event


def test_day_without_events_equals_the_plan(client):
    out = client.post("/api/day", json=base(events=[])).json()
    plan = client.post("/api/solve", json=base()).json()
    assert len(out["plans"]) == 1 and out["plans"][0]["kind"] == "morning"
    assert out["final"]["summary"]["profit"] == pytest.approx(plan["summary"]["profit"], abs=1e-6)
    assert out["baseline"]["summary"]["profit"] == pytest.approx(out["final"]["summary"]["profit"])
    assert out["event_cost"] == pytest.approx(0.0, abs=1e-9)
    assert [v["node"] for v in out["fixed"]["visits"]] == [v["node"] for v in plan["visits"]]


def test_closure_announced_during_the_day(client, closure_case):
    plan, target, event = closure_case
    r = client.post("/api/day", json=base(events=[event]))
    assert r.status_code == 200, r.text
    out = r.json()
    kinds = [p["kind"] for p in out["plans"]]
    assert kinds == ["morning", "replan"]
    morning, replan = out["plans"]
    assert target["node"] in morning["route"]                 # the morning plan does not know it
    assert replan["route"][: len(replan["committed"])] == replan["committed"]
    final_nodes = [v["node"] for v in out["final"]["visits"]]
    assert target["node"] not in final_nodes                  # closed until 23:00: dropped
    assert out["final"]["summary"]["feasible"] is True
    # the blind plan goes there anyway: infeasible, the visit is flagged
    assert out["fixed"]["summary"]["feasible"] is False
    flagged = [v for v in out["fixed"]["visits"] if v.get("issue") == "closed"]
    assert [v["node"] for v in flagged] == [target["node"]]
    assert out["baseline"]["summary"]["profit"] == pytest.approx(plan["summary"]["profit"], abs=1e-6)
    assert out["event_cost"] == pytest.approx(
        out["baseline"]["summary"]["profit"] - out["final"]["summary"]["profit"], abs=1e-6)
    ev = out["events"][0]
    assert ev["type"] == "closure" and ev["node"] == target["node"] and ev["announced"] is not None


@pytest.mark.parametrize("warm", [True, False])
def test_replan_trace_and_warm_start(client, closure_case, warm):
    _, _, event = closure_case
    out = client.post("/api/day", json=base(events=[event], record="full", warm=warm,
                                            replan_iterations=30)).json()
    morning, replan = out["plans"]
    assert morning["trace"]["iterations_total"] == 400
    assert replan["trace"]["iterations_total"] == replan["iterations"] == 30
    assert out["warm"] is warm and out["replan_iterations"] == 30


def test_crowd_timeline_shape(client):
    out = client.post("/api/day", json=base(events=[])).json()
    c = out["crowd"]
    assert c["t0"] == 540 and c["step"] == 10
    assert len(c["values"]) == 50 and all(len(row) == 480 // 10 + 1 for row in c["values"])


def test_day_with_greedy(client, closure_case):
    _, _, event = closure_case
    out = client.post("/api/day", json=base(events=[event], method="greedy")).json()
    assert [p["kind"] for p in out["plans"]][0] == "morning"
    assert all(p["trace"] is None for p in out["plans"])


def test_day_validation(client):
    assert client.post("/api/day", json=base(replan_iterations=0)).status_code == 422
    bad = {"type": "closure", "venue": "no-such-venue", "window": ["10:00", "12:00"]}
    assert client.post("/api/day", json=base(events=[bad])).status_code == 422


# ---------------------------------------------------------------- scenario YAML


def test_scenario_parse(client):
    text = """
name: test
day_type: weekend
events:
  - type: crowd_surge
    venue: "@top:Museum"
    window: ["10:00", "13:00"]
    strength: 0.8
    announced: "09:30"
  - type: traffic
    center: [40.758, -73.9855]
    radius_m: 300
    window: [720, 900]
    factor: 3
"""
    r = client.post("/api/scenario/parse", json={"text": text})
    assert r.status_code == 200, r.text
    out = r.json()
    assert out["name"] == "test" and out["day_type"] == "weekend"
    assert out["events"][0]["announced"] == "09:30"
    assert out["events"][1]["window"] == ["12:00", "15:00"]      # minutes -> HH:MM


@pytest.mark.parametrize("text", [
    "events: [",                                                  # not YAML
    "- just a list",                                              # not a mapping
    "events:\n  - type: flood\n    window: ['10:00', '11:00']",   # unknown type
    "events:\n  - type: closure\n    window: ['10:00', '11:00']", # no venue
    "events:\n  - type: closure\n    venue: x\n    window: ['10:00', '11:00']\n    colour: 1",
])
def test_scenario_parse_invalid(client, text):
    assert client.post("/api/scenario/parse", json={"text": text}).status_code == 422
