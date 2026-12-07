"""Vérité terrain des signaux synthétiques à mesure et sections connues (tests/synth.py)."""

from __future__ import annotations

import numpy as np
import pytest

from . import synth


@pytest.mark.parametrize(("bpb", "first"), [(4, 0), (4, 3), (3, 1)])
def test_bar_track_downbeats_every_n_beats(bpb: int, first: int) -> None:
    y, beats, downbeats = synth.bar_track(124, bpb, 12, first_downbeat_beat=first)
    np.testing.assert_allclose(downbeats, beats[first::bpb])
    assert len(downbeats) == 12
    assert len(y) >= int((beats[-1] + 0.3) * synth.SR)

    # Le premier temps est plus fort qu'un temps faible : énergie mesurée sur 50 ms.
    def energy(t: float) -> float:
        i = round(t * synth.SR)
        return float(np.sum(y[i : i + int(0.05 * synth.SR)] ** 2))

    assert energy(downbeats[2]) > energy(downbeats[2] + 60 / 124)


def test_sectioned_track_boundaries() -> None:
    layout = [("intro", 4), ("build", 2), ("main", 4), ("break", 2), ("outro", 2)]
    y, starts, downbeats = synth.sectioned_track(124, layout)
    bar = 4 * 60 / 124
    expected = 0.5 + np.cumsum([0] + [b for _, b in layout[:-1]]) * bar
    np.testing.assert_allclose(starts, expected)
    assert len(downbeats) == sum(b for _, b in layout)
    np.testing.assert_allclose(np.diff(downbeats), bar)

    # Le break n'a pas de percussion : beaucoup moins d'énergie que la partie pleine.
    def rms(a: float, b: float) -> float:
        return float(np.sqrt(np.mean(y[int(a * synth.SR) : int(b * synth.SR)] ** 2)))

    assert rms(starts[3], starts[4]) < 0.5 * rms(starts[2], starts[3])


def test_flat_clicks_identical() -> None:
    y = synth.flat_clicks(120, 10.0)
    i0, i1 = round(1.0 * synth.SR), round(1.5 * synth.SR)
    n = int(0.03 * synth.SR)
    np.testing.assert_allclose(y[i0 : i0 + n], y[i1 : i1 + n])
