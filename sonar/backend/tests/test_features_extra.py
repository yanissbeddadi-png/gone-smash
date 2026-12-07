"""Descripteurs ajoutés en 1.2.0 (MFCC, énergies par bande) : l'enveloppe d'onsets ne doit pas bouger."""

from __future__ import annotations

import librosa
import numpy as np

from app.analysis import features

from . import synth


def test_onset_env_unchanged() -> None:
    y, _ = synth.drum_pattern(120, 20.0)
    env, mfcc, bands = features.spectral_frames(y, synth.SR)
    ref = librosa.onset.onset_strength(y=y, sr=synth.SR, hop_length=features.HOP)
    np.testing.assert_allclose(env, ref, rtol=1e-5, atol=1e-5)
    np.testing.assert_array_equal(env, features.onset_envelope(y, synth.SR))
    assert mfcc.shape == (features.N_MFCC, len(env))
    assert bands.shape == (3, len(env))


def test_band_energy_separates_kick_and_hat() -> None:
    def bands_of(sample: np.ndarray) -> np.ndarray:
        y = np.zeros(synth.SR * 4, dtype=np.float32)
        for t in np.arange(0.5, 3.5, 0.5):
            synth.place(y, sample, float(t))
        _, _, b = features.spectral_frames(y, synth.SR)
        return b.sum(axis=1)

    kick = bands_of(synth.kick())
    hat = bands_of(synth.hat())
    assert kick[0] > kick[1] and kick[0] > kick[2]
    assert hat[2] > hat[0] and hat[2] > hat[1]


def test_extract_populates_new_fields(tmp_path) -> None:  # type: ignore[no-untyped-def]
    y, _ = synth.drum_pattern(120, 10.0)
    p = tmp_path / "a.wav"
    synth.write_wav(str(p), y)
    f = features.extract(str(p))
    assert f.mfcc.shape == (features.N_MFCC, len(f.onset_env))
    assert f.band_energy.shape == (3, len(f.onset_env))

    s = tmp_path / "s.wav"
    synth.write_wav(str(s), synth.silence(3.0))
    fs = features.extract(str(s))
    assert fs.silent and fs.mfcc.size == 0 and fs.band_energy.size == 0
