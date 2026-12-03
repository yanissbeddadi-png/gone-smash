"""Suivi des beats, grille rythmique et stabilité du tempo.

Méthode :
1. `librosa.beat.beat_track` (programmation dynamique, Ellis 2007, rigidité `TIGHTNESS` = 400) sur
   l'enveloppe d'onsets, initialisé au tempo estimé par `tempo.py`. Si le tempo local varie (segments
   distincts), on lui passe la courbe de tempo local trame par trame (`bpm` variable, librosa ≥ 0.10).
2. Chaque beat est recalé sur le maximum local de l'enveloppe à ±2 trames (±23 ms), avec interpolation
   parabolique : précision infra-trame. Les temps sont conservés à 0,1 ms près et restent strictement
   croissants (deux beats recalés sur le même pic n'en font qu'un).
3. Statistiques sur les intervalles entre beats (IBI) :
   - **gigue** = MAD(IBI)/médiane(IBI), mesurée sur un second suivi souple (rigidité 100), car la grille
     rigide lisse les écarts ; **régularité** = 1 − gigue / 0,12, bornée entre 0 et 1 ;
   - **dérive** = écart relatif P90/P10 de la courbe de tempo local : changements lents ;
   - **BPM affiné** = 60 / pente de la régression des temps de beat sur leur indice, quand le tempo
     est stable (plus précis que le pic d'autocorrélation).
4. **Stabilité** (distincte de la confiance) :
   - `stable` : faible gigue, pas de dérive ;
   - `variable` : faible gigue, tempo qui change dans le temps ;
   - `irregular` : forte gigue (≥ 6 % de l'intervalle médian, testée en premier) ;
   - `undetermined` : trop peu de beats.

La grille est indépendante de toute résolution graphique : temps absolus en secondes, avec la force de
l'onset à chaque beat. Le niveau métrique (mesure, premier temps) n'est pas estimé : `meter = null`.
"""

from __future__ import annotations

from typing import Any

import librosa
import numpy as np

from .features import Features

MIN_BEATS = 8
JITTER_STABLE = 0.04
JITTER_IRREGULAR = 0.06
DRIFT_VARIABLE = 0.06
REFINE_RADIUS = 2
# Rigidité du programme dynamique (Ellis 2007). 100 en v1.0 ; 400 en v1.1, mesuré sur le corpus réel : F-measure
# 0,40 → 0,49 sur le split dev (musique sur grille), au prix de −0,04 à −0,05 sur deux pièces rubato.
TIGHTNESS = 400
STABILITY_TIGHTNESS = 100  # suivi souple servant uniquement à mesurer la gigue


def _refine_frames(env: np.ndarray, frames: np.ndarray) -> np.ndarray:
    out = np.empty(len(frames), dtype=np.float64)
    n = len(env)
    for i, f in enumerate(frames):
        lo, hi = max(0, f - REFINE_RADIUS), min(n, f + REFINE_RADIUS + 1)
        j = lo + int(np.argmax(env[lo:hi]))
        pos = float(j)
        if 0 < j < n - 1:
            a, b, c = float(env[j - 1]), float(env[j]), float(env[j + 1])
            den = a - 2 * b + c
            if den < 0:
                pos = j + 0.5 * (a - c) / den
        out[i] = pos
    return out


def _bpm_curve_for_frames(curve: list[dict[str, float]], n_frames: int, frame_rate: float) -> np.ndarray:
    t = np.arange(n_frames) / frame_rate
    ts = np.array([c["t"] for c in curve])
    bs = np.array([c["bpm"] for c in curve])
    out: np.ndarray = np.interp(t, ts, bs).astype(np.float64)
    return out


def _jitter(features: Features, bpm_arg: float | np.ndarray) -> float:
    """Gigue de la pulsation, MAD(IBI)/médiane(IBI), mesurée sur un suivi souple (rigidité 100, réglage v1.0).

    La grille affichée vient d'un suivi rigide (`TIGHTNESS`), qui lisse volontairement les écarts : la gigue
    y serait sous-estimée et une pulsation irrégulière passerait pour stable. On mesure donc la régularité
    sur un second suivi, qui suit davantage les attaques réelles.
    """
    env = features.onset_env
    _, frames = librosa.beat.beat_track(
        onset_envelope=env, sr=features.sr, hop_length=features.hop, bpm=bpm_arg, tightness=STABILITY_TIGHTNESS,
        trim=True,
    )
    pos = _refine_frames(env, np.asarray(frames, dtype=np.int64))
    ibi = np.diff(pos[np.concatenate(([True], np.diff(pos) > 0.5))]) if len(pos) else np.zeros(0)
    if len(ibi) < MIN_BEATS - 1:
        return 1.0
    med = float(np.median(ibi))
    return float(np.median(np.abs(ibi - med))) / med if med > 0 else 1.0


def track(features: Features, tempo: dict[str, Any]) -> dict[str, Any]:
    """Grille rythmique. Met aussi à jour `tempo` (BPM affiné, stabilité). Statut : completed | unavailable."""
    if tempo.get("status") != "completed":
        return {"status": "unavailable", "reason": "NO_TEMPO", "message": "Pas de tempo estimé : grille impossible."}
    env = features.onset_env
    fr = features.frame_rate
    variable = len(tempo.get("segments") or []) > 1 and len(tempo.get("localTempo") or []) >= 2
    bpm_arg: float | np.ndarray = (
        _bpm_curve_for_frames(tempo["localTempo"], len(env), fr) if variable else float(tempo["bpm"])
    )
    _, frames = librosa.beat.beat_track(
        onset_envelope=env, sr=features.sr, hop_length=features.hop, bpm=bpm_arg, tightness=TIGHTNESS, trim=True
    )
    frames = np.asarray(frames, dtype=np.int64)
    if len(frames) < MIN_BEATS:
        tempo["stability"] = {"class": "undetermined", "reason": "TOO_FEW_BEATS"}
        return {"status": "unavailable", "reason": "TOO_FEW_BEATS", "message": "Trop peu de beats détectés."}
    pos = _refine_frames(env, frames)
    # Deux beats recalés sur le même pic (ou croisés) : on ne garde que des temps strictement croissants.
    keep = np.concatenate(([True], np.diff(pos) > 0.5))
    pos = pos[keep]
    if len(pos) < MIN_BEATS:
        tempo["stability"] = {"class": "undetermined", "reason": "TOO_FEW_BEATS"}
        return {"status": "unavailable", "reason": "TOO_FEW_BEATS", "message": "Trop peu de beats détectés."}
    times = pos / fr
    peak = float(env.max()) or 1.0
    strengths = env[np.clip(np.round(pos).astype(int), 0, len(env) - 1)] / peak

    ibi = np.diff(times)
    med = float(np.median(ibi))
    jitter = _jitter(features, bpm_arg)
    regularity = float(np.clip(1.0 - jitter / (2 * JITTER_IRREGULAR), 0.0, 1.0))
    curve = [c["bpm"] for c in tempo.get("localTempo") or [] if c.get("clarity", 0) >= 0.08]
    drift = float((np.percentile(curve, 90) - np.percentile(curve, 10)) / np.median(curve)) if len(curve) >= 3 else 0.0

    if jitter >= JITTER_IRREGULAR:
        stability = "irregular"
    elif drift >= DRIFT_VARIABLE or variable:
        stability = "variable"
    elif jitter < JITTER_STABLE:
        stability = "stable"
    else:
        stability = "variable"

    if stability == "stable":
        idx = np.arange(len(times))
        slope = float(np.polyfit(idx, times, 1)[0])
        if slope > 0:
            fitted = 60.0 / slope
            # On ne change jamais de niveau métrique ici : l'affinage reste à ±4 % de l'estimation.
            if abs(fitted / tempo["bpm"] - 1) < 0.04:
                tempo["bpmEstimate"] = tempo["bpm"]
                tempo["bpm"] = round(fitted, 2)
                tempo["bpmSource"] = "beat-regression"
                for alt in tempo.get("alternatives") or []:
                    alt["bpm"] = round(fitted * (2 if alt["relation"] == "double" else 0.5), 2)
    tempo["stability"] = {
        "class": stability,
        "jitter": round(jitter, 4),
        "drift": round(drift, 4),
        "regularity": round(regularity, 3),
    }
    return {
        "status": "completed",
        "count": len(times),
        "times": [round(float(t), 4) for t in times],
        "strengths": [round(float(s), 3) for s in strengths],
        "firstBeat": round(float(times[0]), 4),
        "lastBeat": round(float(times[-1]), 4),
        "interval": {
            "mean": round(float(np.mean(ibi)), 4),
            "median": round(med, 4),
            "std": round(float(np.std(ibi)), 4),
            "min": round(float(np.min(ibi)), 4),
            "max": round(float(np.max(ibi)), 4),
        },
        "regularity": round(regularity, 3),
        "meter": None,
        "method": {
            "name": "librosa.beat.beat_track",
            "tightness": TIGHTNESS,
            "timeVaryingTempo": bool(variable),
            "refinement": f"parabolic-peak ±{REFINE_RADIUS} frames",
        },
    }


def onset_density(features: Features) -> dict[str, Any]:
    """Densité rythmique : onsets détectés par seconde, globalement et par fenêtres de 10 s."""
    if features.silent or len(features.onset_env) == 0:
        return {"status": "unavailable", "reason": "SILENT"}
    onsets = librosa.onset.onset_detect(
        onset_envelope=features.onset_env, sr=features.sr, hop_length=features.hop, units="time"
    )
    window = 10.0
    n_win = max(1, int(np.ceil(features.duration / window)))
    counts = np.histogram(onsets, bins=n_win, range=(0, n_win * window))[0]
    per_window = [
        {
            "start": i * window,
            "end": min(features.duration, (i + 1) * window),
            "onsetsPerSecond": round(float(c) / min(window, features.duration - i * window), 2),
        }
        for i, c in enumerate(counts)
        if features.duration - i * window > 0.5
    ]
    return {
        "status": "completed",
        "onsetsPerSecond": round(len(onsets) / features.duration, 2),
        "onsetCount": len(onsets),
        "windows": per_window,
        "method": {"name": "librosa.onset.onset_detect", "windowSeconds": window},
    }
