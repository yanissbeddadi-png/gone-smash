"""Validation du moteur musical sur des signaux synthétiques de vérité terrain connue.

Tolérances :
- tempo : ±1 % sur signaux métronomiques ; ±3 % sur segments de tempo variable ;
- beats : F-mesure à ±70 ms (tolérance standard MIREX) ≥ 0,95 ; erreur médiane < 25 ms ;
- tonalité : tonique et mode exacts sur des cadences tonales sans ambiguïté.

Ce sont des tests de comportement algorithmique, pas une évaluation sur des enregistrements réels
(voir docs/MUSICAL_ANALYSIS.md › Limites).
"""

from __future__ import annotations

import itertools
import os
from collections.abc import Callable
from pathlib import Path
from typing import Any

import librosa
import numpy as np
import pytest

from app.analysis import engine
from app.analysis import features as feat
from app.analysis import key as key_mod
from tests import synth


@pytest.fixture(scope="module")
def analyze(tmp_path_factory: pytest.TempPathFactory) -> Callable[[str, np.ndarray], dict[str, Any]]:
    d = tmp_path_factory.mktemp("analysis")
    cache: dict[str, dict[str, Any]] = {}

    def run(name: str, y: np.ndarray) -> dict[str, Any]:
        if name not in cache:
            p = str(d / f"{name}.wav")
            synth.write_wav(p, y)
            cache[name] = engine.analyze_file(p)
        return cache[name]

    return run


def beat_scores(detected: list[float], truth: np.ndarray, tol: float = 0.07) -> tuple[float, float]:
    det = np.asarray(detected)
    errors = np.array([np.min(np.abs(det - t)) for t in truth])
    hits = int(np.sum(errors <= tol))
    precision = hits / len(det)
    recall = hits / len(truth)
    f = 2 * precision * recall / (precision + recall) if hits else 0.0
    return f, float(np.median(errors))


# --- Descripteurs -----------------------------------------------------------------------------


def test_chunked_onset_envelope_matches_librosa() -> None:
    rng = np.random.default_rng(0)
    y = (rng.standard_normal(feat.SR * 130) * 0.1).astype(np.float32)  # > 2 blocs de 60 s
    ref = librosa.onset.onset_strength(y=y, sr=feat.SR, hop_length=feat.HOP)
    mine = feat.onset_envelope(y, feat.SR)
    assert mine.shape == ref.shape
    assert np.max(np.abs(mine - ref)) < 1e-4


# --- Tempo et beats ---------------------------------------------------------------------------


@pytest.mark.parametrize("bpm", [60, 90, 120, 140])
def test_click_track_tempo_and_beats(analyze: Callable[..., dict[str, Any]], bpm: int) -> None:
    y, truth = synth.clicks(bpm, 30)
    doc = analyze(f"clicks{bpm}", y)
    tempo, beats = doc["tempo"], doc["beats"]
    assert tempo["status"] == "completed"
    assert abs(tempo["bpm"] - bpm) / bpm < 0.01
    assert tempo["confidence"]["level"] == "high"
    assert tempo["stability"]["class"] == "stable"
    assert beats["status"] == "completed"
    f, median_err = beat_scores(beats["times"], truth)
    assert f >= 0.95, f
    assert median_err < 0.025, median_err
    assert abs(beats["interval"]["median"] - 60 / bpm) < 0.01


@pytest.mark.parametrize("bpm", [90, 120])
def test_drum_pattern_tempo(analyze: Callable[..., dict[str, Any]], bpm: int) -> None:
    y, truth = synth.drum_pattern(bpm, 30)
    doc = analyze(f"drums{bpm}", y)
    assert abs(doc["tempo"]["bpm"] - bpm) / bpm < 0.01
    f, _ = beat_scores(doc["beats"]["times"], truth)
    assert f >= 0.95


def test_half_double_ambiguity_is_reported(analyze: Callable[..., dict[str, Any]]) -> None:
    """Batterie à 70 BPM avec charleston en croches : 70 et 140 sont deux lectures défendables."""
    y, _ = synth.drum_pattern(70, 30)
    tempo = analyze("drums70", y)["tempo"]
    values = [tempo["bpm"], *(a["bpm"] for a in tempo["alternatives"])]
    assert tempo["ambiguous"] is True
    assert any(abs(v - 70) < 1 for v in values) and any(abs(v - 140) < 2 for v in values)
    rel = {a["relation"] for a in tempo["alternatives"]}
    assert rel & {"half", "double"}


def test_tempo_change_is_detected(analyze: Callable[..., dict[str, Any]]) -> None:
    y, truth = synth.tempo_step(100, 130, 60)
    doc = analyze("step", y)
    tempo = doc["tempo"]
    segs = tempo["segments"]
    assert len(segs) == 2
    assert abs(segs[0]["bpm"] - 100) / 100 < 0.03 and abs(segs[1]["bpm"] - 130) / 130 < 0.03
    assert abs(segs[0]["end"] - 30) < 4  # changement à 30 s (fenêtres de 8 s)
    assert tempo["stability"]["class"] == "variable"
    f, _ = beat_scores(doc["beats"]["times"], truth)
    assert f >= 0.9
    assert doc["beats"]["method"]["timeVaryingTempo"] is True


def test_irregular_pulse_is_not_called_stable(analyze: Callable[..., dict[str, Any]]) -> None:
    y, _ = synth.jittered_clicks(110, 40, 0.05)
    tempo = analyze("jitter", y)["tempo"]
    assert tempo["stability"]["class"] == "irregular"
    assert tempo["confidence"]["level"] in ("low", "medium")


@pytest.mark.parametrize(
    ("name", "make", "reason"),
    [
        ("silence", lambda: synth.silence(10), "SILENT"),
        ("noise", lambda: synth.noise(30), "NO_CLEAR_PULSE"),
        ("sine", lambda: synth.sine(440, 30), "NO_ONSETS"),
        # Régression : 220 Hz, 120 s donnait « 112 BPM, confiance élevée » (fluctuations périodiques infimes).
        ("sine220_long", lambda: synth.sine(220, 120, 0.5), "NO_ONSETS"),
        ("sine_quiet", lambda: synth.sine(220, 30, 0.01), "NO_ONSETS"),
    ],
)
def test_no_pulse_gives_no_tempo(
    analyze: Callable[..., dict[str, Any]], name: str, make: Callable[[], np.ndarray], reason: str
) -> None:
    doc = analyze(name, make())
    assert doc["tempo"]["status"] == "unavailable"
    assert doc["tempo"]["reason"] == reason
    assert "bpm" not in doc["tempo"]
    assert doc["beats"]["status"] == "unavailable"


@pytest.mark.parametrize("seconds", [5, 10, 20])
def test_short_noise_has_no_tempo(tmp_path: Path, seconds: int) -> None:
    """Le plancher de bruit de l'autocorrélation monte sur un extrait court : pas de faux tempo."""
    for seed in range(3):
        rng = np.random.default_rng(100 + seed)
        p = str(tmp_path / f"n{seed}.wav")
        synth.write_wav(p, (0.2 * rng.standard_normal(seconds * synth.SR)).astype(np.float32))
        assert engine.analyze_file(p)["tempo"]["status"] == "unavailable"


# --- Tonalité ---------------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("tonic", "mode", "name"),
    [
        (0, "major", "C"),
        (7, "major", "G"),
        (5, "major", "F"),
        (10, "major", "Bb"),
        (6, "major", "F#"),
        (9, "minor", "A"),
        (4, "minor", "E"),
        (2, "minor", "D"),
        (0, "minor", "C"),
    ],
)
def test_key_of_tonal_progressions(analyze: Callable[..., dict[str, Any]], tonic: int, mode: str, name: str) -> None:
    key = analyze(f"prog{tonic}{mode}", synth.chord_progression(tonic, mode, 40))["key"]
    assert key["status"] == "completed"
    assert (key["key"]["tonic"], key["key"]["mode"]) == (tonic, mode)
    assert key["key"]["tonicName"] == name
    assert key["confidence"]["level"] == "high"
    assert key["stability"]["agreement"] == 1.0
    assert len(key["chroma"]) == 12 and abs(sum(key["chroma"]) - 1) < 1e-3
    # Les erreurs typiques (quinte, relative, homonyme) sont nettement moins bien classées.
    second = key["candidates"][1]
    assert key_mod.relation((tonic, mode), (second["tonic"], second["mode"])) in ("fifth", "relative", "parallel")
    assert key["key"]["correlation"] - second["correlation"] > 0.15


def test_key_is_robust_to_detuning(analyze: Callable[..., dict[str, Any]]) -> None:
    key = analyze("detuned", synth.chord_progression(0, "major", 40, cents=35))["key"]
    assert (key["key"]["tonic"], key["key"]["mode"]) == (0, "major")
    assert 25 <= key["method"]["tuningCents"] <= 45


def test_full_song_tempo_and_key(analyze: Callable[..., dict[str, Any]]) -> None:
    y, truth = synth.song(96, 9, "minor", 40)
    doc = analyze("song", y)
    assert doc["status"] == "completed"
    assert abs(doc["tempo"]["bpm"] - 96) < 1
    assert beat_scores(doc["beats"]["times"], truth)[0] >= 0.95
    assert (doc["key"]["key"]["tonic"], doc["key"]["key"]["mode"]) == (9, "minor")


@pytest.mark.parametrize(
    ("name", "make", "reason"),
    [
        ("silence", lambda: synth.silence(10), "SILENT"),
        ("noise", lambda: synth.noise(30), "NO_HARMONIC_CONTENT"),
        ("drums_only", lambda: synth.drum_pattern(120, 30)[0], "NO_HARMONIC_CONTENT"),
        ("sine", lambda: synth.sine(440, 30), "NOT_ENOUGH_NOTES"),
    ],
)
def test_key_undetermined_without_harmony(
    analyze: Callable[..., dict[str, Any]], name: str, make: Callable[[], np.ndarray], reason: str
) -> None:
    key = analyze(name, make())["key"]
    assert key["status"] == "unavailable"
    assert key["reason"] == reason
    assert "key" not in key


def test_modulation_gives_no_single_key_but_local_segments(analyze: Callable[..., dict[str, Any]]) -> None:
    y = np.concatenate([synth.chord_progression(0, "major", 45), synth.chord_progression(9, "major", 45)])
    key = analyze("modulation", y)["key"]
    assert key["status"] == "unavailable" and key["reason"] == "UNSTABLE_KEY"
    found = [(s["tonic"], s["mode"]) for s in key["segments"]]
    assert found[0] == (0, "major") and found[-1] == (9, "major")


# --- Orchestration, statuts, robustesse --------------------------------------------------------


def test_status_partial_when_key_undetermined(analyze: Callable[..., dict[str, Any]]) -> None:
    doc = analyze("drums120", synth.drum_pattern(120, 30)[0])
    assert doc["tempo"]["status"] == "completed" and doc["key"]["status"] == "unavailable"
    assert doc["status"] == "partial"


def test_silence_is_unavailable_not_failed(analyze: Callable[..., dict[str, Any]]) -> None:
    doc = analyze("silence", synth.silence(10))
    assert doc["status"] == "unavailable"
    assert doc["input"]["silent"] is True


def test_key_crash_does_not_cancel_tempo(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    def boom(_: Any) -> dict[str, Any]:
        raise FloatingPointError("instabilité numérique")

    monkeypatch.setattr(engine, "run_key", boom)
    p = str(tmp_path / "s.wav")
    synth.write_wav(p, synth.song(120, 0, "major", 20)[0])
    doc = engine.analyze_file(p)
    assert doc["key"]["status"] == "failed" and doc["key"]["reason"] == "ANALYSIS_ERROR"
    assert doc["tempo"]["status"] == "completed" and abs(doc["tempo"]["bpm"] - 120) < 1.5
    assert doc["status"] == "partial"


def test_unreadable_file_fails_cleanly(tmp_path: Path) -> None:
    p = tmp_path / "bad.wav"
    p.write_bytes(b"RIFF\x00\x00\x00\x00WAVEnope")
    doc = engine.analyze_file(str(p))
    assert doc["status"] == "failed"
    assert doc["tempo"]["reason"] == "ANALYSIS_AUDIO_UNREADABLE"


def test_document_carries_engine_metadata_and_no_invented_fields(analyze: Callable[..., dict[str, Any]]) -> None:
    doc = analyze("clicks120", synth.clicks(120, 30)[0])
    assert doc["engine"]["name"] == "sonar-musical" and doc["schemaVersion"] == 1
    assert doc["engine"]["libraries"]["librosa"] != "unknown"
    assert doc["meter"]["status"] == "unavailable"
    for forbidden in ("genre", "mood", "instruments", "lyrics"):
        assert forbidden not in doc
    assert set(doc["timings"]) >= {"features", "tempo", "beats", "key"}


def test_short_audio_is_handled(tmp_path: Path) -> None:
    p = str(tmp_path / "short.wav")
    synth.write_wav(p, synth.clicks(120, 0.5)[0])
    doc = engine.analyze_file(p)
    assert doc["status"] in ("failed", "unavailable")
    assert os.path.exists(p)


# --- Moteur 1.1 (corrections issues du benchmark réel, docs/MUSICAL_BENCHMARK.md) -----------------------


def test_beats_are_strictly_increasing(analyze: Callable[..., dict[str, Any]]) -> None:
    cases = (("drums_fast", synth.drum_pattern(174, 20)), ("jitter_fast", synth.jittered_clicks(180, 20, 0.03)))
    for name, (y, _) in cases:
        times = analyze(name, y)["beats"]["times"]
        assert len(times) > 8 and all(b > a for a, b in itertools.pairwise(times))


def test_spurious_tempo_segment_is_merged(tmp_path: Path) -> None:
    """Un segment à 4/3 du tempo réel (figure pointée sur 8 s) n'est pas un changement de tempo."""
    from app.analysis import tempo as tempo_mod

    y, _ = synth.drum_pattern(100, 40)
    path = tmp_path / "steady.wav"
    synth.write_wav(str(path), y)
    f = feat.extract(str(path))
    fake = [{"start": 0.0, "end": 20.0, "bpm": 100.0}, {"start": 20.0, "end": 40.0, "bpm": 133.3}]
    out = tempo_mod.validate_segments(f.onset_env, f.frame_rate, 100.0, fake)
    assert out == [{"start": 0.0, "end": 40.0, "bpm": 100.0}]


def test_comb_prefers_true_period_over_dotted_figure() -> None:
    """Double-croches accentuées sur le temps (100 BPM) : la v1.0 répondait 133 BPM (période de 3 double-croches,
    erreur 4/3 la plus fréquente du corpus réel). Le peigne métrique garde la période du temps."""
    from app.analysis import tempo as tempo_mod

    fr = feat.SR / feat.HOP
    env = np.zeros(int(30 * fr), dtype=np.float32)
    beat = 60 / 100
    for k in range(int(30 / beat) * 4):
        env[int(k * beat / 4 * fr)] = 1.0 if k % 4 == 0 else 0.6
    cands, _ = tempo_mod.candidates(env, fr)
    assert abs(cands[0].bpm - 100) / 100 < 0.03
