"""Tests des métriques du benchmark (sans audio ni réseau)."""

from __future__ import annotations

import numpy as np

from sonar_bench import metrics as m


def test_tempo_categories_and_tolerance() -> None:
    assert m.tempo_item(100, 103)["category"] == "correct"  # 3 % ≤ 4 %
    assert m.tempo_item(100, 105)["category"] == "other"
    assert m.tempo_item(100, 201)["category"] == "double"
    assert m.tempo_item(100, 49)["category"] == "half"
    assert m.tempo_item(90, 30)["category"] == "third"
    assert m.tempo_item(100, None)["category"] == "unavailable"
    assert m.tempo_item(None, 120) is None
    r = m.tempo_item(100, 200, [100])
    assert r["acc2"] and not r["acc1"] and r["refInAlternatives"]


def test_tempo_summary_counts_unavailable_as_wrong() -> None:
    s = m.tempo_summary([m.tempo_item(100, 100), m.tempo_item(100, None)])
    assert s["acc1"] == 0.5 and s["acc1Answered"] == 1.0 and s["coverage"] == 0.5


def test_beats_perfect_double_and_offbeat() -> None:
    ref = list(np.arange(0, 30, 0.5))
    assert m.beats_item(ref, ref)["f"] == 1.0
    double = m.beats_item(ref, list(np.arange(0, 30, 0.25)))
    assert double["category"] == "metrical-double" and double["recall"] == 1.0 and double["precision"] < 0.6
    off = m.beats_item(ref, list(np.arange(0.25, 30, 0.5)))
    assert off["category"] == "phase-offbeat" and off["f"] == 0.0 and off["amlt"] > 0.9
    late = m.beats_item(ref, list(np.arange(0.1, 30, 0.5)))
    assert late["category"] == "constant-offset" and abs(late["medianOffsetMs"] - 100) < 1
    assert m.beats_item(ref, None)["category"] == "unavailable"
    assert m.beats_item([], ref) is None


def test_beat_drift_measured() -> None:
    ref = np.arange(0, 60, 0.5)
    est = ref * 1.001  # 1 ms de retard en plus par seconde → 60 ms/min
    r = m.beats_item(list(ref), list(est))
    assert abs(r["driftMsPerMin"] - 60) < 2


def test_key_categories_and_mirex_scores() -> None:
    ref = {"tonic": 0, "mode": "major", "kind": "full"}
    cases = {
        (0, "major"): ("exact", 1.0),
        (7, "major"): ("fifth-above", 0.5),
        (5, "major"): ("fifth-below", 0.0),
        (9, "minor"): ("relative", 0.3),
        (0, "minor"): ("parallel", 0.2),
        (2, "major"): ("other", 0.0),
    }
    for est, (cat, score) in cases.items():
        r = m.key_item(ref, est, "completed", None)
        assert r is not None and (r["category"], r["score"]) == (cat, score), est
    und = m.key_item(ref, None, "unavailable", "LOW_CONFIDENCE")
    assert und is not None and und["category"] == "undetermined" and und["score"] == 0
    assert m.key_item({"kind": "unknown", "tonic": None}, (0, "major"), "completed", None) is None
    s = m.key_summary([m.key_item(ref, (0, "major"), "completed", None), und])
    assert s["mirexAll"] == 0.5 and s["mirexAnswered"] == 1.0 and s["coverage"] == 0.5
