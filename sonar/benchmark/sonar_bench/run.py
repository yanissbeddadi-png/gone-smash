"""Exécution du moteur sur le corpus et calcul des métriques → results/<label>.json et .md."""

from __future__ import annotations

import json
import os
import platform
import subprocess
import tempfile
import time
from collections.abc import Iterable
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path
from typing import Any

from . import corpus, metrics, report

RESULTS = corpus.ROOT / "results"


def prepare(src: Path, dest: Path) -> None:
    """Dérivé d'analyse identique à l'étape `prepare` du pipeline (app/audio.py)."""
    subprocess.run(
        [
            "ffmpeg",
            "-nostdin",
            "-hide_banner",
            "-loglevel",
            "error",
            "-y",
            "-i",
            str(src),
            "-map",
            "0:a:0",
            "-ac",
            "1",
            "-ar",
            "22050",
            "-c:a",
            "pcm_s16le",
            "-f",
            "wav",
            str(dest),
        ],
        check=True,
    )


def predict(item: dict[str, Any]) -> dict[str, Any]:
    from app.analysis import engine  # importé dans le processus (backend choisi par --backend)

    src = corpus.data_dir() / "audio" / f"{item['id']}.wav"
    with tempfile.TemporaryDirectory() as d:
        wav = Path(d) / "analysis.wav"
        prepare(src, wav)
        t0 = time.perf_counter()
        doc = engine.analyze_file(str(wav))
        elapsed = time.perf_counter() - t0
    t, b, k, mt = doc["tempo"], doc["beats"], doc["key"], doc.get("meter") or {}
    key = k.get("key") if k.get("status") == "completed" else None
    return {
        "elapsed": round(elapsed, 3),
        "status": doc["status"],
        "tempo": {
            "status": t.get("status"),
            "reason": t.get("reason"),
            "bpm": t.get("bpm"),
            "source": t.get("bpmSource"),
            "confidence": (t.get("confidence") or {}).get("level"),
            "score": (t.get("confidence") or {}).get("score"),
            "ambiguous": t.get("ambiguous"),
            "alternatives": [a["bpm"] for a in t.get("alternatives") or []],
            "stability": (t.get("stability") or {}).get("class"),
            "segments": len(t.get("segments") or []),
            "candidates": t.get("candidates") or [],
        },
        "beats": {"status": b.get("status"), "reason": b.get("reason"), "times": b.get("times") or []},
        "key": {
            "status": k.get("status"),
            "reason": k.get("reason"),
            "tonic": key["tonic"] if key else None,
            "mode": key["mode"] if key else None,
            "confidence": (k.get("confidence") or {}).get("level"),
            "score": (k.get("confidence") or {}).get("score"),
            "agreement": (k.get("stability") or {}).get("agreement"),
            "candidates": [f"{c['tonicName']} {c['mode']} {c['correlation']}" for c in (k.get("candidates") or [])[:3]],
            "alternatives": [f"{a['tonicName']} {a['mode']}" for a in k.get("alternatives") or []],
        },
        "meter": {
            "status": mt.get("status"),
            "reason": mt.get("reason"),
            "beatsPerBar": mt.get("beatsPerBar"),
            "downbeats": mt.get("downbeats") or [],
            "confidence": mt.get("confidence"),
            "phaseChanges": len(mt.get("phaseChanges") or []),
            "uncertainZones": len(mt.get("uncertainZones") or []),
        },
        "engine": doc["engine"]["version"],
    }


def evaluate(item: dict[str, Any], pred: dict[str, Any]) -> dict[str, Any]:
    ref_full = json.loads((corpus.data_dir() / "refs" / f"{item['id']}.json").read_text())
    ref = item["reference"]
    t, b, k = pred["tempo"], pred["beats"], pred["key"]
    est_key = (k["tonic"], k["mode"]) if k["tonic"] is not None else None
    beats_eval = metrics.beats_item(ref_full["beats"], b["times"] if b["status"] == "completed" else None)
    db_path = corpus.data_dir() / "refs" / f"{item['id']}.downbeats.json"
    downbeat = None
    if db_path.exists() and "meter" in pred:
        db = json.loads(db_path.read_text())
        downbeat = metrics.downbeat_item(
            db["downbeats"], db["beatsPerBar"], pred["meter"], (beats_eval or {}).get("f")
        )
    return {
        "tempo": metrics.tempo_item(
            ref["tempo"]["bpm"], t["bpm"] if t["status"] == "completed" else None, t["alternatives"]
        ),
        "beats": beats_eval,
        "downbeat": downbeat,
        "key": metrics.key_item(ref["key"], est_key, k["status"], k["reason"]),
        # Faux positif de tonalité : réponse affirmée sur un contenu que les annotateurs jugent non harmonique.
        "keyOnNonHarmonic": item.get("harmonic") is False and est_key is not None,
        # Faux changement de tempo : plusieurs segments annoncés sur un extrait à tempo constant (métronome, boucle).
        "falseTempoChange": bool(ref["tempo"].get("constant")) and t["status"] == "completed" and t["segments"] > 1,
    }


def _one(item: dict[str, Any]) -> dict[str, Any]:
    pred = predict(item)
    ev = evaluate(item, pred)
    pred["beats"] = {**pred["beats"], "count": len(pred["beats"]["times"])}
    pred["beats"].pop("times")
    if "meter" in pred:
        pred["meter"] = {**pred["meter"], "downbeats": len(pred["meter"]["downbeats"])}
    return {
        "id": item["id"],
        "dataset": item["dataset"],
        "split": item["split"],
        "family": item["family"],
        "harmonic": item.get("harmonic"),
        "constantTempo": bool(item["reference"]["tempo"].get("constant")),
        "duration": item["audio"]["duration"],
        "prediction": pred,
        "metrics": ev,
    }


def summarize(rows: Iterable[dict[str, Any]]) -> dict[str, Any]:
    rows = list(rows)
    non_h = [r for r in rows if r["harmonic"] is False]
    return {
        "n": len(rows),
        "tempo": metrics.tempo_summary([r["metrics"]["tempo"] for r in rows]),
        "beats": metrics.beats_summary([r["metrics"]["beats"] for r in rows]),
        "key": metrics.key_summary([r["metrics"]["key"] for r in rows]),
        "downbeat": metrics.downbeat_summary([r["metrics"].get("downbeat") for r in rows]),
        "keyFalsePositives": {
            "nonHarmonicItems": len(non_h),
            "answered": sum(1 for r in non_h if r["metrics"]["keyOnNonHarmonic"]),
        },
        "tempoChangeFalsePositives": {
            "constantItems": sum(1 for r in rows if r["constantTempo"]),
            "flagged": sum(1 for r in rows if r["metrics"]["falseTempoChange"]),
        },
    }


def by_confidence(rows: list[dict[str, Any]]) -> dict[str, Any]:
    """Justesse par niveau de confiance affiché : vérifie que « élevée » est réellement plus fiable."""
    out: dict[str, Any] = {"tempo": {}, "key": {}}
    for r in rows:
        t, k, p = r["metrics"]["tempo"], r["metrics"]["key"], r["prediction"]
        if t and t["answered"]:
            d = out["tempo"].setdefault(p["tempo"]["confidence"], {"n": 0, "acc1": 0, "acc2": 0})
            d["n"] += 1
            d["acc1"] += int(t["acc1"])
            d["acc2"] += int(t["acc2"])
        if k and k["answered"]:
            d = out["key"].setdefault(p["key"]["confidence"], {"n": 0, "exact": 0, "mirex": 0.0})
            d["n"] += 1
            d["exact"] += int(k["category"] == "exact")
            d["mirex"] = round(d["mirex"] + k["score"], 2)
    return out


def group(rows: list[dict[str, Any]], field: str) -> dict[str, Any]:
    out: dict[str, list[dict[str, Any]]] = {}
    for r in rows:
        out.setdefault(r[field], []).append(r)
    return {k: summarize(v) for k, v in sorted(out.items())}


def _plain(o: Any) -> Any:
    """Types numpy → types JSON natifs."""
    if hasattr(o, "item"):
        return o.item()
    raise TypeError(type(o).__name__)


def _git_rev(path: str) -> str:
    try:
        return subprocess.run(
            ["git", "-C", path, "rev-parse", "--short", "HEAD"], capture_output=True, text=True, check=True
        ).stdout.strip()
    except Exception:
        return "unknown"


def run(label: str, split: str = "all", only: set[str] | None = None, jobs: int = 1) -> Path:
    manifest = corpus.load_manifest()
    items = [
        it for it in manifest["items"] if (split == "all" or it["split"] == split) and (not only or it["id"] in only)
    ]
    missing = [it["id"] for it in items if not (corpus.data_dir() / "audio" / f"{it['id']}.wav").exists()]
    if missing:
        raise SystemExit(f"Audio absent ({len(missing)}) : lancer `python -m sonar_bench fetch`.")
    t0 = time.perf_counter()
    if jobs > 1:
        with ProcessPoolExecutor(jobs) as ex:
            rows = list(ex.map(_one, items))
    else:
        rows = [_one(it) for it in items]
    from app.analysis import engine

    backend = str(Path(engine.__file__).resolve().parents[2])
    result = {
        "label": label,
        "engine": {
            "name": engine.ENGINE_NAME,
            "version": engine.ENGINE_VERSION,
            "gitRev": _git_rev(backend),
            "info": engine.engine_info(),
        },
        "createdAt": time.strftime("%Y-%m-%dT%H:%M:%S%z"),
        "platform": {
            "python": platform.python_version(),
            "machine": platform.machine(),
            "cpus": os.cpu_count(),
            "jobs": jobs,
        },
        "wallSeconds": round(time.perf_counter() - t0, 1),
        "split": split,
        "summary": {
            "all": summarize(rows),
            "bySplit": group(rows, "split"),
            "byFamily": group(rows, "family"),
            "byDataset": group(rows, "dataset"),
            "byConfidence": by_confidence(rows),
        },
        "items": rows,
    }
    RESULTS.mkdir(exist_ok=True)
    out = RESULTS / f"{label}.json"
    out.write_text(json.dumps(result, ensure_ascii=False, indent=1, default=_plain) + "\n")
    (RESULTS / f"{label}.md").write_text(report.markdown(result))
    return out
