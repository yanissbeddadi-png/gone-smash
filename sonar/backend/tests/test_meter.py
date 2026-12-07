"""Premier temps de mesure et signature (analysis/meter.py) sur signaux de vérité terrain connue."""

from __future__ import annotations

from collections.abc import Callable
from pathlib import Path
from typing import Any

import numpy as np
import pytest

from app.analysis import beats as beats_mod
from app.analysis import features as feat
from app.analysis import meter
from app.analysis import tempo as tempo_mod
from tests import synth

Analyzer = Callable[[np.ndarray], tuple[feat.Features, dict[str, Any]]]


@pytest.fixture(scope="module")
def grid(tmp_path_factory: pytest.TempPathFactory) -> Analyzer:
    d: Path = tmp_path_factory.mktemp("meter")
    counter = iter(range(10_000))

    def run(y: np.ndarray) -> tuple[feat.Features, dict[str, Any]]:
        p = d / f"{next(counter)}.wav"
        synth.write_wav(str(p), y)
        f = feat.extract(str(p))
        t = tempo_mod.estimate(f)
        return f, beats_mod.track(f, t)

    return run


def hit_rate(est: list[float], truth: np.ndarray, tol: float = 0.07) -> float:
    """Part des vrais premiers temps (dans l'étendue détectée) retrouvés à ±tol."""
    e = np.asarray(est)
    inside = truth[(truth >= e.min() - tol) & (truth <= e.max() + tol)]
    if len(inside) == 0:
        return 0.0
    return float(np.mean([np.min(np.abs(e - t)) <= tol for t in inside]))


@pytest.mark.parametrize("first", [0, 1, 2, 3])
def test_4_4_phase_found(grid: Analyzer, first: int) -> None:
    y, _, downbeats = synth.bar_track(124, 4, 32, first_downbeat_beat=first)
    m = meter.estimate(*grid(y))
    assert m["status"] == "completed", m
    assert m["beatsPerBar"] == 4 and m["signature"] == "4/4"
    assert hit_rate(m["downbeats"], downbeats) >= 0.9
    assert m["barCount"] == len(m["downbeats"])
    assert m["phaseChanges"] == [] and m["confidence"]["level"] == "high"


def test_3_4_found(grid: Analyzer) -> None:
    # 120 BPM : à 150 BPM le module tempo (inchangé depuis 1.1.0) retient 75 BPM pour cette valse ;
    # la mesure ne peut alors être juste qu'à l'échelle de cette grille (limite documentée).
    y, _, downbeats = synth.bar_track(120, 3, 32)
    m = meter.estimate(*grid(y))
    assert m["status"] == "completed", m
    assert m["beatsPerBar"] == 3 and m["signature"] == "3/4"
    assert hit_rate(m["downbeats"], downbeats) >= 0.9


def test_flat_clicks_weak_accents(grid: Analyzer) -> None:
    m = meter.estimate(*grid(synth.flat_clicks(120, 60.0)))
    assert m["status"] == "unavailable"
    assert m["reason"] == "WEAK_ACCENTS"
    assert "downbeats" not in m or not m["downbeats"]


def test_too_short_not_enough_bars(grid: Analyzer) -> None:
    y, _, _ = synth.bar_track(120, 4, 5)
    m = meter.estimate(*grid(y))
    assert (m["status"], m["reason"]) == ("unavailable", "NOT_ENOUGH_BARS")


def test_no_beats(grid: Analyzer) -> None:
    f, _ = grid(synth.bar_track(120, 4, 10)[0])
    m = meter.estimate(f, {"status": "unavailable", "reason": "TOO_FEW_BEATS"})
    assert (m["status"], m["reason"]) == ("unavailable", "NO_BEATS")


def test_half_bar_alternative(grid: Analyzer) -> None:
    y, _, _ = synth.bar_track(124, 4, 32)
    m = meter.estimate(*grid(y))
    alt = m["alternative"]
    assert alt is not None
    assert alt["beatsPerBar"] == 4 and alt["phase"] == (m["phase"] + 2) % 4, alt
    assert 0 <= m["confidence"]["score"] <= 1


def test_phase_flip_flags_zone(grid: Analyzer) -> None:
    a, _, _ = synth.bar_track(124, 4, 16)
    b, _, _ = synth.bar_track(124, 4, 16, first_downbeat_beat=2)
    # On colle B juste après le dernier temps de A pour garder une pulsation continue.
    a_end = round((0.5 + 64 * 60 / 124) * synth.SR)
    y = np.concatenate([a[:a_end], b[int(0.5 * synth.SR) :]])
    m = meter.estimate(*grid(y))
    assert m["status"] == "completed"
    assert m["uncertainZones"], m["stability"]
    assert m["confidence"]["level"] != "high"
    assert m["phaseChanges"] and abs(m["phaseChanges"][0] - (0.5 + 64 * 60 / 124)) < 2 * 60 / 124


def test_silent_intro_no_early_downbeat(grid: Analyzer) -> None:
    y, _, downbeats = synth.bar_track(124, 4, 24)
    f, b = grid(np.concatenate([synth.silence(8.0), y]))
    m = meter.estimate(f, b)
    assert m["status"] == "completed"
    assert m["downbeats"][0] >= b["times"][0]
    assert hit_rate(m["downbeats"], downbeats + 8.0) >= 0.9


@pytest.mark.parametrize("bpm", [120, 125, 130, 135])
def test_flat_clicks_weak_accents_any_tempo(grid: Analyzer, bpm: int) -> None:
    m = meter.estimate(*grid(synth.flat_clicks(bpm, 60.0)))
    assert m["status"] == "unavailable" and m["reason"] == "WEAK_ACCENTS", (m.get("signature"), m.get("confidence"))


def test_identical_bars_four_on_the_floor_weak_accents(grid: Analyzer) -> None:
    """Grosse caisse sur chaque temps + charley à contretemps, mesures identiques : aucun premier temps à inventer."""
    dur = 60.0
    y = np.zeros(int(dur * synth.SR), np.float32)
    for t in synth.beat_times(125, dur):
        synth.place(y, synth.kick(), t, 0.9)
        synth.place(y, synth.hat(), t + 0.24, 0.6)
    m = meter.estimate(*grid(y))
    assert m["status"] == "unavailable", (m.get("signature"), m.get("confidence"))


def test_tempo_change_caps_level_and_flags_zone(tmp_path: Path) -> None:
    a, _, _ = synth.bar_track(120, 4, 20)
    b, _, _ = synth.bar_track(132, 4, 20)
    y = np.concatenate([a[: -int(0.5 * synth.SR)], b[int(0.5 * synth.SR) :]])
    p = tmp_path / "tc.wav"
    synth.write_wav(str(p), y)
    f = feat.extract(str(p))
    t = tempo_mod.estimate(f)
    m = meter.estimate(f, beats_mod.track(f, t), t)
    assert m["status"] == "completed", m.get("reason")
    assert m["confidence"]["level"] != "high"
    assert any(z["reason"] == "TEMPO_CHANGE" for z in m["uncertainZones"]), m["uncertainZones"]
