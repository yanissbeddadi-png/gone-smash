"""Résumé Markdown d'un résultat de benchmark."""

from __future__ import annotations

from typing import Any

TEMPO_CATS = {
    "correct": "correct",
    "half": "moitié",
    "double": "double",
    "third": "tiers",
    "triple": "triple",
    "other": "autre",
    "unavailable": "indisponible",
}
BEAT_CATS = {
    "correct": "correct (F ≥ 0,7)",
    "metrical-double": "niveau ×2",
    "metrical-half": "niveau ×½",
    "metrical-triple": "niveau ×3",
    "metrical-third": "niveau ×⅓",
    "phase-offbeat": "contretemps (phase)",
    "constant-offset": "décalage constant",
    "drift-or-local-errors": "dérive / erreurs locales",
    "wrong-period": "période fausse",
    "unavailable": "indisponible",
}
KEY_CATS = {
    "exact": "exacte",
    "fifth-above": "quinte sup.",
    "fifth-below": "quinte inf.",
    "relative": "relative",
    "parallel": "homonyme",
    "other": "autre",
    "undetermined": "indéterminée",
    "failed": "échec",
}


def pct(v: float | None) -> str:
    return "—" if v is None else f"{v * 100:.0f} %"


def num(v: float | None, d: int = 2) -> str:
    return "—" if v is None else f"{v:.{d}f}"


def cats(c: dict[str, int], names: dict[str, str]) -> str:
    return ", ".join(f"{names.get(k, k)} {v}" for k, v in sorted(c.items(), key=lambda kv: -kv[1]))


def summary_rows(groups: dict[str, Any]) -> list[str]:
    lines = [
        "| Groupe | n | Tempo n | Couv. | Acc1 | Acc2 | Acc1 (réponses) | Beats n | F ±70 ms | AMLt | Tonalité n | "
        "Couv. | MIREX (tous) | MIREX (réponses) |",
        "|---|---|---|---|---|---|---|---|---|---|---|---|---|---|",
    ]
    for name, s in groups.items():
        t, b, k = s["tempo"], s["beats"], s["key"]
        lines.append(
            f"| {name} | {s['n']} | {t.get('n', 0)} | {pct(t.get('coverage'))} | {pct(t.get('acc1'))} | "
            f"{pct(t.get('acc2'))} | {pct(t.get('acc1Answered'))} | {b.get('n', 0)} | {num(b.get('f'))} | "
            f"{num(b.get('amlt'))} | {k.get('n', 0)} | {pct(k.get('coverage'))} | {num(k.get('mirexAll'))} | "
            f"{num(k.get('mirexAnswered'))} |"
        )
    return lines


def downbeat_lines(d: dict[str, Any]) -> list[str]:
    """Section « Premier temps et mesure » (moteur ≥ 1.2.0) ; vide pour un résultat plus ancien."""
    if not d.get("nAnnotated"):
        return []
    levels = ", ".join(f"{lvl} : n = {v['n']}, F {num(v['f'])}" for lvl, v in d.get("byLevel", {}).items()) or "—"
    reasons = ", ".join(f"{k} {v}" for k, v in d.get("unavailableReasons", {}).items()) or "aucun"
    return [
        "## Premier temps et mesure",
        "",
        f"- {d['nAnnotated']} extraits annotés (GuitarSet, ASAP), {d['nAnswered']} réponses (couverture "
        f"{pct(d.get('coverage'))}), tolérance ±{d['tolerance'] * 1000:.0f} ms, sans rognage du début.",
        f"- F des premiers temps : {num(d.get('fAnswered'))} sur les réponses, {num(d.get('fAll'))} sur tous "
        f"(refus = 0) ; {num(d.get('fAnsweredBeatsOk'))} quand la grille des temps est juste "
        f"(F beats ≥ 0,8, n = {d.get('nBeatsOk')}).",
        f"- Signature exacte (réponses) : {pct(d.get('meterAccuracy'))}.",
        f"- Par niveau de confiance affiché : {levels}.",
        f"- Refus : {reasons}.",
        "",
    ]


def markdown(r: dict[str, Any]) -> str:
    s = r["summary"]
    a = s["all"]
    t, b, k = a["tempo"], a["beats"], a["key"]
    out = [
        f"# Benchmark musical — {r['label']}",
        "",
        f"Moteur `{r['engine']['name']}` {r['engine']['version']} (git {r['engine']['gitRev']}), {r['createdAt']}, "
        f"split `{r['split']}`, {a['n']} extraits, {r['wallSeconds']} s ({r['platform']['jobs']} processus).",
        "",
        "Scores heuristiques du moteur : non calibrés, ce ne sont pas des probabilités. Résultats valables pour "
        "ce corpus seulement (voir docs/MUSICAL_BENCHMARK.md, « Limites »).",
        "",
        "## Synthèse",
        "",
        f"- **Tempo** ({t.get('n')} réf.) : couverture {pct(t.get('coverage'))}, Acc1 {pct(t.get('acc1'))}, "
        f"Acc2 {pct(t.get('acc2'))} ; sur les réponses : Acc1 {pct(t.get('acc1Answered'))}, Acc2 "
        f"{pct(t.get('acc2Answered'))} ; erreur médiane {num(t.get('medianAbsError'))} BPM "
        f"({pct(t.get('medianRelError'))}) ; référence = tempo retenu ou alternative signalée : "
        f"{pct(t.get('acc1OrAlternative'))}. Tolérance 2 % / 8 % : "
        f"{pct(t.get('acc1Tol2'))} / {pct(t.get('acc1Tol8'))}.",
        f"  Catégories : {cats(t.get('categories', {}), TEMPO_CATS)}.",
        f"- **Beats** ({b.get('n')} réf.) : F {num(b.get('f'))} "
        f"(P {num(b.get('precision'))}, R {num(b.get('recall'))}), "
        f"Cemgil {num(b.get('cemgil'))}, CMLt {num(b.get('cmlt'))}, AMLt {num(b.get('amlt'))}, P-score "
        f"{num(b.get('pScore'))}. F selon la tolérance : "
        + ", ".join(f"±{float(x) * 1000:.0f} ms {num(v)}" for x, v in (b.get("fByTolerance") or {}).items())
        + f". Décalage médian absolu {num(b.get('medianAbsOffsetMs'), 1)} ms.",
        f"  Catégories : {cats(b.get('categories', {}), BEAT_CATS)}.",
        f"- **Tonalité** ({k.get('n')} réf.) : couverture {pct(k.get('coverage'))}, MIREX {num(k.get('mirexAll'))} sur "
        f"tous (indéterminé = 0), {num(k.get('mirexAnswered'))} sur les réponses ; exacte {pct(k.get('exactAll'))} "
        f"/ {pct(k.get('exactAnswered'))}.",
        f"  Catégories : {cats(k.get('categories', {}), KEY_CATS)}.",
        f"- Tonalité affirmée sur contenu non harmonique : {a['keyFalsePositives']['answered']} / "
        f"{a['keyFalsePositives']['nonHarmonicItems']}.",
        f"- Faux changements de tempo (plusieurs segments sur un extrait à tempo constant) : "
        f"{a['tempoChangeFalsePositives']['flagged']} / {a['tempoChangeFalsePositives']['constantItems']}.",
        "",
        *downbeat_lines(a.get("downbeat") or {}),
        "## Justesse par niveau de confiance affiché",
        "",
        "| Analyse | Niveau | n | Acc1 / exacte | Acc2 / MIREX moyen |",
        "|---|---|---|---|---|",
        *[
            f"| tempo | {lvl} | {d['n']} | {pct(d['acc1'] / d['n'])} | {pct(d['acc2'] / d['n'])} |"
            for lvl, d in sorted(s.get("byConfidence", {}).get("tempo", {}).items())
        ],
        *[
            f"| tonalité | {lvl} | {d['n']} | {pct(d['exact'] / d['n'])} | {num(d['mirex'] / d['n'])} |"
            for lvl, d in sorted(s.get("byConfidence", {}).get("key", {}).items())
        ],
        "",
        "## Par split",
        "",
        *summary_rows(s["bySplit"]),
        "",
        "## Par famille",
        "",
        *summary_rows(s["byFamily"]),
        "",
        "## Par dataset",
        "",
        *summary_rows(s["byDataset"]),
        "",
        "## Détail",
        "",
        "| Extrait | Split | Famille | Réf. BPM | SONAR BPM | Conf. | Cat. tempo | F beats | Cat. beats | Réf. ton. | "
        "SONAR ton. | Cat. ton. | Temps (s) |",
        "|---|---|---|---|---|---|---|---|---|---|---|---|---|",
    ]
    for it in r["items"]:
        m, p = it["metrics"], it["prediction"]
        tm, bm, km = m["tempo"] or {}, m["beats"] or {}, m["key"] or {}
        est_bpm = num(p["tempo"]["bpm"], 1) if p["tempo"]["status"] == "completed" else p["tempo"]["reason"]
        est_key = km.get("est") or (p["key"]["reason"] if km else "—")
        out.append(
            f"| {it['id']} | {it['split']} | {it['family']} | {num(tm.get('ref'), 1)} | {est_bpm} | "
            f"{p['tempo']['confidence'] or '—'} | {TEMPO_CATS.get(tm.get('category', ''), '—')} | "
            f"{num(bm.get('f')) if bm else '—'} | {BEAT_CATS.get(bm.get('category', ''), '—')} | "
            f"{km.get('ref', '—')} | {est_key} | {KEY_CATS.get(km.get('category', ''), '—')} | {p['elapsed']} |"
        )
    return "\n".join(out) + "\n"
