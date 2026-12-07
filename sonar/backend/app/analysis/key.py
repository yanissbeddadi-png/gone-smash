"""Estimation de la tonalité (algorithme de Krumhansl–Schmuckler sur chromagramme CQT).

Méthode :
1. Profil de classes de hauteur du morceau : moyenne des trames du chromagramme normalisées
   (somme = 1), pondérée par la racine de leur énergie. Les trames silencieuses (< 1 % de l'énergie
   médiane non nulle) sont ignorées.
2. Corrélation de Pearson avec les 24 profils de Krumhansl–Kessler (1982), 12 majeurs et 12 mineurs,
   obtenus par rotation. La tonalité retenue est la meilleure corrélation. Les profils de Sha'ath (2011)
   ont été évalués sur le corpus réel (docs/MUSICAL_BENCHMARK.md) : meilleurs sur le split d'ajustement,
   moins bons sur le split d'évaluation (3 extraits changés sur 24) ; non retenus faute de gain confirmé.
3. Indéterminé si :
   - le profil est presque uniforme : entropie normalisée > `MAX_ENTROPY`, signe de bruit, de
     percussions ou de très peu de contenu harmonique ;
   - moins de `MIN_ACTIVE_CLASSES` classes de hauteur portent chacune au moins 5 % de l'énergie : une
     note isolée ou un intervalle ne définissent pas une tonalité ;
   - la meilleure corrélation est < `MIN_CORRELATION` ;
   - l'indice de confiance est < `MIN_CONFIDENCE`.
4. Stabilité : la même estimation est faite sur des fenêtres de 20 s (pas de 10 s). Elle donne :
   - l'accord, c'est-à-dire la part des fenêtres concluantes qui donnent la tonalité globale ;
   - les segments de tonalité locale (au moins 2 fenêtres consécutives identiques).

   Si l'accord est < `MIN_AGREEMENT` sur au moins 3 fenêtres, plusieurs centres tonaux coexistent
   (modulation, harmonie très mobile). La tonalité globale est alors déclarée indéterminée
   (`UNSTABLE_KEY`) et les segments locaux restent fournis. Entre `MIN_AGREEMENT` et
   `GOOD_AGREEMENT`, l'indice de confiance est réduit en proportion.

Indice de confiance, **heuristique et non calibré, ce n'est pas une probabilité** :
`0,5 × ajustement + 0,5 × marge`, avec :
- `ajustement = clip((r₁ − 0,5) / 0,4, 0, 1)` : qualité de la corrélation avec le profil retenu ;
- `marge = clip((r₁ − r₂) / 0,15, 0, 1)` : écart avec la 2ᵉ tonalité.

La confusion avec la tonalité relative (Do majeur et La mineur partagent leurs notes) ou voisine
(quinte) est fréquente : ces alternatives sont listées avec leur corrélation.
"""

from __future__ import annotations

from typing import Any

import numpy as np

from .features import Features

# Krumhansl & Kessler (1982), tonique en position 0.
KK_MAJOR = np.array([6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88])
KK_MINOR = np.array([6.33, 2.68, 3.52, 5.38, 2.60, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17])
# Sha'ath (2011), « Estimation of key in digital music recordings », MSc, Birkbeck (valeurs de KeyFinder, reprises
# par Essentia `Key(profileType="shaath")`). Évalués par le benchmark, non retenus (gain non confirmé hors ajustement).
SHAATH_MAJOR = np.array([6.6, 2.0, 3.5, 2.3, 4.6, 4.0, 2.5, 5.2, 2.4, 3.7, 2.3, 3.4])
SHAATH_MINOR = np.array([6.5, 2.7, 3.5, 5.4, 2.6, 3.5, 2.5, 5.2, 4.0, 2.7, 4.3, 3.2])
PROFILE_NAME = "krumhansl-kessler-1982"
PROFILES = {"major": KK_MAJOR, "minor": KK_MINOR}
SHARP_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"]
# Orthographe usuelle des tonalités (Fa majeur avec bémols, etc.).
MAJOR_NAMES = ["C", "Db", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B"]
MINOR_NAMES = ["C", "C#", "D", "Eb", "E", "F", "F#", "G", "G#", "A", "Bb", "B"]

MAX_ENTROPY = 0.985
MIN_ACTIVE_CLASSES = 4
ACTIVE_SHARE = 0.05
MIN_CORRELATION = 0.5
MIN_CONFIDENCE = 0.2
WINDOW_S = 20.0
MIN_AGREEMENT = 0.34
GOOD_AGREEMENT = 0.6
WINDOW_HOP_S = 10.0
CONFIDENCE_LEVELS = ((0.65, "high"), (0.4, "medium"), (MIN_CONFIDENCE, "low"))


def confidence_level(score: float) -> str:
    for threshold, level in CONFIDENCE_LEVELS:
        if score >= threshold:
            return level
    return "insufficient"


def key_name(tonic: int, mode: str) -> str:
    return (MAJOR_NAMES if mode == "major" else MINOR_NAMES)[tonic % 12]


def relation(a: tuple[int, str], b: tuple[int, str]) -> str | None:
    (ta, ma), (tb, mb) = a, b
    if ma != mb and ((ma == "major" and tb == (ta + 9) % 12) or (ma == "minor" and tb == (ta + 3) % 12)):
        return "relative"
    if ma != mb and ta == tb:
        return "parallel"
    if ma == mb and (tb - ta) % 12 in (5, 7):
        return "fifth"
    return None


def pitch_profile(chroma: np.ndarray) -> np.ndarray | None:
    if chroma.size == 0:
        return None
    energy = chroma.sum(axis=0)
    nz = energy[energy > 0]
    if len(nz) == 0:
        return None
    keep = energy > 0.01 * float(np.median(nz))
    if not np.any(keep):
        return None
    frames = chroma[:, keep] / energy[keep]
    weights = np.sqrt(energy[keep])
    prof = (frames * weights).sum(axis=1) / weights.sum()
    return np.asarray(prof / prof.sum(), dtype=np.float64)


def entropy(profile: np.ndarray) -> float:
    p = profile[profile > 0]
    return float(-(p * np.log(p)).sum() / np.log(12))


def correlations(profile: np.ndarray) -> list[tuple[float, int, str]]:
    out = []
    for mode, ref in PROFILES.items():
        for tonic in range(12):
            r = float(np.corrcoef(profile, np.roll(ref, tonic))[0, 1])
            out.append((r, tonic, mode))
    out.sort(reverse=True)
    return out


def _confidence(r1: float, r2: float) -> float:
    fit = float(np.clip((r1 - 0.5) / 0.4, 0, 1))
    margin = float(np.clip((r1 - r2) / 0.15, 0, 1))
    return 0.5 * fit + 0.5 * margin


def camelot(tonic: int, mode: str) -> str:
    """Notation Camelot des DJ : C majeur = 8B, la mineur = 8A ; relatives = même numéro, quinte = ±1."""
    t = tonic if mode == "major" else (tonic + 3) % 12
    return f"{(t * 7 + 7) % 12 + 1}{'B' if mode == 'major' else 'A'}"


def _key_dict(tonic: int, mode: str, r: float) -> dict[str, Any]:
    return {
        "tonic": tonic,
        "tonicName": key_name(tonic, mode),
        "mode": mode,
        "correlation": round(r, 3),
        "camelot": camelot(tonic, mode),
    }


def _windows(features: Features) -> list[dict[str, Any]]:
    rate = features.chroma_rate
    win = int(WINDOW_S * rate)
    hop = int(WINDOW_HOP_S * rate)
    n = features.chroma.shape[1]
    if n < win:
        return []
    out: list[dict[str, Any]] = []
    for start in range(0, n - win + 1, hop):
        prof = pitch_profile(features.chroma[:, start : start + win])
        t0, t1 = round(start / rate, 2), round((start + win) / rate, 2)
        if prof is None or entropy(prof) > MAX_ENTROPY or int(np.sum(prof >= ACTIVE_SHARE)) < MIN_ACTIVE_CLASSES:
            out.append({"start": t0, "end": t1, "key": None})
            continue
        ranked = correlations(prof)
        r1, tonic, mode = ranked[0]
        conf = _confidence(r1, ranked[1][0])
        ok = r1 >= MIN_CORRELATION and conf >= MIN_CONFIDENCE
        out.append(
            {"start": t0, "end": t1, "key": _key_dict(tonic, mode, r1) if ok else None, "confidence": round(conf, 3)}
        )
    return out


def _segments(windows: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Plages de tonalité locale : au moins 2 fenêtres consécutives concluantes et identiques."""
    out: list[dict[str, Any]] = []
    run: list[dict[str, Any]] = []

    def flush() -> None:
        if len(run) >= 2:
            k = run[0]["key"]
            out.append(
                {"start": run[0]["start"], "end": run[-1]["end"], **{f: k[f] for f in ("tonic", "tonicName", "mode")}}
            )

    for w in windows:
        k = w["key"]
        same = (
            bool(run) and k is not None and (k["tonic"], k["mode"]) == (run[0]["key"]["tonic"], run[0]["key"]["mode"])
        )
        if same:
            run.append(w)
            continue
        flush()
        run = [w] if k else []
    flush()
    return out


def estimate(features: Features) -> dict[str, Any]:
    method = {
        "name": "krumhansl-schmuckler",
        "profiles": PROFILE_NAME,
        "chroma": "cqt-36-bins-per-octave",
        "tuningCents": round(features.tuning * 100, 1),
        "windowSeconds": WINDOW_S,
    }
    if features.silent:
        return {
            "status": "unavailable",
            "reason": "SILENT",
            "message": "Aucun signal exploitable (silence).",
            "method": method,
        }
    profile = pitch_profile(features.chroma)
    if profile is None:
        return {
            "status": "unavailable",
            "reason": "NO_HARMONIC_CONTENT",
            "message": "Pas de contenu harmonique mesurable.",
            "method": method,
        }
    h = entropy(profile)
    chroma_out = [round(float(v), 4) for v in profile]
    ranked = correlations(profile)
    r1, tonic, mode = ranked[0]
    r2 = ranked[1][0]
    conf = _confidence(r1, r2)
    candidates = [_key_dict(t, m, r) for r, t, m in ranked[:5]]
    base: dict[str, Any] = {
        "chroma": chroma_out,
        "chromaLabels": SHARP_NAMES,
        "entropy": round(h, 4),
        "candidates": candidates,
        "confidence": {"score": round(conf, 3), "level": confidence_level(conf)},
        "method": method,
    }
    if h > MAX_ENTROPY:
        return {
            **base,
            "status": "unavailable",
            "reason": "NO_HARMONIC_CONTENT",
            "message": "Contenu harmonique trop diffus (bruit, percussions ou absence de notes tenues).",
            "confidence": {"score": round(conf, 3), "level": "insufficient"},
        }
    active = int(np.sum(profile >= ACTIVE_SHARE))
    base["activePitchClasses"] = active
    if active < MIN_ACTIVE_CLASSES:
        return {
            **base,
            "status": "unavailable",
            "reason": "NOT_ENOUGH_NOTES",
            "message": "Trop peu de notes distinctes pour définir une tonalité.",
            "confidence": {"score": round(conf, 3), "level": "insufficient"},
        }
    if r1 < MIN_CORRELATION or conf < MIN_CONFIDENCE:
        return {
            **base,
            "status": "unavailable",
            "reason": "LOW_CONFIDENCE",
            "message": "Aucune tonalité ne se dégage nettement.",
            "confidence": {"score": round(conf, 3), "level": "insufficient"},
        }
    windows = _windows(features)
    voted = [w for w in windows if w["key"]]
    agree = sum(1 for w in voted if (w["key"]["tonic"], w["key"]["mode"]) == (tonic, mode))
    agreement = round(agree / len(voted), 3) if voted else None
    segments = _segments(windows)
    stability = {"agreement": agreement, "windowsAnalyzed": len(voted), "windowsTotal": len(windows)}
    if agreement is not None and len(voted) >= 3:
        if agreement < MIN_AGREEMENT:
            return {
                **base,
                "status": "unavailable",
                "reason": "UNSTABLE_KEY",
                "message": "Plusieurs centres tonaux : pas de tonalité globale unique.",
                "confidence": {"score": round(conf * agreement, 3), "level": "insufficient"},
                "stability": stability,
                "windows": windows,
                "segments": segments,
            }
        if agreement < GOOD_AGREEMENT:
            conf *= agreement / GOOD_AGREEMENT
            base["confidence"] = {"score": round(conf, 3), "level": confidence_level(conf)}
            if conf < MIN_CONFIDENCE:
                return {
                    **base,
                    "status": "unavailable",
                    "reason": "LOW_CONFIDENCE",
                    "message": "Tonalité peu stable dans le temps.",
                    "confidence": {"score": round(conf, 3), "level": "insufficient"},
                    "stability": stability,
                    "windows": windows,
                    "segments": segments,
                }
    alternatives = []
    for r, t, m in ranked[1:4]:
        if r >= r1 - 0.15:
            alternatives.append({**_key_dict(t, m, r), "relation": relation((tonic, mode), (t, m))})
    return {
        **base,
        "status": "completed",
        "key": _key_dict(tonic, mode, r1),
        "alternatives": alternatives,
        "stability": stability,
        "windows": windows,
        "segments": segments,
    }
