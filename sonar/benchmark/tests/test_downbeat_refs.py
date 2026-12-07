"""Références de premiers temps : tirées des seules annotations des datasets ; manifeste intouché."""

from __future__ import annotations

import hashlib
from pathlib import Path

from sonar_bench import corpus

# Empreinte de benchmark/manifest.json au début de la mission DJ (références 1.0/1.1) : ne doit jamais changer.
MANIFEST_SHA256 = "c4a0778effebf5cb4bc53396b1309e272a5599b9a62ea1219b0e5b13d4e3fbc6"


def test_manifest_untouched() -> None:
    data = (Path(__file__).resolve().parents[1] / "manifest.json").read_bytes()
    assert hashlib.sha256(data).hexdigest() == MANIFEST_SHA256


def test_refs_from_annotations_only_guitarset() -> None:
    def pos(t: float, p: int) -> dict:  # type: ignore[type-arg]
        return {"time": t, "value": {"position": p, "beat_units": 4, "measure": 1, "num_beats": 4}}

    jams = {"annotations": [{"namespace": "beat_position", "data": [pos(0.6 * i, i % 4 + 1) for i in range(10)]}]}
    downbeats, bpb = corpus.gs_downbeats(jams)
    assert downbeats == [0.0, 2.4, 4.8]
    assert bpb == 4


def test_refs_from_annotations_only_asap() -> None:
    ann = {
        "performance_beats_type": {"1.0": "b", "2.0": "db", "3.0": "b", "4.0": "b", "5.0": "db", "6.0": "b",
                                   "7.0": "b", "8.0": "db", "9.0": "b", "60.0": "db"},
        "perf_time_signatures": {"2.0": ["3/4", 3], "50.0": ["4/4", 4]},
    }
    downbeats, bpb, changes = corpus.asap_downbeats(ann, 45.0)
    assert downbeats == [2.0, 5.0, 8.0]
    assert bpb == 3
    assert changes == 0  # le changement à 50 s est hors de l'extrait
