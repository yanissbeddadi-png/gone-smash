"""Estimation du tempo à partir de l'enveloppe d'onsets.

Méthode :
1. L'enveloppe est débarrassée de sa tendance lente (moyenne glissante sur 1 s) puis
   autocorrélée sur tout le morceau, en normalisant par la valeur au décalage 0. Le décalage L
   correspond à 60 · sr / (hop · L) BPM.
2. Les pics de l'autocorrélation entre 30 et 300 BPM sont des candidats. La position de chaque pic
   est affinée par interpolation parabolique.
3. Le candidat retenu maximise `peigne métrique × a priori perceptif` (moteur 1.1) :
   - peigne = moyenne de l'autocorrélation aux multiples 1 à `COMB_MULTIPLES` (4) de la période,
     + `SUBDIVISION_WEIGHT` (0,25) × autocorrélation à la demi-période. Une vraie pulsation se répète
     à la mesure (2, 3, 4 temps) et se subdivise ; une période parasite (figure pointée : ¾ ou 3/2 du
     temps) ne revient pas aux mêmes multiples. Mesuré sur le corpus réel (docs/MUSICAL_BENCHMARK.md) :
     la v1.0 (pic seul) se trompait surtout d'un facteur 4/3 ou 2/3 ;
   - a priori : log-normale centrée sur 120 BPM, écart type d'une octave, comme
     `librosa.feature.tempo`. Sans a priori, un train d'impulsions à 120 BPM est aussi bien expliqué
     par 60 ou 40 BPM : le choix du niveau métrique est une convention.
4. L'ambiguïté demi-tempo / double-tempo est signalée quand le niveau ×2 ou ×½ obtient un score
   (peigne × a priori) d'au moins `AMBIGUITY_RATIO` (70 %) de celui du tempo retenu. Exemple : un rythme
   lent avec charleston en croches, typiquement 70/140 BPM.
5. Tempo local : la même méthode est appliquée sur des fenêtres de 8 s (pas de 2 s). Chaque valeur est
   ramenée à l'octave la plus proche du tempo global, pour garder un niveau métrique constant. Une
   médiane glissante puis un seuil de 5 % soutenu sur 3 points délimitent des segments de tempo.
   Un segment n'est gardé que si son propre tempo explique sa section nettement mieux que le tempo global
   (`validate_segments`, moteur 1.1) : sinon une fenêtre basculée sur une figure pointée (rapport 4/3)
   créait un faux changement de tempo, mesuré sur 7 des 48 extraits réels à tempo constant.
   Si plusieurs segments existent (tempo qui change), l'octave de toute la courbe est choisie par l'a
   priori, et le tempo principal devient celui du segment le plus long : l'autocorrélation globale
   mélange alors plusieurs tempos et n'est pas fiable.

Confiance (« clarté de la pulsation ») : la valeur de l'autocorrélation normalisée au tempo retenu,
entre 0 et 1. C'est un indice **heuristique et non calibré**, pas une probabilité. Il vaut environ 1
pour un métronome, environ 0 pour du bruit ou du silence. Les seuils de niveau sont dans `CONFIDENCE_LEVELS`.
Le tempo est déclaré indisponible (`NO_CLEAR_PULSE`) sous `max(0,08 ; 3/√N)`, N étant le nombre de
trames : au-dessus du plancher de bruit de l'autocorrélation, même sur un extrait court.

Garde-fou d'amplitude : l'autocorrélation est normalisée, elle trouverait une « pulsation parfaite »
dans les infimes fluctuations périodiques d'un son tenu (battement entre la période d'une sinusoïde et
le pas d'analyse). Si le 99ᵉ centile de l'enveloppe d'onsets (flux spectral en dB, indépendant du niveau
global) est < `MIN_ONSET_DB` = 0,5 dB, aucun tempo n'est estimé (`NO_ONSETS`). Mesuré : sinusoïdes
< 0,12 dB ; cadences d'accords ≈ 2 dB ; batterie > 10 dB.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any

import numpy as np
from scipy.ndimage import uniform_filter1d
from scipy.signal import find_peaks

from .features import Features

MIN_BPM = 30.0
MAX_BPM = 300.0
PRIOR_CENTER_BPM = 120.0
PRIOR_STD_OCTAVES = 1.0
MIN_PULSE_CLARITY = 0.08  # en dessous : pas de pulsation exploitable → tempo indisponible
AMBIGUITY_RATIO = 0.7
COMB_MULTIPLES = 4
SUBDIVISION_WEIGHT = 0.25
NOISE_SIGMAS = 3.0
# Flux spectral (dB) : en dessous, aucune attaque réelle (son tenu, sinusoïde) → pas de tempo.
MIN_ONSET_DB = 0.5
LOCAL_WINDOW_S = 8.0
LOCAL_HOP_S = 2.0
CHANGE_EVIDENCE = 1.5  # un nouveau tempo doit expliquer sa section 1,5 fois mieux que le tempo global
CHANGE_THRESHOLD = 0.05  # écart relatif soutenu entre deux segments pour parler de changement de tempo
CONFIDENCE_LEVELS = ((0.5, "high"), (0.25, "medium"), (MIN_PULSE_CLARITY, "low"))


def confidence_level(score: float) -> str:
    for threshold, level in CONFIDENCE_LEVELS:
        if score >= threshold:
            return level
    return "insufficient"


@dataclass
class Candidate:
    bpm: float
    strength: float  # autocorrélation normalisée au pic
    score: float  # peigne métrique × a priori


def _detrend(env: np.ndarray, frame_rate: float) -> np.ndarray:
    x = env.astype(np.float64)
    width = max(3, round(frame_rate))
    out: np.ndarray = x - uniform_filter1d(x, size=width, mode="nearest")
    return out


def _autocorr(x: np.ndarray, max_lag: int) -> np.ndarray:
    n = len(x)
    if n < 2:
        return np.zeros(max_lag + 1)
    size = 1 << int(np.ceil(np.log2(2 * n - 1)))
    f = np.fft.rfft(x, size)
    ac = np.fft.irfft(f * np.conj(f), size)[: max_lag + 1]
    # Correction du biais (moins de recouvrement aux grands décalages).
    ac = ac / np.arange(n, n - len(ac), -1)
    return ac / ac[0] if ac[0] > 0 else np.zeros_like(ac)


def _refine(ac: np.ndarray, i: int) -> tuple[float, float]:
    if 0 < i < len(ac) - 1:
        a, b, c = ac[i - 1], ac[i], ac[i + 1]
        den = a - 2 * b + c
        if den < 0:
            d = 0.5 * (a - c) / den
            return i + d, b - 0.25 * (a - c) * d
    return float(i), float(ac[i])


def _prior(bpm: float) -> float:
    return float(np.exp(-0.5 * (np.log2(bpm / PRIOR_CENTER_BPM) / PRIOR_STD_OCTAVES) ** 2))


def _strength_at(ac: np.ndarray, lag: float) -> float:
    """Valeur maximale de l'autocorrélation autour d'un décalage (±3 %)."""
    lo = max(1, int(np.floor(lag * 0.97)))
    hi = min(len(ac) - 1, int(np.ceil(lag * 1.03)))
    return float(ac[lo : hi + 1].max()) if hi >= lo else 0.0


def pulse_threshold(n_frames: int) -> float:
    """Clarté minimale : max(MIN_PULSE_CLARITY, 3/√N).

    L'autocorrélation normalisée d'un bruit blanc a un écart-type ≈ 1/√N (N trames). Sur un extrait
    court, un pic de bruit peut donc dépasser un seuil fixe ; 3/√N le garde au-dessus du bruit.
    """
    return max(MIN_PULSE_CLARITY, NOISE_SIGMAS / float(np.sqrt(max(n_frames, 1))))


def comb(ac: np.ndarray, lag: float) -> float:
    """Peigne métrique : autocorrélation moyenne aux multiples 1…`COMB_MULTIPLES` de la période (ceux qui tiennent
    dans l'extrait), plus la subdivision (demi-période) pondérée par `SUBDIVISION_WEIGHT`."""
    fits = [k for k in range(1, COMB_MULTIPLES + 1) if k == 1 or k * lag * 1.03 < len(ac) - 1]
    multiples = [_strength_at(ac, k * lag) for k in fits]
    return float(np.mean(multiples)) + SUBDIVISION_WEIGHT * max(0.0, _strength_at(ac, lag / 2))


def candidates(env: np.ndarray, frame_rate: float) -> tuple[list[Candidate], np.ndarray]:
    x = _detrend(env, frame_rate)
    max_lag = int(np.ceil(60.0 * frame_rate / MIN_BPM)) + 2
    min_lag = int(np.floor(60.0 * frame_rate / MAX_BPM))
    # Autocorrélation calculée jusqu'à COMB_MULTIPLES périodes (au plus la moitié de l'extrait).
    ac = _autocorr(x, max(max_lag, min(len(x) // 2, COMB_MULTIPLES * max_lag + 4)))
    peaks, _ = find_peaks(ac[: max_lag + 1], height=0.0)
    out: list[Candidate] = []
    for p in peaks:
        if p < max(min_lag, 1):
            continue
        lag, strength = _refine(ac, int(p))
        bpm = 60.0 * frame_rate / lag
        if MIN_BPM <= bpm <= MAX_BPM and strength > 0:
            out.append(Candidate(bpm, float(min(1.0, strength)), comb(ac, lag) * _prior(bpm)))
    out.sort(key=lambda c: c.score, reverse=True)
    return out, ac


def local_tempo_curve(env: np.ndarray, frame_rate: float, bpm: float) -> list[dict[str, float]]:
    """Tempo local ramené au niveau métrique de `bpm` : [{t, bpm, clarity}] (t = centre de fenêtre)."""
    win = int(LOCAL_WINDOW_S * frame_rate)
    hop = int(LOCAL_HOP_S * frame_rate)
    if len(env) < win or win < 8:
        return []
    curve = []
    for start in range(0, len(env) - win + 1, hop):
        cands, _ = candidates(env[start : start + win], frame_rate)
        if not cands:
            continue

        local = cands[0]
        folded = local.bpm * 2.0 ** round(np.log2(bpm / local.bpm))
        curve.append(
            {
                "t": round((start + win / 2) / frame_rate, 3),
                "bpm": round(folded, 2),
                "clarity": round(local.strength, 3),
            }
        )
    return curve


def validate_segments(
    env: np.ndarray, frame_rate: float, bpm: float, segments: list[dict[str, float]]
) -> list[dict[str, float]]:
    """Ne garde un changement de tempo que si le tempo global n'explique plus la section (moteur 1.1).

    Sur 8 s, une figure pointée (rapport 4/3 ou 3/2) peut l'emporter localement et simuler un changement. Pour
    chaque segment dont le tempo s'écarte du tempo global, on compare sur cette section le peigne métrique du
    tempo du segment et celui du tempo global : si le nouveau tempo ne l'explique pas nettement mieux
    (`CHANGE_EVIDENCE` = ×1,5), le segment reprend le tempo global, puis les segments voisins identiques sont
    fusionnés. Repères mesurés : changement réel 100 → 130 BPM ×2,4 ; faux changements du corpus ≈ ×1,1.
    """
    if len(segments) < 2:
        return segments
    out: list[dict[str, float]] = []
    for g in segments:
        g = dict(g)
        if abs(g["bpm"] / bpm - 1) > CHANGE_THRESHOLD:
            a, b = int(g["start"] * frame_rate), int(g["end"] * frame_rate)
            x = _detrend(env[a:b], frame_rate)
            if len(x) >= 16:
                lag_new, lag_old = 60.0 * frame_rate / g["bpm"], 60.0 * frame_rate / bpm
                ac = _autocorr(x, min(len(x) // 2, int(COMB_MULTIPLES * max(lag_new, lag_old)) + 4))
                if comb(ac, lag_new) < CHANGE_EVIDENCE * comb(ac, lag_old):
                    g["bpm"] = round(bpm, 1)
        if out and abs(out[-1]["bpm"] / g["bpm"] - 1) <= CHANGE_THRESHOLD:
            out[-1]["end"] = g["end"]
        else:
            out.append(g)
    return out


def _best_octave(curve: list[dict[str, float]]) -> float:
    """Facteur 2^k (k ∈ {−1, 0, 1}) qui maximise Σ clarté × a priori sur la courbe."""
    scores = {
        f: sum(c["clarity"] * _prior(c["bpm"] * f) for c in curve if MIN_BPM <= c["bpm"] * f <= MAX_BPM)
        for f in (0.5, 1.0, 2.0)
    }
    return max(scores, key=lambda f: scores[f])


def tempo_segments(
    curve: list[dict[str, float]], duration: float, min_clarity: float = MIN_PULSE_CLARITY
) -> list[dict[str, float]]:
    """Segmente la courbe de tempo local en plages de tempo stable (médiane glissante, seuil relatif)."""
    pts = [c for c in curve if c["clarity"] >= min_clarity]
    if len(pts) < 3:
        return []
    bpms = np.array([c["bpm"] for c in pts])
    k = min(5, len(bpms) | 1)
    smooth = np.array([np.median(bpms[max(0, i - k // 2) : i + k // 2 + 1]) for i in range(len(bpms))])
    bounds: list[tuple[int, int]] = []
    start_i = 0
    for i in range(1, len(smooth)):
        ref = float(np.median(smooth[start_i:i]))
        # Changement retenu seulement s'il est soutenu sur les 3 points suivants.
        ahead = smooth[i : i + 3]
        if len(ahead) == 3 and np.all(np.abs(ahead - ref) / ref > CHANGE_THRESHOLD):
            bounds.append((start_i, i))
            start_i = i
    bounds.append((start_i, len(smooth)))
    out = []
    for a, b in bounds:
        t0 = 0.0 if a == 0 else (pts[a - 1]["t"] + pts[a]["t"]) / 2
        t1 = duration if b == len(pts) else (pts[b - 1]["t"] + pts[b]["t"]) / 2
        out.append({"start": round(t0, 2), "end": round(t1, 2), "bpm": round(float(np.median(bpms[a:b])), 1)})
    return out


def estimate(features: Features) -> dict[str, Any]:
    """Résultat du tempo (sans les beats, ajoutés par `beats.py`). Statut : completed | unavailable."""
    method = {
        "name": "autocorrelation-onset-envelope",
        "prior": {"centerBpm": PRIOR_CENTER_BPM, "stdOctaves": PRIOR_STD_OCTAVES},
        "rangeBpm": [MIN_BPM, MAX_BPM],
        "frameRate": round(features.frame_rate, 3),
    }
    if features.silent or len(features.onset_env) == 0 or float(np.max(features.onset_env)) <= 1e-6:
        return {
            "status": "unavailable",
            "reason": "SILENT",
            "message": "Aucun signal exploitable (silence).",
            "method": method,
        }
    onset_p99 = float(np.percentile(features.onset_env, 99))
    method["onsetP99Db"] = round(onset_p99, 3)
    if onset_p99 < MIN_ONSET_DB:
        return {
            "status": "unavailable",
            "reason": "NO_ONSETS",
            "message": "Aucune attaque détectable (son tenu ou trop stable) : pas de pulsation.",
            "method": method,
        }
    cands, ac = candidates(features.onset_env, features.frame_rate)
    if not cands:
        return {
            "status": "unavailable",
            "reason": "NO_PULSE",
            "message": "Aucune périodicité détectée.",
            "method": method,
        }
    best = cands[0]
    clarity = best.strength
    top = [{"bpm": round(c.bpm, 2), "strength": round(c.strength, 3), "score": round(c.score, 3)} for c in cands[:6]]
    threshold = pulse_threshold(len(features.onset_env))
    method["minClarity"] = round(threshold, 3)
    if clarity < threshold:
        return {
            "status": "unavailable",
            "reason": "NO_CLEAR_PULSE",
            "message": "Pulsation trop faible pour estimer un tempo.",
            "confidence": {"score": round(clarity, 3), "level": "insufficient"},
            "candidates": top,
            "method": method,
        }
    bpm, source = best.bpm, "autocorrelation"
    curve = local_tempo_curve(features.onset_env, features.frame_rate, bpm)
    segments = tempo_segments(curve, features.duration, pulse_threshold(int(LOCAL_WINDOW_S * features.frame_rate)))
    segments = validate_segments(features.onset_env, features.frame_rate, bpm, segments)
    if len(segments) > 1:
        factor = _best_octave(curve)
        if factor != 1.0:
            curve = [{**c, "bpm": round(c["bpm"] * factor, 2)} for c in curve]
            segments = [{**g, "bpm": round(g["bpm"] * factor, 1)} for g in segments]
        longest = max(segments, key=lambda g: g["end"] - g["start"])
        bpm, source = float(longest["bpm"]), "local-tempo"
        clarity = float(np.median([c["clarity"] for c in curve]))
    period = 60.0 * features.frame_rate / bpm
    best_score = comb(ac, period) * _prior(bpm)
    alternatives = []
    for relation, factor in (("double", 2.0), ("half", 0.5)):
        alt_bpm = bpm * factor
        if not MIN_BPM <= alt_bpm <= MAX_BPM:
            continue
        strength = min(1.0, _strength_at(ac, period / factor))
        if comb(ac, period / factor) * _prior(alt_bpm) >= AMBIGUITY_RATIO * best_score:
            alternatives.append({"bpm": round(alt_bpm, 2), "relation": relation, "strength": round(strength, 3)})
    return {
        "status": "completed",
        "bpm": round(bpm, 2),
        "bpmSource": source,
        "confidence": {"score": round(clarity, 3), "level": confidence_level(clarity)},
        "ambiguous": bool(alternatives),
        "alternatives": alternatives,
        "candidates": top,
        "localTempo": curve,
        "segments": segments,
        "method": method,
    }
