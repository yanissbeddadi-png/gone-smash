"""Moteur 1.2.0 : notation Camelot, document complet (mesure + structure), non-régression tempo/beats/tonalité."""

from __future__ import annotations

from pathlib import Path
from typing import Any

import pytest

from app.analysis import engine
from app.analysis import key as key_mod
from app.analysis.schemas import MusicalDocument
from tests import synth


def test_camelot_table() -> None:
    assert key_mod.camelot(0, "major") == "8B"
    assert key_mod.camelot(9, "minor") == "8A"
    assert key_mod.camelot(7, "major") == "9B"
    assert key_mod.camelot(11, "major") == "1B"
    assert key_mod.camelot(4, "minor") == "9A"
    assert key_mod.camelot(5, "major") == "7B"
    codes = {key_mod.camelot(t, m) for t in range(12) for m in ("major", "minor")}
    assert codes == {f"{n}{letter}" for n in range(1, 13) for letter in "AB"}
    # Relatives : même numéro.
    for t in range(12):
        assert key_mod.camelot(t, "major")[:-1] == key_mod.camelot((t + 9) % 12, "minor")[:-1]


def test_document_v12(tmp_path: Path) -> None:
    layout = [("intro", 8), ("main", 16), ("break", 8), ("main", 16), ("outro", 8)]
    y, _, _ = synth.sectioned_track(124, layout)
    p = tmp_path / "v12.wav"
    synth.write_wav(str(p), y)
    doc = engine.analyze_file(str(p))
    assert doc["engine"]["version"] == "1.2.1"
    assert doc["meter"]["status"] == "completed", doc["meter"]
    assert doc["meter"]["signature"] == "4/4"
    assert doc["structure"]["status"] == "completed", doc["structure"]
    assert doc["structure"]["energy"]["sections"]
    assert set(doc["timings"]) >= {"meter", "structure"}
    assert {"meter", "phrases", "energy"} <= set(doc["engine"]["parameters"])
    model = MusicalDocument.model_validate(doc)
    assert model.meter.signature == "4/4" and model.meter.downbeats
    assert model.structure is not None and model.structure.energy is not None
    assert model.structure.energy.sections[0].role in {"intro", "build", "main", "break", "outro"}
    dumped = model.model_dump(by_alias=True, exclude_none=True)
    assert dumped["meter"]["beatsPerBar"] == 4 and "uncertainZones" in dumped["meter"]
    if doc["key"]["status"] == "completed":
        assert model.key.key is not None and model.key.key.camelot
    if doc["key"]["status"] == "completed":
        assert doc["key"]["key"]["camelot"] == key_mod.camelot(doc["key"]["key"]["tonic"], doc["key"]["key"]["mode"])


def _strip_camelot(o: Any) -> Any:
    if isinstance(o, dict):
        return {k: _strip_camelot(v) for k, v in o.items() if k != "camelot"}
    if isinstance(o, list):
        return [_strip_camelot(v) for v in o]
    return o


def test_v11_fields_identical(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    y, _ = synth.song(120, 9, "minor", 30.0)
    p = tmp_path / "song.wav"
    synth.write_wav(str(p), y)
    full = engine.analyze_file(str(p))
    off = {"status": "unavailable", "reason": "DISABLED"}
    monkeypatch.setattr(engine, "run_meter", lambda *_a: dict(off))
    monkeypatch.setattr(engine, "run_structure", lambda *_a: dict(off))
    bare = engine.analyze_file(str(p))
    for k in ("tempo", "beats", "key", "rhythmDensity"):
        assert _strip_camelot(full[k]) == _strip_camelot(bare[k]), k
    assert full["status"] == bare["status"]


def test_long_track_budget(tmp_path: Path) -> None:
    """10 min stéréo 44,1 kHz : mesure et structure coûtent chacune < 10 % des descripteurs ; mémoire bornée."""
    import resource

    import librosa
    import numpy as np
    import soundfile as sf

    bars = 310  # ≈ 10 min à 124 BPM
    layout = [("intro", 16), ("build", 8)] + [("main", 32), ("break", 16)] * 5 + [("main", 30), ("outro", 16)]
    assert sum(b for _, b in layout) == bars
    y, _, _ = synth.sectioned_track(124, layout)
    y44 = librosa.resample(y, orig_sr=synth.SR, target_sr=44100)
    p = tmp_path / "long.wav"
    sf.write(str(p), np.stack([y44, 0.9 * y44], axis=1), 44100, subtype="PCM_16")
    doc = engine.analyze_file(str(p))
    t = doc["timings"]
    assert doc["meter"]["status"] == "completed" and doc["structure"]["status"] == "completed"
    assert t["meter"] < 0.1 * t["features"], t
    assert t["structure"] < 0.1 * t["features"], t
    peak_mb = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss / 1024
    assert peak_mb < 1536, peak_mb
    print(f"\nlong-track timings {t} peak RSS {peak_mb:.0f} MB")
