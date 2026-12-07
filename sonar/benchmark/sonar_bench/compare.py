"""Comparaison de deux résultats (avant / après) sur le même manifeste."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

from . import report
from .run import group, summarize


def _load(p: Path, split: str) -> tuple[dict[str, Any], list[dict[str, Any]]]:
    r = json.loads(p.read_text())
    rows = [it for it in r["items"] if split == "all" or it["split"] == split]
    return r, rows


METRICS = [
    ("Tempo — couverture", "tempo", "coverage", True),
    ("Tempo — Acc1 (tous)", "tempo", "acc1", True),
    ("Tempo — Acc2 (tous)", "tempo", "acc2", True),
    ("Tempo — Acc1 (réponses)", "tempo", "acc1Answered", True),
    ("Tempo — réf. ∈ {tempo, alternatives}", "tempo", "acc1OrAlternative", True),
    ("Tempo — erreur médiane (BPM)", "tempo", "medianAbsError", False),
    ("Beats — F ±70 ms", "beats", "f", False),
    ("Beats — CMLt", "beats", "cmlt", False),
    ("Beats — AMLt", "beats", "amlt", False),
    ("Tonalité — couverture", "key", "coverage", True),
    ("Tonalité — MIREX (tous)", "key", "mirexAll", False),
    ("Tonalité — MIREX (réponses)", "key", "mirexAnswered", False),
    ("Tonalité — exacte (tous)", "key", "exactAll", True),
    ("Premier temps — couverture", "downbeat", "coverage", True),
    ("Premier temps — F ±70 ms (réponses)", "downbeat", "fAnswered", False),
    ("Premier temps — F ±70 ms (tous, refus = 0)", "downbeat", "fAll", False),
    ("Premier temps — F si grille juste (beats F ≥ 0,8)", "downbeat", "fAnsweredBeatsOk", False),
    ("Signature — exacte (réponses)", "downbeat", "meterAccuracy", True),
]


def _fmt(v: Any, is_pct: bool) -> str:
    return report.pct(v) if is_pct else report.num(v)


def compare(before: Path, after: Path, split: str = "all") -> str:
    a, ra = _load(before, split)
    b, rb = _load(after, split)
    ids_a, ids_b = {it["id"] for it in ra}, {it["id"] for it in rb}
    common = ids_a & ids_b
    ra = [it for it in ra if it["id"] in common]
    rb = [it for it in rb if it["id"] in common]
    sa, sb = summarize(ra), summarize(rb)
    lines = [
        f"# Comparaison {a['label']} → {b['label']} (split `{split}`, {len(common)} extraits communs)",
        "",
        f"Avant : moteur {a['engine']['version']} (git {a['engine']['gitRev']}). Après : moteur "
        f"{b['engine']['version']} (git {b['engine']['gitRev']}).",
        "",
        "| Métrique | Avant | Après |",
        "|---|---|---|",
    ]
    for name, sec, key, is_pct in METRICS:
        lines.append(
            f"| {name} | {_fmt(sa.get(sec, {}).get(key), is_pct)} | {_fmt(sb.get(sec, {}).get(key), is_pct)} |"
        )
    for name, sec in (
        ("Faux changements de tempo", "tempoChangeFalsePositives"),
        ("Tonalité affirmée sur contenu non harmonique", "keyFalsePositives"),
    ):
        fa, fb = sa[sec], sb[sec]
        tot = fa.get("constantItems", fa.get("nonHarmonicItems"))
        lines.append(
            f"| {name} | {fa.get('flagged', fa.get('answered'))} / {tot} | "
            f"{fb.get('flagged', fb.get('answered'))} / {tot} |"
        )
    lines += [
        "",
        "## Par famille (après)",
        "",
        *report.summary_rows(group(rb, "family")),
        "",
        "## Changements par extrait",
        "",
    ]
    by_b = {it["id"]: it for it in rb}
    changed = []
    for it in ra:
        o, n = it["metrics"], by_b[it["id"]]["metrics"]
        diffs = []
        for sec, f in (("tempo", "category"), ("beats", "category"), ("key", "category")):
            x, y = (o[sec] or {}).get(f), (n[sec] or {}).get(f)
            if x != y:
                diffs.append(f"{sec} {x} → {y}")
        fo, fn = (o["beats"] or {}).get("f"), (n["beats"] or {}).get("f")
        if fo is not None and fn is not None and abs(fo - fn) >= 0.1:
            diffs.append(f"F {fo:.2f} → {fn:.2f}")
        if diffs:
            changed.append(f"- `{it['id']}` ({it['split']}) : " + " ; ".join(diffs))
    lines += changed or ["Aucun changement de catégorie."]
    return "\n".join(lines) + "\n"
