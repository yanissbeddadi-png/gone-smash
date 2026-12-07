"""Premier temps de mesure et signature rythmique (4/4, 3/4) à partir de la grille des temps.

Principe : chaque temps reçoit un **indice d'accent** combinant quatre indices mesurés, centrés-réduits
de façon robuste sur le morceau :
- `onset` : force de l'attaque au temps ;
- `low` : énergie de la bande basse (< 150 Hz) au début du temps ;
- `harm` : changement d'harmonie par rapport au temps précédent (distance cosinus des chromas) ;
- `timbre` : changement de timbre par rapport au temps précédent (distance des MFCC moyens).
Aucune règle « grosse caisse = premier temps » : c'est la combinaison qui décide, et le changement
d'harmonie pèse autant que la basse.

Pour chaque nombre de temps par mesure m ∈ (4, 3) et chaque phase p, on compare (t de Welch) les accents
des temps p, p+m, p+2m… à ceux des autres temps. Le meilleur couple est retenu si son t dépasse `T_MIN` et
devance l'hypothèse suivante d'au moins `MARGIN_MIN` ; sinon la mesure est déclarée indéterminée
(`WEAK_ACCENTS`). Le 2/4 est rangé avec le 4/4 ; 6/8, 5/4, 7/8 ne sont pas pris en charge.

La stabilité est mesurée par fenêtres de 16 mesures (pas de 8) : une fenêtre dont la meilleure phase
diffère de la phase globale devient une zone incertaine.

`confidence.score` est un indice heuristique entre 0 et 1, non calibré : ce n'est pas une probabilité.
"""

from __future__ import annotations

from typing import Any

import numpy as np

from .features import Features

METERS = (4, 3)
MIN_BARS = 8
WEIGHTS = {"onset": 0.2, "low": 0.3, "harm": 0.3, "timbre": 0.2}
T_MIN = 2.0
MARGIN_MIN = 0.5
MARGIN_FULL = 4.0
EFFECT_MIN = 0.4  # écart moyen d'accent (en unités robustes) entre premiers temps et autres temps
SWITCH_PENALTY = 6.0  # coût d'un saut de phase dans le suivi temps par temps
WINDOW_BARS = 16
WINDOW_HOP_BARS = 8
LOW_AGREEMENT = 0.5
LEVELS = ((0.65, "high"), (0.4, "medium"))
EPS = 1e-9


def _unavailable(reason: str, message: str) -> dict[str, Any]:
    return {"status": "unavailable", "reason": reason, "message": message, "method": method_info()}


def method_info() -> dict[str, Any]:
    return {
        "name": "accent-welch-viterbi",
        "meters": list(METERS),
        "weights": WEIGHTS,
        "tMin": T_MIN,
        "marginMin": MARGIN_MIN,
        "marginFull": MARGIN_FULL,
        "effectMin": EFFECT_MIN,
        "switchPenalty": SWITCH_PENALTY,
        "windowBars": WINDOW_BARS,
        "minBars": MIN_BARS,
    }


def _robust_z(x: np.ndarray) -> np.ndarray:
    med = np.median(x)
    mad = 1.4826 * np.median(np.abs(x - med))
    if mad < EPS:
        return np.zeros_like(x)
    return np.asarray(np.clip((x - med) / mad, -3.0, 3.0), dtype=np.float64)


def _span(t0: float, t1: float, rate: float, n: int) -> tuple[int, int]:
    a = int(np.clip(round(t0 * rate), 0, max(0, n - 1)))
    b = int(np.clip(round(t1 * rate), a + 1, n))
    return a, b


def beat_descriptors(features: Features, times: np.ndarray) -> dict[str, np.ndarray]:
    """Indices bruts par temps (avant centrage-réduction)."""
    n = len(times)
    ibi = float(np.median(np.diff(times))) if n > 1 else 0.5
    ends = np.append(times[1:], times[-1] + ibi)
    fr, n_env = features.frame_rate, len(features.onset_env)
    cr, n_chroma = features.chroma_rate, features.chroma.shape[1]
    low_band = np.log(features.band_energy[0] + 1e-10) if features.band_energy.size else np.zeros(n_env)
    onset = np.zeros(n)
    low = np.zeros(n)
    chroma = np.zeros((n, 12))
    mfcc = np.zeros((n, features.mfcc.shape[0]))
    for i, (t0, t1) in enumerate(zip(times, ends, strict=True)):
        c = round(t0 * fr)
        onset[i] = float(np.max(features.onset_env[max(0, c - 2) : min(n_env, c + 3)], initial=0.0))
        a, b = _span(t0, t0 + (t1 - t0) / 4, fr, n_env)
        low[i] = float(np.mean(low_band[a:b])) if b > a else 0.0
        a, b = _span(t0, t1, cr, n_chroma)
        if n_chroma:
            chroma[i] = features.chroma[:, a:b].mean(axis=1)
        a, b = _span(t0, t1, fr, features.mfcc.shape[1])
        if features.mfcc.shape[1]:
            mfcc[i] = features.mfcc[:, a:b].mean(axis=1)
    norm = np.linalg.norm(chroma, axis=1, keepdims=True)
    unit = chroma / np.maximum(norm, EPS)
    harm = np.zeros(n)
    harm[1:] = 1.0 - np.sum(unit[1:] * unit[:-1], axis=1)
    timbre = np.zeros(n)
    timbre[1:] = np.linalg.norm(mfcc[1:] - mfcc[:-1], axis=1)
    if n > 1:  # le premier temps n'a pas de prédécesseur : valeur neutre
        harm[0], timbre[0] = np.median(harm[1:]), np.median(timbre[1:])
    return {"onset": _contrast(onset), "low": _contrast(low), "harm": harm, "timbre": timbre}


def _contrast(x: np.ndarray) -> np.ndarray:
    """Écart à la moyenne des deux voisins : retire les dérives lentes (fondu, crescendo, repliement de trames)."""
    if len(x) < 3:
        return np.zeros_like(x)
    padded = np.concatenate(([x[1]], x, [x[-2]]))
    return np.asarray(x - 0.5 * (padded[:-2] + padded[2:]), dtype=np.float64)


def accents(features: Features, times: np.ndarray) -> np.ndarray:
    desc = beat_descriptors(features, times)
    return np.asarray(sum(WEIGHTS[k] * _robust_z(v) for k, v in desc.items()), dtype=np.float64)


def _welch(acc: np.ndarray, m: int, p: int, start: int = 0) -> float:
    idx = (np.arange(len(acc)) + start) % m == p
    a, b = acc[idx], acc[~idx]
    if len(a) < 2 or len(b) < 2:
        return 0.0
    se = np.sqrt(a.var(ddof=1) / len(a) + b.var(ddof=1) / len(b))
    if se < EPS:
        return 0.0
    return float((a.mean() - b.mean()) / se)


def _level(score: float) -> str:
    for threshold, name in LEVELS:
        if score >= threshold:
            return name
    return "low"


def viterbi_positions(acc: np.ndarray, m: int, switch_penalty: float) -> np.ndarray:
    """Position dans la mesure (0 = premier temps) de chaque temps, par programmation dynamique.

    Passage naturel : position p → (p + 1) mod m, sans coût. Tout autre saut (temps ajouté ou retiré par
    un montage, mesure incomplète) coûte `switch_penalty`. Émission : +accent au premier temps,
    −accent/(m − 1) ailleurs.
    """
    n = len(acc)
    emit = np.empty((n, m))
    emit[:, 0] = acc
    emit[:, 1:] = (-acc / (m - 1))[:, None]
    score = emit[0].copy()
    back = np.zeros((n, m), dtype=np.int64)
    nxt = (np.arange(m) + 1) % m
    for i in range(1, n):
        trans = np.full((m, m), -switch_penalty)  # trans[prev, cur]
        trans[np.arange(m), nxt] = 0.0
        cand = score[:, None] + trans
        back[i] = np.argmax(cand, axis=0)
        score = cand[back[i], np.arange(m)] + emit[i]
    pos = np.empty(n, dtype=np.int64)
    pos[-1] = int(np.argmax(score))
    for i in range(n - 1, 0, -1):
        pos[i - 1] = back[i, pos[i]]
    return pos


def _labels_welch(acc: np.ndarray, is_down: np.ndarray) -> float:
    a, b = acc[is_down], acc[~is_down]
    if len(a) < 2 or len(b) < 2:
        return 0.0
    se = np.sqrt(a.var(ddof=1) / len(a) + b.var(ddof=1) / len(b))
    return 0.0 if se < EPS else float((a.mean() - b.mean()) / se)


def _windows(acc: np.ndarray, times: np.ndarray, m: int, pos: np.ndarray) -> tuple[list[bool], list[dict[str, Any]]]:
    """Fenêtres de WINDOW_BARS mesures : la meilleure phase locale est-elle celle du chemin retenu ?"""
    size, hop = WINDOW_BARS * m, WINDOW_HOP_BARS * m
    n = len(acc)
    starts = list(range(0, n - size + 1, hop)) if n >= size else [0]
    agree: list[bool] = []
    zones: list[dict[str, Any]] = []
    for s in starts:
        e = min(n, s + size)
        local = max(range(m), key=lambda p: _welch(acc[s:e], m, p, start=s))
        path_phase = int(np.bincount((np.arange(s, e) - pos[s:e]) % m, minlength=m).argmax())
        ok = local == path_phase and bool(np.all(np.diff(pos[s:e]) % m == 1))
        agree.append(ok)
        if not ok:
            start, end = round(float(times[s]), 3), round(float(times[e - 1]), 3)
            if zones and start <= zones[-1]["end"]:
                zones[-1]["end"] = end
            else:
                zones.append({"start": start, "end": end, "reason": "PHASE_DISAGREEMENT"})
    return agree, zones


def _tempo_zones(tempo: dict[str, Any] | None, bar: float) -> tuple[list[dict[str, Any]], bool]:
    """Zones autour de chaque changement de tempo détecté ; vrai si le tempo n'est pas stable."""
    if not tempo:
        return [], False
    segs = tempo.get("segments") or []
    zones = [
        {
            "start": round(max(0.0, g["start"] - 2 * bar), 3),
            "end": round(g["start"] + 2 * bar, 3),
            "reason": "TEMPO_CHANGE",
        }
        for g in segs[1:]
    ]
    unstable = len(segs) > 1 or (tempo.get("stability") or {}).get("class") in {"variable", "irregular"}
    return zones, unstable


def estimate(features: Features, beats: dict[str, Any], tempo: dict[str, Any] | None = None) -> dict[str, Any]:
    if beats.get("status") != "completed" or not beats.get("times"):
        return _unavailable("NO_BEATS", "Pas de grille des temps : premier temps de mesure impossible.")
    times = np.asarray(beats["times"], dtype=np.float64)
    if len(times) < MIN_BARS * max(METERS):
        return _unavailable("NOT_ENOUGH_BARS", f"Moins de {MIN_BARS} mesures détectables : premier temps non estimé.")
    acc = accents(features, times)
    # 1. Nombre de temps par mesure : meilleure phase globale de chaque hypothèse.
    best = {m: max((_welch(acc, m, p), p) for p in range(m)) for m in METERS}
    ranked = sorted(((t, m) for m, (t, _) in best.items()), reverse=True)
    (t_m, m), (t_other, m_other) = ranked[0], ranked[1]
    # 2. Phase temps par temps (gère un premier temps qui se déplace après un montage).
    pos = viterbi_positions(acc, m, SWITCH_PENALTY)
    is_down = pos == 0
    t_path = _labels_welch(acc, is_down)
    effect = float(acc[is_down].mean() - acc[~is_down].mean()) if is_down.any() and (~is_down).any() else 0.0
    shifted = max((_labels_welch(acc, (pos + k) % m == 0), k) for k in range(1, m))
    t_alt, k_alt = shifted
    # En 4/4, l'alternative montrée est toujours la phase décalée d'une demi-mesure : c'est l'erreur la plus
    # fréquente sur morceaux réels (cf. MUSICAL_BENCHMARK.md), donc le repli utile pour le DJ.
    k_show = 2 if m == 4 else k_alt
    t_show = _labels_welch(acc, (pos + k_show) % m == 0)
    alt = {"beatsPerBar": m, "phase": int(np.argmax((pos + k_show) % m == 0)), "score": round(t_show, 3)}
    if m != 4 and t_other > t_alt:
        alt = {"beatsPerBar": m_other, "phase": best[m_other][1], "score": round(t_other, 3)}
    margin = min(t_path - max(t_alt, t_other), t_m - t_other)
    # Seuil sur la statistique globale (non biaisée) : t_path est mesurée sur les étiquettes que le chemin a
    # choisies pour maximiser les accents, elle est donc optimiste sur du bruit.
    if t_m < T_MIN or effect < EFFECT_MIN or margin < MARGIN_MIN:
        out = _unavailable("WEAK_ACCENTS", "Accents trop faibles ou trop ambigus pour placer le premier temps.")
        out["candidates"] = [{"beatsPerBar": mm, "score": round(t, 3)} for t, mm in ranked]
        return out
    agree, zones = _windows(acc, times, m, pos)
    if agree and not any(agree):
        out = _unavailable("WEAK_ACCENTS", "Aucune fenêtre ne confirme la phase : premier temps non estimé.")
        out["candidates"] = [{"beatsPerBar": mm, "score": round(t, 3)} for t, mm in ranked]
        return out
    t_zones, unstable = _tempo_zones(tempo, m * float(np.median(np.diff(times))))
    zones = sorted(zones + t_zones, key=lambda z: z["start"])
    changes = [round(float(times[i]), 4) for i in range(1, len(pos)) if (pos[i] - pos[i - 1]) % m != 1]
    agreement = float(np.mean(agree))
    score = float(np.clip(margin / MARGIN_FULL, 0.0, 1.0))
    level = _level(score)
    if agreement < LOW_AGREEMENT:
        level = "low"
    elif (zones or changes or unstable) and level == "high":
        level = "medium"  # une phase qui bascule quelque part interdit le niveau le plus haut
    downbeats = times[is_down]
    return {
        "status": "completed",
        "beatsPerBar": m,
        "signature": f"{m}/4",
        "phase": int(np.argmax(is_down)),
        "downbeats": [round(float(t), 4) for t in downbeats],
        "barCount": len(downbeats),
        "phaseChanges": changes,
        "confidence": {"score": round(score, 3), "level": level},
        "alternative": alt,
        "stability": {"agreement": round(agreement, 3), "windowsAnalyzed": len(agree), "windowsTotal": len(agree)},
        "uncertainZones": zones,
        "method": method_info(),
    }
