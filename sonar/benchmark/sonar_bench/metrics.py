"""Métriques d'évaluation (définitions documentées dans docs/MUSICAL_BENCHMARK.md).

Tempo (Gouyon et al. 2006, protocole MIREX « tempo estimation ») :
- **Acc1** : |estimé − réf| ≤ 4 % de la référence ;
- **Acc2** : Acc1 sur réf × {1, 2, ½, 3, ⅓} (erreurs d'octave et de triple tolérées) ;
- erreur absolue (BPM) et relative ; catégorie d'erreur (moitié, double, tiers, triple, autre) ;
- un tempo `unavailable` compte comme faux dans les scores « sur tous » et est exclu des scores
  « sur les réponses » ; la couverture est toujours publiée à côté.

Beats (mir_eval 0.8.2, réglages MIREX : temps < 5 s ignorés) :
- F-measure (±70 ms), précision, rappel (mêmes appariements) ; Cemgil (σ = 40 ms) ; CMLt / AMLt
  (continuité, tolérance 17,5 % de l'intervalle, AMLt accepte ×2, ×½ et contretemps) ; P-score ;
- sensibilité à la tolérance : F à ±50, ±70, ±100, ±150 ms ;
- phase : médiane du décalage signé entre beat estimé et beat de référence le plus proche, en fraction
  d'intervalle (−0,5 à 0,5) ; dérive : pente de ce décalage dans le temps (ms/min).

Tonalité (MIREX, mir_eval.key.weighted_score) : exacte 1 ; quinte supérieure (même mode) 0,5 ;
relative 0,3 ; homonyme (parallèle) 0,2 ; autre 0. Une tonalité indéterminée vaut 0 dans le score
« sur tous » ; le score « sur les réponses » est publié avec la couverture.
"""

from __future__ import annotations

from typing import Any

import mir_eval
import numpy as np

TEMPO_TOL = 0.04
OCTAVE_FACTORS = {"double": 2.0, "half": 0.5, "triple": 3.0, "third": 1 / 3}
F_TOLERANCES = (0.05, 0.07, 0.10, 0.15)
KEY_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"]


def _close(est: float, ref: float, tol: float = TEMPO_TOL) -> bool:
    return abs(est - ref) <= tol * ref


# --- Tempo -----------------------------------------------------------------------------------------


def tempo_item(ref: float | None, est: float | None, alternatives: list[float] | None = None) -> dict[str, Any] | None:
    if ref is None:
        return None
    if est is None:
        return {"ref": ref, "est": None, "answered": False, "acc1": False, "acc2": False, "category": "unavailable"}
    category = "correct" if _close(est, ref) else "other"
    if category == "other":
        for name, f in OCTAVE_FACTORS.items():
            if _close(est, ref * f):
                category = name
                break
    alts = alternatives or []
    return {
        "ref": ref,
        "est": round(est, 2),
        "answered": True,
        "absError": round(abs(est - ref), 2),
        "relError": round(abs(est - ref) / ref, 4),
        "acc1": category == "correct",
        "acc2": category != "other",
        "acc1Tol2": _close(est, ref, 0.02),
        "acc1Tol8": _close(est, ref, 0.08),
        "category": category,
        # La référence figure-t-elle parmi le tempo retenu ou les alternatives signalées (ambiguïté) ?
        "refInAlternatives": any(_close(a, ref) for a in alts),
    }


def tempo_summary(rows: list[dict[str, Any]]) -> dict[str, Any]:
    rows = [r for r in rows if r]
    n = len(rows)
    if n == 0:
        return {"n": 0}
    ans = [r for r in rows if r["answered"]]
    cats: dict[str, int] = {}
    for r in rows:
        cats[r["category"]] = cats.get(r["category"], 0) + 1

    def rate(xs: list[dict[str, Any]], k: str) -> float | None:
        return round(sum(1 for r in xs if r.get(k)) / len(xs), 3) if xs else None

    return {
        "n": n,
        "coverage": round(len(ans) / n, 3),
        "acc1": rate(rows, "acc1"),
        "acc2": rate(rows, "acc2"),
        "acc1Answered": rate(ans, "acc1"),
        "acc2Answered": rate(ans, "acc2"),
        "acc1Tol2": rate(rows, "acc1Tol2"),
        "acc1Tol8": rate(rows, "acc1Tol8"),
        "acc1OrAlternative": round(sum(1 for r in rows if r.get("acc1") or r.get("refInAlternatives")) / n, 3),
        "medianAbsError": round(float(np.median([r["absError"] for r in ans])), 2) if ans else None,
        "medianRelError": round(float(np.median([r["relError"] for r in ans])), 4) if ans else None,
        "categories": cats,
    }


# --- Beats -----------------------------------------------------------------------------------------


def _phase_and_drift(ref: np.ndarray, est: np.ndarray) -> tuple[float | None, float | None, float | None]:
    """Décalage signé médian (s), phase (fraction d'intervalle) et dérive (ms/min) des beats estimés."""
    if len(ref) < 2 or len(est) == 0:
        return None, None, None
    ibi = float(np.median(np.diff(ref)))
    idx = np.clip(np.searchsorted(ref, est), 1, len(ref) - 1)
    left, right = ref[idx - 1], ref[idx]
    nearest = np.where(np.abs(est - left) <= np.abs(est - right), left, right)
    off = est - nearest
    phase = float(np.median(off) / ibi)
    close = np.abs(off) <= 0.25 * ibi
    drift = None
    if np.sum(close) >= 4 and np.ptp(est[close]) > 5:
        drift = float(np.polyfit(est[close], off[close], 1)[0] * 1000 * 60)
    return float(np.median(off)), phase, drift


def beats_item(ref_beats: list[float], est_beats: list[float] | None) -> dict[str, Any] | None:
    if not ref_beats:
        return None
    ref = mir_eval.beat.trim_beats(np.asarray(ref_beats, dtype=float))
    if est_beats is None or len(est_beats) == 0:
        return {
            "answered": False,
            "f": 0.0,
            "precision": 0.0,
            "recall": 0.0,
            "cemgil": 0.0,
            "cmlt": 0.0,
            "amlt": 0.0,
            "pScore": 0.0,
            "fByTolerance": dict.fromkeys(map(str, F_TOLERANCES), 0.0),
            "category": "unavailable",
        }
    # np.unique : trie et dédoublonne (la v1.0 pouvait renvoyer deux beats recalés sur la même trame).
    est = mir_eval.beat.trim_beats(np.unique(np.asarray(est_beats, dtype=float)))
    if len(ref) == 0:
        return None
    matches = mir_eval.util.match_events(ref, est, 0.07) if len(est) else []
    precision = len(matches) / len(est) if len(est) else 0.0
    recall = len(matches) / len(ref)
    f = mir_eval.beat.f_measure(ref, est, 0.07) if len(est) else 0.0
    cemgil, _ = mir_eval.beat.cemgil(ref, est) if len(est) else (0.0, 0.0)
    _cmlc, cmlt, _amlc, amlt = mir_eval.beat.continuity(ref, est) if len(est) >= 2 else (0, 0, 0, 0)
    pscore = mir_eval.beat.p_score(ref, est) if len(est) else 0.0
    by_tol = {str(t): round(float(mir_eval.beat.f_measure(ref, est, t)), 3) if len(est) else 0.0 for t in F_TOLERANCES}
    offset, phase, drift = _phase_and_drift(ref, est)
    ref_ibi = float(np.median(np.diff(ref))) if len(ref) > 1 else None
    est_ibi = float(np.median(np.diff(est))) if len(est) > 1 else None
    ratio = est_ibi / ref_ibi if ref_ibi and est_ibi else None
    row = {
        "answered": True,
        "f": round(float(f), 3),
        "precision": round(precision, 3),
        "recall": round(recall, 3),
        "cemgil": round(float(cemgil), 3),
        "cmlt": round(float(cmlt), 3),
        "amlt": round(float(amlt), 3),
        "pScore": round(float(pscore), 3),
        "fByTolerance": by_tol,
        "medianOffsetMs": round(offset * 1000, 1) if offset is not None else None,
        "phase": round(phase, 3) if phase is not None else None,
        "driftMsPerMin": round(drift, 1) if drift is not None else None,
        "ibiRatio": round(ratio, 3) if ratio else None,
    }
    row["category"] = beat_category(row)
    return row


def beat_category(r: dict[str, Any]) -> str:
    """Famille d'erreur de la grille (indépendante de l'erreur de tempo)."""
    if not r["answered"]:
        return "unavailable"
    if r["f"] >= 0.7:
        return "correct"
    ratio = r.get("ibiRatio")
    if ratio:
        for name, fct in (("double", 0.5), ("half", 2.0), ("triple", 1 / 3), ("third", 3.0)):
            # ibiRatio = IBI estimé / IBI réf : des beats deux fois plus serrés = tempo double.
            if abs(ratio / fct - 1) <= 0.06:
                return f"metrical-{name}"
        if abs(ratio - 1) <= 0.06:
            if r.get("phase") is not None and abs(r["phase"]) >= 0.25:
                return "phase-offbeat"
            if r.get("medianOffsetMs") is not None and abs(r["medianOffsetMs"]) > 70:
                return "constant-offset"
            return "drift-or-local-errors"
    return "wrong-period"


def beats_summary(rows: list[dict[str, Any]]) -> dict[str, Any]:
    rows = [r for r in rows if r]
    if not rows:
        return {"n": 0}

    def mean(k: str) -> float:
        return round(float(np.mean([r[k] for r in rows])), 3)

    cats: dict[str, int] = {}
    for r in rows:
        cats[r["category"]] = cats.get(r["category"], 0) + 1
    return {
        "n": len(rows),
        "coverage": round(sum(1 for r in rows if r["answered"]) / len(rows), 3),
        **{k: mean(k) for k in ("f", "precision", "recall", "cemgil", "cmlt", "amlt", "pScore")},
        "fByTolerance": {
            str(t): round(float(np.mean([r["fByTolerance"][str(t)] for r in rows])), 3) for t in F_TOLERANCES
        },
        "medianAbsOffsetMs": round(
            float(np.median([abs(r["medianOffsetMs"]) for r in rows if r.get("medianOffsetMs") is not None] or [0])), 1
        ),
        "categories": cats,
    }


# --- Tonalité --------------------------------------------------------------------------------------


def key_str(tonic: int, mode: str) -> str:
    return f"{KEY_NAMES[tonic % 12]} {mode}"


def key_category(ref: tuple[int, str], est: tuple[int, str]) -> str:
    (rt, rm), (et, em) = ref, est
    if (rt, rm) == (et, em):
        return "exact"
    if rm == em and (et - rt) % 12 == 7:
        return "fifth-above"
    if rm == em and (et - rt) % 12 == 5:
        return "fifth-below"
    if rm != em and ((rm == "major" and (et - rt) % 12 == 9) or (rm == "minor" and (et - rt) % 12 == 3)):
        return "relative"
    if rm != em and rt == et:
        return "parallel"
    return "other"


def key_item(
    ref: dict[str, Any], est: tuple[int, str] | None, status: str, reason: str | None
) -> dict[str, Any] | None:
    if ref.get("kind") != "full" or ref.get("tonic") is None:
        return None
    r = (int(ref["tonic"]), str(ref["mode"]))
    if est is None:
        return {
            "ref": key_str(*r),
            "est": None,
            "answered": False,
            "score": 0.0,
            "status": status,
            "reason": reason,
            "category": "undetermined" if status != "failed" else "failed",
            "refMode": r[1],
        }
    score = float(mir_eval.key.weighted_score(key_str(*r), key_str(*est)))
    return {
        "ref": key_str(*r),
        "est": key_str(*est),
        "answered": True,
        "score": score,
        "status": status,
        "reason": None,
        "category": key_category(r, est),
        "refMode": r[1],
    }


def key_summary(rows: list[dict[str, Any]]) -> dict[str, Any]:
    rows = [r for r in rows if r]
    if not rows:
        return {"n": 0}
    ans = [r for r in rows if r["answered"]]
    cats: dict[str, int] = {}
    for r in rows:
        cats[r["category"]] = cats.get(r["category"], 0) + 1
    return {
        "n": len(rows),
        "coverage": round(len(ans) / len(rows), 3),
        "mirexAll": round(float(np.mean([r["score"] for r in rows])), 3),
        "mirexAnswered": round(float(np.mean([r["score"] for r in ans])), 3) if ans else None,
        "exactAll": round(sum(1 for r in rows if r["category"] == "exact") / len(rows), 3),
        "exactAnswered": round(sum(1 for r in ans if r["category"] == "exact") / len(ans), 3) if ans else None,
        "categories": cats,
    }


# --- Premier temps de mesure (moteur 1.2.0) --------------------------------------------------------

DOWNBEAT_TOL = 0.07  # s, même tolérance que les beats ; aucun rognage des 5 premières secondes (extraits courts)
BEATS_OK_F = 0.8  # grille jugée correcte : sert à séparer erreurs de phase de mesure et erreurs de grille


def downbeat_item(
    ref_downbeats: list[float], ref_bpb: int | None, est: dict[str, Any], beats_f: float | None = None
) -> dict[str, Any] | None:
    """F des premiers temps (±70 ms), signature correcte, niveau de confiance affiché ; None si pas de référence."""
    if not ref_downbeats:
        return None
    base: dict[str, Any] = {"beatsF": beats_f, "refBeatsPerBar": ref_bpb}
    if est.get("status") != "completed" or not est.get("downbeats"):
        return {**base, "answered": False, "f": 0.0, "meterCorrect": False, "level": None, "reason": est.get("reason")}
    ref = np.asarray(ref_downbeats, dtype=float)
    e = np.unique(np.asarray(est["downbeats"], dtype=float))
    f = float(mir_eval.beat.f_measure(ref, e, DOWNBEAT_TOL))
    return {
        **base,
        "answered": True,
        "f": round(f, 3),
        "meterCorrect": ref_bpb is not None and est.get("beatsPerBar") == ref_bpb,
        "estBeatsPerBar": est.get("beatsPerBar"),
        "level": (est.get("confidence") or {}).get("level"),
        "reason": None,
    }


def downbeat_summary(rows: list[dict[str, Any] | None]) -> dict[str, Any]:
    rows_ = [r for r in rows if r]
    answered = [r for r in rows_ if r["answered"]]
    beats_ok = [r for r in answered if (r.get("beatsF") or 0.0) >= BEATS_OK_F]

    def mean_f(rs: list[dict[str, Any]]) -> float | None:
        return round(float(np.mean([r["f"] for r in rs])), 3) if rs else None

    by_level: dict[str, dict[str, Any]] = {}
    for lvl in sorted({r["level"] for r in answered if r["level"]}):
        rs = [r for r in answered if r["level"] == lvl]
        by_level[lvl] = {"n": len(rs), "f": mean_f(rs)}
    reasons: dict[str, int] = {}
    for r in rows_:
        if not r["answered"]:
            reasons[r.get("reason") or "unknown"] = reasons.get(r.get("reason") or "unknown", 0) + 1
    return {
        "nAnnotated": len(rows_),
        "nAnswered": len(answered),
        "coverage": round(len(answered) / len(rows_), 3) if rows_ else None,
        "fAnswered": mean_f(answered),
        "fAll": round(float(np.mean([r["f"] for r in rows_])), 3) if rows_ else None,
        "nBeatsOk": len(beats_ok),
        "fAnsweredBeatsOk": mean_f(beats_ok),
        "meterAccuracy": round(sum(r["meterCorrect"] for r in answered) / len(answered), 3) if answered else None,
        "byLevel": by_level,
        "unavailableReasons": reasons,
        "tolerance": DOWNBEAT_TOL,
    }
