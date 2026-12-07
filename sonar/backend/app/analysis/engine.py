"""Orchestration du moteur musical SONAR.

Chaque analyse est isolée : une exception dans l'une, par exemple la tonalité, produit
`{"status": "failed"}` pour celle-là sans annuler les autres, comme le tempo déjà calculé.

Statut d'une analyse : `completed` | `partial` | `unavailable` (pas de réponse honnête possible :
silence, pas de pulsation, tonalité indéterminée…) | `failed` (erreur de calcul).

Statut global :
- `completed` : tempo, beats et tonalité terminés ;
- `partial` : au moins une analyse principale terminée ;
- `unavailable` : aucune ne l'est et aucune n'a échoué ;
- `failed` : au moins une a échoué et aucune n'est terminée.

Ajouter un moteur :
1. écrire une fonction `Features → dict` qui renvoie un `status` ;
2. l'enregistrer dans `ANALYSES` ;
3. décrire sa sortie dans `schemas.py` ;
4. ajouter son étape dans `pipeline/steps.py`.
"""

from __future__ import annotations

import logging
import time
from collections.abc import Callable
from importlib.metadata import version as pkg_version
from typing import Any

from . import beats as beats_mod
from . import energy as energy_mod
from . import features as feat
from . import key as key_mod
from . import meter as meter_mod
from . import phrases as phrases_mod
from . import tempo as tempo_mod

log = logging.getLogger("sonar.analysis")

ENGINE_NAME = "sonar-musical"
ENGINE_VERSION = "1.2.0"
SCHEMA_VERSION = 1
PRIMARY = ("tempo", "beats", "key")


def engine_info() -> dict[str, Any]:
    def v(name: str) -> str:
        try:
            return pkg_version(name)
        except Exception:
            return "unknown"

    return {
        "name": ENGINE_NAME,
        "version": ENGINE_VERSION,
        "schemaVersion": SCHEMA_VERSION,
        "libraries": {"librosa": v("librosa"), "numpy": v("numpy"), "scipy": v("scipy")},
        "parameters": {
            "sampleRate": feat.SR,
            "onset": {"nFft": feat.N_FFT, "hop": feat.HOP, "nMels": feat.N_MELS},
            "chroma": {"hop": feat.CHROMA_HOP, "binsPerOctave": feat.CHROMA_BINS_PER_OCTAVE},
            "tempo": {
                "rangeBpm": [tempo_mod.MIN_BPM, tempo_mod.MAX_BPM],
                "priorCenterBpm": tempo_mod.PRIOR_CENTER_BPM,
                "combMultiples": tempo_mod.COMB_MULTIPLES,
                "subdivisionWeight": tempo_mod.SUBDIVISION_WEIGHT,
            },
            "key": {"profiles": key_mod.PROFILE_NAME, "windowSeconds": key_mod.WINDOW_S},
            "meter": meter_mod.method_info(),
            "phrases": phrases_mod.method_info(),
            "energy": energy_mod.method_info(),
        },
    }


def failed(name: str, exc: BaseException) -> dict[str, Any]:
    log.exception("analysis_failed", extra={"analysis": name})
    return {
        "status": "failed",
        "reason": "ANALYSIS_ERROR",
        "message": f"Erreur de calcul ({type(exc).__name__}).",
    }


def guarded(name: str, fn: Callable[[], dict[str, Any]], timings: dict[str, float]) -> dict[str, Any]:
    t0 = time.perf_counter()
    try:
        return fn()
    except Exception as e:  # une analyse ne doit jamais faire tomber les autres
        return failed(name, e)
    finally:
        timings[name] = round(time.perf_counter() - t0, 3)


def run_tempo(features: feat.Features) -> dict[str, Any]:
    return tempo_mod.estimate(features)


def run_beats(features: feat.Features, tempo: dict[str, Any]) -> dict[str, Any]:
    return beats_mod.track(features, tempo)


def run_key(features: feat.Features) -> dict[str, Any]:
    return key_mod.estimate(features)


def run_density(features: feat.Features) -> dict[str, Any]:
    return beats_mod.onset_density(features)


def run_meter(features: feat.Features, beats: dict[str, Any]) -> dict[str, Any]:
    return meter_mod.estimate(features, beats)


def run_structure(features: feat.Features, meter: dict[str, Any]) -> dict[str, Any]:
    """Phrases + énergie. `completed` si les deux le sont, `partial` si seule l'énergie l'est."""
    phrases = phrases_mod.estimate(features, meter)
    energy = energy_mod.estimate(features, meter, phrases)
    out: dict[str, Any] = {"phrases": phrases, "energy": energy}
    if energy["status"] == "completed":
        out["status"] = "completed" if phrases["status"] == "completed" else "partial"
        if out["status"] == "partial":
            out["reason"], out["message"] = phrases.get("reason"), phrases.get("message")
    else:
        out.update(status=energy["status"], reason=energy.get("reason"), message=energy.get("message"))
    return out


METER_UNAVAILABLE = {
    "status": "unavailable",
    "reason": "NOT_IMPLEMENTED",
    "message": (
        "Signature rythmique non estimée : la détection des temps forts n'est pas assez fiable dans cette version."
    ),
}


def overall_status(analyses: dict[str, dict[str, Any]]) -> str:
    statuses = [analyses.get(k, {}).get("status") for k in PRIMARY]
    if all(s == "completed" for s in statuses):
        return "completed"
    if any(s in ("completed", "partial") for s in statuses):
        return "partial"
    if any(s == "failed" for s in statuses):
        return "failed"
    return "unavailable"


def build_document(
    analyses: dict[str, dict[str, Any]],
    timings: dict[str, float],
    features: feat.Features | None,
    source: dict[str, Any],
) -> dict[str, Any]:
    return {
        "schemaVersion": SCHEMA_VERSION,
        "engine": engine_info(),
        "status": overall_status(analyses),
        "input": {
            **source,
            "sampleRate": features.sr if features else None,
            "duration": round(features.duration, 3) if features else None,
            "silent": features.silent if features else None,
        },
        "tempo": analyses.get("tempo"),
        "beats": analyses.get("beats"),
        "key": analyses.get("key"),
        "rhythmDensity": analyses.get("rhythmDensity"),
        "meter": analyses.get("meter", METER_UNAVAILABLE),
        "structure": analyses.get("structure"),
        "timings": timings,
    }


def analyze_file(path: str, source: dict[str, Any] | None = None) -> dict[str, Any]:
    """Analyse complète hors pipeline (tests, mesures de performance)."""
    timings: dict[str, float] = {}
    t0 = time.perf_counter()
    try:
        features = feat.extract(path)
    except feat.FeatureError as e:
        err = {"status": "failed", "reason": e.code, "message": e.message}
        return build_document(
            {k: dict(err) for k in PRIMARY}, {"features": round(time.perf_counter() - t0, 3)}, None, source or {}
        )
    timings["features"] = round(time.perf_counter() - t0, 3)
    analyses: dict[str, dict[str, Any]] = {}
    analyses["tempo"] = guarded("tempo", lambda: run_tempo(features), timings)
    analyses["beats"] = guarded("beats", lambda: run_beats(features, analyses["tempo"]), timings)
    analyses["meter"] = guarded("meter", lambda: run_meter(features, analyses["beats"]), timings)
    analyses["structure"] = guarded("structure", lambda: run_structure(features, analyses["meter"]), timings)
    analyses["key"] = guarded("key", lambda: run_key(features), timings)
    analyses["rhythmDensity"] = guarded("rhythmDensity", lambda: run_density(features), timings)
    return build_document(analyses, timings, features, source or {})


def warmup() -> float:
    """Compile les fonctions numba de librosa (≈ 3 s au premier appel) sur un signal de 4 s.

    Appelé au build de l'image (cache numba persistant) : le premier job n'en paie plus le coût.
    """
    import os
    import tempfile

    import numpy as np
    import soundfile as sf

    t0 = time.perf_counter()
    y = np.zeros(feat.SR * 4, dtype=np.float32)
    y[:: feat.SR // 2] = 1.0  # impulsions à 120 BPM
    t = np.arange(len(y)) / feat.SR
    y += 0.1 * np.sin(2 * np.pi * 440 * t).astype(np.float32)
    with tempfile.TemporaryDirectory() as d:
        path = os.path.join(d, "warmup.wav")
        sf.write(path, y, feat.SR)
        analyze_file(path)
    return round(time.perf_counter() - t0, 2)
