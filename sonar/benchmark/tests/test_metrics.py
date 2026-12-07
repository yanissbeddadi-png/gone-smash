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


# --- Premier temps de mesure (1.2.0) ------------------------------------------------------------

REF_DB = [0.5 + 2.0 * i for i in range(12)]  # 120 BPM, 4/4 : un premier temps toutes les 2 s


def _est(downbeats: list[float], bpb: int = 4, level: str = "high") -> dict:  # type: ignore[type-arg]
    return {"status": "completed", "downbeats": downbeats, "beatsPerBar": bpb, "confidence": {"level": level}}


def test_downbeat_item_perfect() -> None:
    r = m.downbeat_item(REF_DB, 4, _est(REF_DB), beats_f=1.0)
    assert r is not None
    assert r["answered"] and r["f"] == 1.0 and r["meterCorrect"] and r["level"] == "high"


def test_downbeat_item_half_bar_shift() -> None:
    r = m.downbeat_item(REF_DB, 4, _est([t + 1.0 for t in REF_DB]))  # décalage de 2 temps
    assert r is not None and r["f"] == 0.0 and r["meterCorrect"]


def test_downbeat_item_unanswered() -> None:
    r = m.downbeat_item(REF_DB, 4, {"status": "unavailable", "reason": "WEAK_ACCENTS"})
    assert r is not None and not r["answered"] and r["reason"] == "WEAK_ACCENTS"
    assert m.downbeat_item([], 4, _est(REF_DB)) is None


def test_downbeat_summary_coverage_and_gating() -> None:
    rows = [
        m.downbeat_item(REF_DB, 4, _est(REF_DB), beats_f=1.0),
        m.downbeat_item(REF_DB, 4, _est([t + 1.0 for t in REF_DB], level="medium"), beats_f=0.5),
        m.downbeat_item(REF_DB, 3, _est(REF_DB)),
        m.downbeat_item(REF_DB, 4, {"status": "unavailable", "reason": "WEAK_ACCENTS"}),
        None,
    ]
    s = m.downbeat_summary(rows)
    assert s["nAnnotated"] == 4 and s["nAnswered"] == 3
    assert s["coverage"] == 0.75
    assert s["fAnswered"] == round((1.0 + 0.0 + 1.0) / 3, 3)
    assert s["nBeatsOk"] == 1 and s["fAnsweredBeatsOk"] == 1.0
    assert s["meterAccuracy"] == round(2 / 3, 3)
    assert s["byLevel"]["medium"] == {"n": 1, "f": 0.0}
    assert s["unavailableReasons"] == {"WEAK_ACCENTS": 1}
