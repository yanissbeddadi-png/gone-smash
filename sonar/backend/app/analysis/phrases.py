"""Limites de phrases, alignées sur les mesures.

Chaque mesure (entre deux premiers temps estimés par `meter.py`) est décrite par son chroma moyen (harmonie),
ses MFCC moyens (timbre) et le logarithme de ses énergies par bande (instrumentation). On calcule la
matrice d'autosimilarité des mesures puis la nouveauté de Foote (noyau en damier gaussien, demi-largeur
`KERNEL_BARS`) : un pic marque un changement de matière musicale, c'est-à-dire une limite de phrase.

La **grille de phrases** cherche une période régulière (32, 16, 8 ou 4 mesures) sur laquelle tombent la
plupart des limites (`GRID_MIN_SHARE` de leur force). C'est ce qui permet de prévoir une transition « sur
la phrase ». Les forces (`strength`) sont relatives au morceau : ce ne sont pas des probabilités.
"""

from __future__ import annotations

from typing import Any

import numpy as np

from .features import Features

MIN_BARS = 16
KERNEL_BARS = 4
PEAK_RADIUS_BARS = 2
NOVELTY_K = 1.0
GRID_PERIODS = (32, 16, 8, 4)
GRID_MIN_SHARE = 0.7
GRID_MIN_COUNT = 3
GRID_MIN_STRENGTH = 0.5  # seules les limites marquées (≥ 50 % de la plus forte) fixent la grille
EPS = 1e-9


def method_info() -> dict[str, Any]:
    return {
        "name": "bar-ssm-foote-novelty",
        "kernelBars": KERNEL_BARS,
        "noveltyK": NOVELTY_K,
        "gridPeriods": list(GRID_PERIODS),
        "gridMinShare": GRID_MIN_SHARE,
        "gridMinStrength": GRID_MIN_STRENGTH,
        "minBars": MIN_BARS,
    }


def bar_spans(downbeats: list[float], duration: float) -> tuple[np.ndarray, np.ndarray]:
    """Début et fin de chaque mesure ; la dernière dure la médiane des autres (bornée par la fin du fichier)."""
    starts = np.asarray(downbeats, dtype=np.float64)
    bar = float(np.median(np.diff(starts))) if len(starts) > 1 else 2.0
    ends = np.append(starts[1:], min(duration, starts[-1] + bar))
    return starts, ends


def per_bar_mean(values: np.ndarray, rate: float, starts: np.ndarray, ends: np.ndarray) -> np.ndarray:
    """Moyenne de `values` (d, n) sur chaque mesure → (n_bars, d)."""
    n = values.shape[1]
    out = np.zeros((len(starts), values.shape[0]))
    for k, (a, b) in enumerate(zip(starts, ends, strict=True)):
        i = int(np.clip(round(a * rate), 0, max(0, n - 1)))
        j = int(np.clip(round(b * rate), i + 1, n))
        if n:
            out[k] = values[:, i:j].mean(axis=1)
    return out


def bar_matrix(features: Features, starts: np.ndarray, ends: np.ndarray) -> np.ndarray:
    chroma = per_bar_mean(features.chroma, features.chroma_rate, starts, ends)
    chroma /= np.maximum(np.linalg.norm(chroma, axis=1, keepdims=True), EPS)
    mfcc = per_bar_mean(features.mfcc, features.frame_rate, starts, ends)
    bands = np.log(per_bar_mean(features.band_energy, features.frame_rate, starts, ends) + 1e-10)
    x = np.hstack([chroma, mfcc, bands])
    return np.asarray((x - x.mean(axis=0)) / np.maximum(x.std(axis=0), EPS), dtype=np.float64)


def foote_novelty(x: np.ndarray, half: int) -> np.ndarray:
    unit = x / np.maximum(np.linalg.norm(x, axis=1, keepdims=True), EPS)
    ssm = unit @ unit.T
    n = len(ssm)
    g = np.exp(-0.5 * (np.linspace(-1, 1, 2 * half) / 0.5) ** 2)
    sign = np.ones(2 * half)
    sign[:half] = -1
    kernel = np.outer(g, g) * np.outer(sign, sign)
    padded = np.pad(ssm, half)
    nov = np.array([np.sum(kernel * padded[k : k + 2 * half, k : k + 2 * half]) for k in range(n)])
    nov[0] = 0.0  # le début du morceau n'est pas une limite
    return np.asarray(np.maximum(nov, 0.0), dtype=np.float64)


def peaks(nov: np.ndarray) -> list[int]:
    med = np.median(nov)
    mad = 1.4826 * np.median(np.abs(nov - med))
    threshold = med + NOVELTY_K * max(mad, EPS)
    out = []
    for k in range(1, len(nov)):
        lo, hi = max(0, k - PEAK_RADIUS_BARS), min(len(nov), k + PEAK_RADIUS_BARS + 1)
        if nov[k] > threshold and nov[k] == nov[lo:hi].max():
            out.append(k)
    return out


def phrase_grid(bars: list[int], strengths: list[float]) -> dict[str, Any] | None:
    keep = [i for i, w in enumerate(strengths) if w >= GRID_MIN_STRENGTH]
    if len(keep) < GRID_MIN_COUNT:
        return None
    b, w = np.asarray(bars)[keep], np.asarray(strengths)[keep]
    total = float(w.sum()) or 1.0
    for period in GRID_PERIODS:
        best = max(range(period), key=lambda o: float(w[(b - o) % period == 0].sum()))
        on = (b - best) % period == 0
        share = float(w[on].sum()) / total
        if share >= GRID_MIN_SHARE and int(on.sum()) >= GRID_MIN_COUNT:
            return {"periodBars": period, "offsetBars": best, "share": round(share, 3)}
    return None


def estimate(features: Features, meter: dict[str, Any]) -> dict[str, Any]:
    if meter.get("status") != "completed" or not meter.get("downbeats"):
        return {
            "status": "unavailable",
            "reason": "NO_DOWNBEATS",
            "message": "Premiers temps de mesure inconnus : phrases non estimées.",
            "method": method_info(),
        }
    starts, ends = bar_spans(meter["downbeats"], features.duration)
    if len(starts) < MIN_BARS:
        return {
            "status": "unavailable",
            "reason": "NOT_ENOUGH_BARS",
            "message": f"Moins de {MIN_BARS} mesures : phrases non estimées.",
            "method": method_info(),
        }
    nov = foote_novelty(bar_matrix(features, starts, ends), KERNEL_BARS)
    found = peaks(nov)
    top = float(nov[found].max()) if found else 1.0
    boundaries = [
        {"bar": k, "time": round(float(starts[k]), 4), "strength": round(float(nov[k]) / top, 3)} for k in found
    ]
    return {
        "status": "completed",
        "boundaries": boundaries,
        "grid": phrase_grid(found, [b["strength"] for b in boundaries]),
        "barCount": len(starts),
        "method": method_info(),
    }
