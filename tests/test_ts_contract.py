"""UI: web/src/api/types.ts must have the same fields as antroute/api/schemas.py (docs/12-ui.md 12.6).

The TypeScript types are written by hand; this test fails when one side changes without the other.
"""

from __future__ import annotations

import re

import pytest

from antroute.api import schemas
from antroute.config import ROOT

TS = ROOT / "web" / "src" / "api" / "types.ts"
MODELS = ["InstanceSpec", "InstanceRequest", "EventSpec", "ScenarioSpec", "ProblemSpec",
          "AcoOverride", "SolverSpec", "SolveRequest", "Venue", "StartPoint", "InstanceResponse",
          "Visit", "RouteSummary", "LocalSearchStep", "TraceFrame", "Trace", "SolveResponse",
          "Category", "Limits", "MetaResponse", "ExplainRequest", "ExplainCandidate",
          "ExplainResponse", "DayRequest", "ScenarioParseRequest", "ScenarioParseResponse",
          "DayEvent", "DayPlan", "DayRoute", "CrowdTimeline", "DayResponse",
          "CompareRequest", "CompareResult", "CompareResponse", "ExactRequest", "ExactResult",
          "JobStatus"]

pytestmark = pytest.mark.skipif(not TS.exists(), reason="web/ is not in the repository")


def ts_fields(text: str, name: str) -> set[str] | None:
    m = re.search(rf"export interface {name}(?: extends (\w+))? \{{(.*?)\n\}}", text, re.S)
    if not m:
        return None
    fields = set(re.findall(r"^\s+(\w+)\??:", m.group(2), re.M))
    if m.group(1):
        fields |= ts_fields(text, m.group(1)) or set()
    return fields


@pytest.mark.parametrize("name", MODELS)
def test_interface_matches_model(name):
    text = TS.read_text(encoding="utf-8")
    ts = ts_fields(text, name)
    assert ts is not None, f"interface {name} missing in {TS.name}"
    py = set(getattr(schemas, name).model_fields)
    assert ts == py, f"{name}: only in Python {py - ts}, only in TS {ts - py}"


def test_method_literal_matches():
    text = TS.read_text(encoding="utf-8")
    block = text.split("export type Method")[1].split(";")[0]
    assert sorted(re.findall(r'"([^"]+)"', block)) == sorted(schemas.Method.__args__)
