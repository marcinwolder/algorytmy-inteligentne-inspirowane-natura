"""Package H: opening hours per category (off by default, on in the API)."""

from __future__ import annotations

import numpy as np
import pytest
from conftest import make_instance, make_problem

from antroute.config import load_config, parse_hhmm
from antroute.model.evaluate import evaluate_route, in_opening_hours
from antroute.model.problem import hours_columns

CATS = ["Bar", "Museum", "Movie Theater", "Coffee Shop"]
TABLE = {"Bar": ["16:00", "04:00"], "Museum": ["10:00", "17:30"],
         "Movie Theater": ["10:00", "01:00"]}


@pytest.fixture
def prof():
    return np.hstack([np.ones((len(CATS), 24)), hours_columns(CATS, TABLE)])


@pytest.mark.parametrize("c, a, b, expected", [
    (0, "09:00", "10:00", False),     # bar in the morning
    (0, "16:00", "17:00", True),
    (0, "23:30", "24:30", True),      # across midnight
    (0, "25:00", "26:00", True),      # 01:00-02:00 of the next day (time > 24 h)
    (0, "03:00", "04:00", True),      # early morning: open since 16:00 the day before
    (0, "03:30", "04:30", False),     # stay past closing
    (1, "09:30", "11:00", False),     # museum before opening
    (1, "16:00", "17:30", True),      # ends exactly at closing
    (1, "16:30", "18:00", False),
    (2, "23:00", "25:00", True),      # cinema until 01:00
    (2, "23:30", "25:30", False),
    (3, "03:00", "04:00", True),      # not in the table: always open
])
def test_in_opening_hours(prof, c, a, b, expected):
    assert in_opening_hours(prof, c, parse_hhmm(a), parse_hhmm(b)) is expected


def test_without_hour_columns_always_open():
    assert in_opening_hours(np.ones((1, 24)), 0, 540.0, 600.0)


def test_hours_columns():
    h = hours_columns(CATS, TABLE)
    assert h.tolist() == [[960, 1680], [600, 1050], [600, 1500], [0, 1440]]


def test_disabled_by_default_keeps_the_model(cfg):
    assert not cfg["data"].get("opening_hours_enabled")
    assert make_problem(make_instance(), cfg).prof.shape[1] == 24


def test_enabled_closes_venue_outside_hours():
    cfg = load_config(override={"data": {"opening_hours_enabled": True,
                                         "opening_hours": {"A": ["10:00", "12:00"]}}})
    inst = make_instance()                              # venue 1 has category "A"
    early = evaluate_route(make_problem(inst, cfg, start=480.0), [1])
    assert not early.feasible and early.violation == "venue closed during stay"
    assert evaluate_route(make_problem(inst, cfg, start=600.0), [1]).feasible
    assert evaluate_route(make_problem(inst, cfg, start=480.0), [2]).feasible   # "B": no hours