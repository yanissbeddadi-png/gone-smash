"""Construction d'un set DJ à partir des analyses SONAR : ordre des morceaux et fiches de transition.

Tout est heuristique et expliqué : les coûts ne sont pas des probabilités. Les règles suivent la conception
(`docs/superpowers/specs/2026-12-07-sonar-dj-set-builder-design.md` § 5.3 et § 5.8) :
- compatibilité de tempo atteignable au pitch (moitié/double inclus) et de tonalité (roue Camelot) ;
- intensité (tempo + densité d'attaques, **relative au lot**) suivant une forme visée ;
- techniques simples par défaut (DJ débutant, Pioneer DDJ-FLX4), et « à vérifier » dès que la grille ou le
  premier temps ne sont pas fiables : seul le niveau « élevé » du premier temps est considéré fiable
  (cf. MUSICAL_BENCHMARK.md).
"""

from __future__ import annotations

import itertools
from typing import Any

PITCH_COMFORT = 3.0  # % : imperceptible ou presque
PITCH_MAX_BLEND = 6.0  # % : au-delà, on évite un mélange long
PITCH_RANGE = 8.0  # % : plage de pitch par défaut de rekordbox / FLX4 (±8 %)
BEAM_WIDTH = 12
BLEND_BARS = 16
LOOP_BEATS = 4
FALLBACK_TAIL_S = 30.0
KEY_COST = {"same": 0.0, "adjacent": 0.1, "relative": 0.15, "boost": 0.3, "unknown": 0.5, "clash": 1.0}
WEIGHTS = {"tempo": 1.0, "key": 1.0, "energy": 1.5, "check": 0.3}
SHAPES = {"rise", "wave", "free"}

TECHNIQUES = {
    "blend": ("Mélange (échange des basses)", "intermédiaire"),
    "loop": ("Boucle de sortie + mélange", "intermédiaire"),
    "echo": ("Écho de sortie", "facile"),
    "cut": ("Coupe sur le temps", "facile"),
}


# ---------------------------------------------------------------- faits par morceau


def _get(d: Any, *path: str) -> Any:
    for p in path:
        if not isinstance(d, dict):
            return None
        d = d.get(p)
    return d


def facts_from_analysis(
    audio_id: str,
    name: str,
    duration: float | None,
    tempo: dict[str, Any],
    beats: dict[str, Any],
    key: dict[str, Any],
    extra: dict[str, Any],
) -> dict[str, Any]:
    """Résumé d'une analyse, seul format lu par le constructeur (indépendant de la base)."""
    bpm = tempo.get("bpm") if tempo.get("status") == "completed" else None
    times = beats.get("times") or [] if beats.get("status") == "completed" else []
    stability = _get(tempo, "stability", "class")
    meter = extra.get("meter") or {}
    meter_ok = meter.get("status") == "completed" and bool(meter.get("downbeats"))
    k = key.get("key") if key.get("status") == "completed" else None
    key_name = None
    if k:
        key_name = _key_name(k.get("tonic"), k.get("mode"))
    phrases = _get(extra, "structure", "phrases") or {}
    energy = _get(extra, "structure", "energy") or {}
    phrase_bars = (
        [0] + [b["bar"] for b in phrases.get("boundaries", [])] if phrases.get("status") == "completed" else []
    )
    return {
        "id": audio_id,
        "name": name,
        "duration": float(duration or (times[-1] if times else 0.0)),
        "bpm": float(bpm) if bpm else None,
        "gridOk": bool(bpm) and bool(times) and stability == "stable",
        "firstBeat": float(times[0]) if times else None,
        "camelot": k.get("camelot") if k else None,
        "keyName": key_name,
        "meterLevel": _get(meter, "confidence", "level") if meter_ok else None,
        "beatsPerBar": meter.get("beatsPerBar") or 4,
        "downbeats": list(meter.get("downbeats") or []) if meter_ok else [],
        "sections": [
            {"role": s["role"], "startBar": s["startBar"], "endBar": s["endBar"]} for s in energy.get("sections", [])
        ],
        "phraseBars": phrase_bars,
        "onsetRate": _get(extra, "rhythmDensity", "onsetsPerSecond"),
    }


NOTE_NAMES = ["C", "C#", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B"]


def _key_name(tonic: int | None, mode: str | None) -> str | None:
    if tonic is None or mode not in {"major", "minor"}:
        return None
    return NOTE_NAMES[int(tonic) % 12] + ("m" if mode == "minor" else "")


# ---------------------------------------------------------------- compatibilité


def _parse_camelot(c: str | None) -> tuple[int, str] | None:
    if not c or len(c) < 2 or c[-1] not in "AB" or not c[:-1].isdigit():
        return None
    return int(c[:-1]), c[-1]


def camelot_relation(a: str | None, b: str | None) -> str:
    pa, pb = _parse_camelot(a), _parse_camelot(b)
    if pa is None or pb is None:
        return "unknown"
    (na, la), (nb, lb) = pa, pb
    step = (nb - na) % 12
    if la == lb:
        if step == 0:
            return "same"
        if step in (1, 11):
            return "adjacent"
        if step == 2:
            return "boost"
        return "clash"
    return "relative" if step == 0 else "clash"


KEY_LABELS = {
    "same": "même tonalité",
    "adjacent": "tonalités voisines sur la roue Camelot",
    "relative": "tonalité relative (majeur ↔ mineur)",
    "boost": "+2 sur la roue (montée d'énergie, à écouter)",
    "clash": "tonalités qui se heurtent",
    "unknown": "tonalité indéterminée",
}


def tempo_match(bpm_a: float | None, bpm_b: float | None) -> dict[str, float] | None:
    """Pitch à appliquer à B pour jouer au tempo de A (moitié / double compris)."""
    if not bpm_a or not bpm_b:
        return None
    best = min((1.0, 2.0, 0.5), key=lambda f: abs(bpm_a / (bpm_b * f) - 1))
    pitch = (bpm_a / (bpm_b * best) - 1) * 100
    return {"factor": best, "pitchPercent": round(pitch, 2), "targetBpm": round(bpm_a / best, 2)}


def _tempo_cost(m: dict[str, float] | None) -> float:
    if m is None:
        return 2.0
    p = abs(m["pitchPercent"]) + (0.5 if m["factor"] != 1.0 else 0.0)
    if p <= PITCH_COMFORT:
        return 0.3 * p / PITCH_COMFORT
    if p <= PITCH_MAX_BLEND:
        return 0.3 + 0.4 * (p - PITCH_COMFORT) / (PITCH_MAX_BLEND - PITCH_COMFORT)
    return 1.0 if p <= PITCH_RANGE else 2.0


# ---------------------------------------------------------------- ordre


def _intensities(facts: list[dict[str, Any]]) -> dict[str, float]:
    """Rang moyen (0–1) du tempo et de la densité d'attaques dans le lot : relatif au lot, pas absolu."""

    def ranks(values: list[float]) -> list[float]:
        n = len(values)
        if n < 2:
            return [0.5] * n
        # rang moyen des ex aequo : des tempos identiques ne doivent pas créer d'écart d'intensité
        return [(sum(v < x for v in values) + (sum(v == x for v in values) - 1) / 2) / (n - 1) for x in values]

    bpm = ranks([float(f["bpm"] or 0) for f in facts])
    dens = ranks([float(f["onsetRate"] or 0) for f in facts])
    return {f["id"]: 0.35 * b + 0.65 * d for f, b, d in zip(facts, bpm, dens, strict=True)}


def _target(shape: str, x: float) -> float | None:
    if shape == "rise":
        return x
    if shape == "wave":  # montée jusqu'aux trois quarts, puis redescente
        return x / 0.75 if x <= 0.75 else 1.0 - (x - 0.75) / 0.25 * 0.5
    return None


def pair_cost(a: dict[str, Any], b: dict[str, Any]) -> float:
    rel = camelot_relation(a["camelot"], b["camelot"])
    check = 0.0 if (a["meterLevel"] == "high" and b["meterLevel"] == "high") else 1.0
    return (
        WEIGHTS["tempo"] * _tempo_cost(tempo_match(a["bpm"], b["bpm"]))
        + WEIGHTS["key"] * KEY_COST[rel]
        + WEIGHTS["check"] * check
    )


def order_tracks(facts: list[dict[str, Any]], options: dict[str, Any]) -> list[dict[str, Any]]:
    by_id = {f["id"]: f for f in facts}
    if options.get("order"):
        return [by_id[i] for i in options["order"] if i in by_id] + [
            f for f in facts if f["id"] not in set(options["order"])
        ]
    shape = str(options["shape"]) if options.get("shape") in SHAPES else "rise"
    inten = _intensities(facts)
    n = len(facts)
    opener, closer = by_id.get(options.get("openerId") or ""), by_id.get(options.get("closerId") or "")
    middle = [f for f in facts if f is not opener and f is not closer]

    def energy_cost(f: dict[str, Any], pos: int) -> float:
        t = _target(shape, pos / max(1, n - 1))
        return 0.0 if t is None else WEIGHTS["energy"] * abs(inten[f["id"]] - t)

    starts = [opener] if opener else middle
    beams: list[tuple[float, list[dict[str, Any]]]] = [(energy_cost(s, 0), [s]) for s in starts]
    beams = sorted(beams, key=lambda b: b[0])[:BEAM_WIDTH]
    slots = n - (1 if closer else 0)
    while beams and len(beams[0][1]) < slots:
        grown: list[tuple[float, list[dict[str, Any]]]] = []
        for cost, seq in beams:
            used = {id(x) for x in seq}
            for f in middle:
                if id(f) in used:
                    continue
                grown.append((cost + pair_cost(seq[-1], f) + energy_cost(f, len(seq)), [*seq, f]))
        grown.sort(key=lambda b: (b[0], [x["id"] for x in b[1]]))
        beams = grown[:BEAM_WIDTH]
    if closer:
        beams = [(c + pair_cost(s[-1], closer), [*s, closer]) if s else (c, [closer]) for c, s in beams] or [
            (0.0, [closer])
        ]
        beams.sort(key=lambda b: b[0])
    return beams[0][1] if beams else []


# ---------------------------------------------------------------- transitions


def _bar_len(f: dict[str, Any]) -> float:
    db = f["downbeats"]
    if len(db) > 1:
        return float(db[-1] - db[0]) / (len(db) - 1)
    return float(f["beatsPerBar"]) * 60.0 / float(f["bpm"]) if f["bpm"] else 2.0


def _section(f: dict[str, Any], role: str) -> dict[str, Any] | None:
    return next((s for s in f["sections"] if s["role"] == role), None)


def _out_bar(a: dict[str, Any], length: int) -> tuple[int, str]:
    """Mesure où commence la sortie de A, et pourquoi."""
    n = len(a["downbeats"])
    outro = _section(a, "outro")
    if outro and outro["startBar"] < n:
        return outro["startBar"], "début de l'outro"
    cands = [b for b in a["phraseBars"] if b <= n - length]
    if cands:
        return max(cands), "dernière limite de phrase avant la fin"
    return max(0, n - 2 * length), f"{2 * length} mesures avant la fin (pas de phrase repérée)"


def _cue(f: dict[str, Any], bar: int | None, time: float, label: str) -> dict[str, Any]:
    return {"bar": bar, "beat": 1 if bar is not None else None, "time": round(time, 4), "label": label}


def plan_transition(a: dict[str, Any], b: dict[str, Any]) -> dict[str, Any]:
    match = tempo_match(a["bpm"], b["bpm"])
    rel = camelot_relation(a["camelot"], b["camelot"])
    warnings: list[str] = []
    checks: list[str] = []
    reasons: list[str] = []
    has_bars = bool(a["downbeats"]) and bool(b["downbeats"])
    for f, who in ((a, "A"), (b, "B")):
        if not f["gridOk"]:
            checks.append(f"grille des temps de {who} irrégulière ou incertaine : ne vous fiez pas à SYNC")
        if f["meterLevel"] != "high":
            checks.append(f"premier temps de {who} incertain : vérifiez que le repère tombe sur le « 1 » de la mesure")
    if rel == "unknown":
        warnings.append("tonalité indéterminée d'un des deux morceaux : écoutez le mélange au casque avant")
    pitch = abs(match["pitchPercent"]) if match else None

    if not has_bars or not a["gridOk"] or not b["gridOk"]:
        technique = "cut"
        reasons.append("grille ou premiers temps non fiables : une coupe nette est la transition la plus sûre")
    elif pitch is None or pitch > PITCH_MAX_BLEND:
        technique = "echo"
        reasons.append(f"écart de tempo trop grand pour superposer les morceaux ({pitch or 0:.1f} % de pitch)")
    elif rel == "clash":
        technique = "echo"
        reasons.append("tonalités qui se heurtent : on évite de superposer les mélodies")
    elif not _section(a, "outro") and a["sections"]:
        technique = "loop"
        reasons.append("A finit sans outro calme : on boucle sa fin pour avoir le temps de mélanger")
    else:
        technique = "blend"
        reasons.append(f"tempos proches ({pitch:.1f} % de pitch) et {KEY_LABELS[rel]}")

    length = BLEND_BARS if technique in {"blend", "loop"} else 4
    if has_bars:
        bar, why = _out_bar(a, length)
        out = _cue(a, bar, a["downbeats"][bar], f"Sortie — {why}")
        inn = _cue(b, 0, b["downbeats"][0], "Entrée — premier temps de B")
    else:
        t = max(0.0, a["duration"] - FALLBACK_TAIL_S)
        out = _cue(a, None, t, f"Sortie — {int(FALLBACK_TAIL_S)} s avant la fin (pas de mesure repérée)")
        start_b = b["downbeats"][0] if b["downbeats"] else (b["firstBeat"] or 0.0)
        inn = _cue(b, 0 if b["downbeats"] else None, start_b, "Entrée — début de B")
    if technique in {"blend", "loop"}:
        reasons.append(f"sortie de A : {out['label'].split('— ')[-1]}")

    name, difficulty = TECHNIQUES[technique]
    card: dict[str, Any] = {
        "fromId": a["id"],
        "toId": b["id"],
        "technique": technique,
        "techniqueLabel": name,
        "difficulty": difficulty,
        "lengthBars": length,
        "outCue": out,
        "inCue": inn,
        "pitch": match and {**match, "label": _pitch_label(match, b)},
        "keyRelation": rel,
        "keyLabel": KEY_LABELS[rel],
        "reasons": reasons,
        "warnings": warnings,
        "needsCheck": bool(checks),
        "checkReasons": checks,
        "steps": _steps(technique, length, match, b),
    }
    if technique == "loop":
        card["loopBeats"] = LOOP_BEATS
    card["playUntilA"] = round(_play_until(a, out, technique, length), 4)
    return card


def _pitch_label(m: dict[str, float], b: dict[str, Any]) -> str:
    sign = "+" if m["pitchPercent"] >= 0 else ""
    extra = {2.0: " (B joué en double tempo)", 0.5: " (B joué à moitié tempo)"}.get(m["factor"], "")
    return f"B à {m['targetBpm']:.1f} BPM : pitch {sign}{m['pitchPercent']:.1f} %{extra}"


def _play_until(a: dict[str, Any], out: dict[str, Any], technique: str, length: int) -> float:
    dur, t = float(a["duration"]), float(out["time"])
    if technique in {"blend", "loop"} and out["bar"] is not None:
        return min(dur, t + length * _bar_len(a))
    if out["bar"] is not None:
        return min(dur, t + 2 * _bar_len(a))
    return min(dur, t + 8.0)


def _steps(technique: str, length: int, match: dict[str, float] | None, b: dict[str, Any]) -> list[str]:
    sync = "Chargez B, appuyez sur BEAT SYNC de B (ou réglez le pitch : {}). ".format(
        _pitch_label(match, b) if match else "tempo inconnu"
    )
    cue = "Placez B sur le hot cue A « Entrée » (PAD MODE HOT CUE, pad 1). "
    if technique == "blend":
        half = length // 2
        return [
            sync + cue + "Sur B : EQ LOW à fond à gauche (basses coupées), volume à zéro.",
            "Au hot cue B « Sortie » de A (sur le 1 de la mesure) : lancez B (PLAY) et montez son volume en 4 mesures.",
            f"Mesure {half + 1} : échangez les basses — EQ LOW de A à gauche, EQ LOW de B au centre, en même temps.",
            f"Mesure {length - 3} à {length} : baissez le volume de A (ou crossfader vers B) jusqu'à zéro.",
            "Remettez les EQ de A au centre pour le morceau suivant.",
        ]
    if technique == "loop":
        return [
            sync + cue,
            f"Au hot cue B « Sortie » de A : appuyez sur 4 BEAT LOOP de A — A tourne en boucle de {LOOP_BEATS} temps.",
            "Sur le 1 suivant : lancez B, EQ LOW de B à gauche, montez son volume en 4 mesures.",
            f"Mesure {length // 2 + 1} : échangez les basses (EQ LOW de A à gauche, de B au centre).",
            f"Mesure {length} : coupez A (volume à zéro), puis désactivez la boucle (EXIT).",
        ]
    if technique == "echo":
        return [
            cue + "Le pitch de B reste à 0 (pas de SYNC : les tempos sont trop éloignés ou les tonalités se heurtent).",
            "Sur A : BEAT FX → ECHO, 1/2 temps (ou 1 temps), canal de A, niveau à mi-course.",
            "Une mesure avant le hot cue B « Sortie » de A : activez ECHO (bouton BEAT FX ON).",
            "Sur le 1 du hot cue B « Sortie » : coupez le volume de A et lancez B en même temps ; "
            "l'écho de A s'éteint seul.",
            "Désactivez ECHO.",
        ]
    return [
        cue + "Mettez A et B au casque pour repérer le 1 de la mesure si les repères sont « à vérifier ».",
        "Au hot cue B « Sortie » de A : basculez d'un coup le crossfader (ou les volumes) de A vers B en lançant B.",
        "Option : tournez doucement le filtre CFX de A vers la gauche sur la mesure qui précède pour adoucir.",
    ]


# ---------------------------------------------------------------- set complet


def build_set(facts: list[dict[str, Any]], options: dict[str, Any]) -> dict[str, Any]:
    usable = [f for f in facts if f["bpm"]]
    excluded = [
        {"id": f["id"], "name": f["name"], "reason": "analyse incomplète : tempo indéterminé"}
        for f in facts
        if not f["bpm"]
    ]
    ordered = order_tracks(usable, options) if usable else []
    transitions = [plan_transition(a, b) for a, b in itertools.pairwise(ordered)]
    tracks = []
    total = 0.0
    for i, f in enumerate(ordered):
        play_from = (
            transitions[i - 1]["inCue"]["time"]
            if i > 0
            else (f["downbeats"][0] if f["downbeats"] else (f["firstBeat"] or 0.0))
        )
        play_until = transitions[i]["playUntilA"] if i < len(transitions) else f["duration"]
        cues = [{"name": "Entrée", "time": round(play_from, 4), "hot": 0}]
        if i < len(transitions):
            out = transitions[i]["outCue"]
            cues.append({"name": "Sortie", "time": out["time"], "hot": 1})
            if transitions[i]["technique"] == "loop":
                cues.append(
                    {
                        "name": "Boucle de sortie",
                        "time": out["time"],
                        "end": round(out["time"] + LOOP_BEATS * 60.0 / f["bpm"], 4),
                        "loop": True,
                    }
                )
        overlap = transitions[i]["playUntilA"] - transitions[i]["outCue"]["time"] if i < len(transitions) else 0.0
        total += max(0.0, play_until - play_from) - max(0.0, overlap)
        tracks.append(
            {
                "id": f["id"],
                "name": f["name"],
                "position": i + 1,
                "bpm": f["bpm"],
                "camelot": f["camelot"],
                "keyName": f["keyName"],
                "meterLevel": f["meterLevel"],
                "gridOk": f["gridOk"],
                "downbeats0": f["downbeats"][0] if f["downbeats"] else None,
                "playFrom": round(play_from, 4),
                "playUntil": round(play_until, 4),
                "cues": cues,
            }
        )
    return {
        "tracks": tracks,
        "transitions": transitions,
        "excluded": excluded,
        "durationSeconds": round(total, 1),
        "needsCheckCount": sum(1 for t in transitions if t["needsCheck"]),
        "options": {k: v for k, v in options.items() if k in {"shape", "openerId", "closerId", "order"}},
    }
