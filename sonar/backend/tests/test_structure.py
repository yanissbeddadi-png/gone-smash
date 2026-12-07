"""Phrases, courbe d'énergie et sections (analysis/phrases.py, analysis/energy.py) sur signaux connus."""

from __future__ import annotations

from pathlib import Path
from typing import Any

import numpy as np
import pytest
from scipy.stats import spearmanr

from app.analysis import beats as beats_mod
from app.analysis import energy, meter, phrases
from app.analysis import features as feat
from app.analysis import tempo as tempo_mod
from tests import synth

BPM = 124
BAR = 4 * 60 / BPM
LAYOUT = [("intro", 16), ("build", 8), ("main", 32), ("break", 16), ("main", 32), ("outro", 16)]


def run_chain(y: np.ndarray, path: Path) -> tuple[feat.Features, dict[str, Any]]:
    synth.write_wav(str(path), y)
    f = feat.extract(str(path))
    b = beats_mod.track(f, tempo_mod.estimate(f))
    return f, meter.estimate(f, b)


@pytest.fixture(scope="module")
def song(tmp_path_factory: pytest.TempPathFactory) -> dict[str, Any]:
    y, starts, _ = synth.sectioned_track(BPM, LAYOUT)
    f, m = run_chain(y, tmp_path_factory.mktemp("structure") / "song.wav")
    assert m["status"] == "completed", m
    p = phrases.estimate(f, m)
    e = energy.estimate(f, m, p)
    return {"starts": starts, "meter": m, "phrases": p, "energy": e}


def test_phrase_boundaries_on_sections(song: dict[str, Any]) -> None:
    p = song["phrases"]
    assert p["status"] == "completed", p
    found = np.array([b["time"] for b in p["boundaries"]])
    for t in song["starts"][1:]:
        assert np.min(np.abs(found - t)) <= BAR + 0.1, (t, found)


def test_phrase_grid_8_or_16(song: dict[str, Any]) -> None:
    g = song["phrases"]["grid"]
    assert g is not None
    assert g["periodBars"] in (8, 16) and g["share"] >= 0.7


def test_section_roles(song: dict[str, Any]) -> None:
    e = song["energy"]
    assert e["status"] == "completed", e
    roles = [s["role"] for s in e["sections"]]
    assert roles == ["intro", "build", "main", "break", "main", "outro"], e["sections"]
    for s in e["sections"]:
        assert s["end"] > s["start"] and s["endBar"] > s["startBar"]
        assert 0.0 <= s["energy"] <= 1.0


def test_energy_curve_monotonic_in_build(song: dict[str, Any]) -> None:
    curve = song["energy"]["curve"]
    build = [c["energy"] for c in curve if song["starts"][1] - 0.2 <= c["start"] < song["starts"][2] - 0.2]
    assert len(build) >= 6
    rho = spearmanr(np.arange(len(build)), build).statistic
    assert rho > 0.8, build
    assert all(0.0 <= c["energy"] <= 1.0 for c in curve)


def test_short_track_not_enough_bars(tmp_path: Path) -> None:
    f, m = run_chain(synth.bar_track(120, 4, 10)[0], tmp_path / "short.wav")
    assert m["status"] == "completed", m
    p = phrases.estimate(f, m)
    assert (p["status"], p["reason"]) == ("unavailable", "NOT_ENOUGH_BARS")
    e = energy.estimate(f, m, p)
    assert e["status"] == "completed"
    assert e["curve"] and e["sections"] == []


def test_no_downbeats(tmp_path: Path) -> None:
    f, _ = run_chain(synth.bar_track(120, 4, 10)[0], tmp_path / "x.wav")
    m = {"status": "unavailable", "reason": "WEAK_ACCENTS"}
    p = phrases.estimate(f, m)
    assert (p["status"], p["reason"]) == ("unavailable", "NO_DOWNBEATS")
    e = energy.estimate(f, m, p)
    assert (e["status"], e["reason"]) == ("unavailable", "NO_DOWNBEATS")


def test_homogeneous_loop_invents_no_sections(tmp_path: Path) -> None:
    y, _, _ = synth.bar_track(BPM, 4, 64)
    f, m = run_chain(y, tmp_path / "loop.wav")
    assert m["status"] == "completed", m
    e = energy.estimate(f, m, phrases.estimate(f, m))
    assert e["status"] == "completed" and e["curve"]
    assert e["sections"] == [] and e["reason"] == "LOW_CONTRAST", [s["role"] for s in e["sections"]]
