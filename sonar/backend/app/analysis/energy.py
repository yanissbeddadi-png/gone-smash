"""Courbe d'énergie par mesure et rôles des sections (intro, build, main, break, outro).

Énergie d'une mesure : moyenne de trois indices normalisés entre les percentiles 5 et 95 du morceau
(niveau en dB, part de basses < 150 Hz, densité d'attaques). Elle est donc **relative au morceau** (0 = la
partie la plus calme, 1 = la plus chargée) : elle ne compare pas deux morceaux entre eux.

Sections : segments entre limites de phrases (`phrases.py`). Ce sont des **rôles énergétiques**, pas
des étiquettes de genre :
- `build` : énergie qui monte nettement le long du segment (pente > `SLOPE_MIN`) ;
- `main` : segment chargé (≥ `HIGH`) et stable ;
- `intro` / `outro` : ce qui précède le premier / suit le dernier `main` ;
- `break` : segment calme (< `LOW`) ou privé de basses, entre deux parties pleines.
Les segments voisins de même rôle sont fusionnés. Ces règles sont des heuristiques réglées sur signaux
synthétiques ; elles ne sont pas évaluées sur des morceaux réels annotés (aucune référence ouverte).
"""

from __future__ import annotations

import itertools
from typing import Any

import numpy as np

from .features import Features
from .phrases import bar_spans, per_bar_mean

HIGH = 0.6
LOW = 0.4
MID = 0.5
SLOPE_MIN = 0.15
LOW_SHARE_DROP = 0.5
# Contraste minimal (écart percentile 95 − 5 entre mesures) pour oser des rôles : sans cela, la normalisation
# relative étirerait une boucle uniforme jusqu'à y « voir » intro, break et outro.
MIN_SPREAD_DB = 3.0
MIN_SPREAD_LOW = 0.2
MIN_SPREAD_ONSET_REL = 0.4
EPS = 1e-10


def method_info() -> dict[str, Any]:
    return {
        "name": "bar-energy-relative",
        "indices": ["levelDb", "lowShare", "onsetDensity"],
        "normalization": "percentiles 5–95 du morceau",
        "high": HIGH,
        "low": LOW,
        "slopeMin": SLOPE_MIN,
        "minContrast": {"levelDb": MIN_SPREAD_DB, "lowShare": MIN_SPREAD_LOW, "onsetRelative": MIN_SPREAD_ONSET_REL},
    }


def _spread(x: np.ndarray) -> float:
    return float(np.percentile(x, 95) - np.percentile(x, 5))


def has_contrast(idx: dict[str, np.ndarray]) -> bool:
    onset_rel = _spread(idx["onset"]) / max(float(np.median(idx["onset"])), EPS)
    return (
        _spread(idx["levelDb"]) >= MIN_SPREAD_DB
        or _spread(idx["lowShare"]) >= MIN_SPREAD_LOW
        or onset_rel >= MIN_SPREAD_ONSET_REL
    )


def _norm(x: np.ndarray) -> np.ndarray:
    lo, hi = np.percentile(x, 5), np.percentile(x, 95)
    if hi - lo < EPS:
        return np.full_like(x, 0.5)
    return np.asarray(np.clip((x - lo) / (hi - lo), 0.0, 1.0), dtype=np.float64)


def bar_indices(features: Features, starts: np.ndarray, ends: np.ndarray) -> dict[str, np.ndarray]:
    bands = per_bar_mean(features.band_energy, features.frame_rate, starts, ends)  # (bars, 3)
    total = bands.sum(axis=1) + EPS
    onset = per_bar_mean(features.onset_env[None, :], features.frame_rate, starts, ends)[:, 0]
    return {"levelDb": 10 * np.log10(total), "lowShare": bands[:, 0] / total, "onset": onset}


def _slope(e: np.ndarray) -> float:
    if len(e) < 3:
        return 0.0
    return float(np.polyfit(np.linspace(0.0, 1.0, len(e)), e, 1)[0])


def label_sections(energy: np.ndarray, low_share: np.ndarray, cuts: list[int]) -> list[dict[str, Any]]:
    """Rôle de chaque segment [cuts[i], cuts[i+1]) ; `cuts` commence à 0 et finit au nombre de mesures."""
    segs: list[dict[str, Any]] = []
    median_low = float(np.median(low_share))
    for a, b in itertools.pairwise(cuts):
        e = energy[a:b]
        segs.append(
            {
                "a": a,
                "b": b,
                "e": float(e.mean()),
                "slope": _slope(e),
                "low": float(low_share[a:b].mean()),
            }
        )
    rising = [s["slope"] > SLOPE_MIN for s in segs]
    anchors = [i for i, s in enumerate(segs) if s["e"] >= HIGH and not rising[i]]
    for i, s in enumerate(segs):
        if rising[i]:
            role = "build"
        elif not anchors:
            role = "main" if s["e"] >= MID else "break"
        elif i < anchors[0]:
            role = "intro"
        elif i > anchors[-1]:
            role = "outro"
        elif s["e"] >= HIGH:
            role = "main"
        elif s["e"] < LOW or s["low"] < LOW_SHARE_DROP * median_low:
            role = "break"
        else:
            role = "main" if s["e"] >= MID else "break"
        s["role"] = role
    merged: list[dict[str, Any]] = []
    for s in segs:
        if merged and merged[-1]["role"] == s["role"]:
            merged[-1]["b"] = s["b"]
        else:
            merged.append(dict(s))
    for s in merged:
        s["e"] = float(energy[s["a"] : s["b"]].mean())
    return merged


def estimate(features: Features, meter: dict[str, Any], phrases: dict[str, Any]) -> dict[str, Any]:
    if meter.get("status") != "completed" or not meter.get("downbeats"):
        return {
            "status": "unavailable",
            "reason": "NO_DOWNBEATS",
            "message": "Premiers temps de mesure inconnus : énergie par mesure non calculée.",
            "method": method_info(),
        }
    starts, ends = bar_spans(meter["downbeats"], features.duration)
    idx = bar_indices(features, starts, ends)
    energy = (_norm(idx["levelDb"]) + _norm(idx["lowShare"]) + _norm(idx["onset"])) / 3.0
    curve = [
        {"bar": k, "start": round(float(t), 4), "energy": round(float(v), 3)}
        for k, (t, v) in enumerate(zip(starts, energy, strict=True))
    ]
    sections: list[dict[str, Any]] = []
    if not has_contrast(idx):
        return {
            "status": "completed",
            "curve": curve,
            "sections": [],
            "reason": "LOW_CONTRAST",
            "message": "Énergie quasi constante : aucune section distinguée.",
            "method": method_info(),
        }
    if phrases.get("status") == "completed":
        cuts = [0] + [b["bar"] for b in phrases.get("boundaries", [])] + [len(starts)]
        for s in label_sections(energy, idx["lowShare"], cuts):
            sections.append(
                {
                    "start": round(float(starts[s["a"]]), 4),
                    "end": round(float(ends[s["b"] - 1]), 4),
                    "startBar": s["a"],
                    "endBar": s["b"],
                    "role": s["role"],
                    "energy": round(s["e"], 3),
                }
            )
    return {"status": "completed", "curve": curve, "sections": sections, "method": method_info()}
