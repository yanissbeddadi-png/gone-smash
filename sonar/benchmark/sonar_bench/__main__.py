"""Benchmark du moteur musical SONAR.

    python -m sonar_bench select            # (mainteneur) reconstruit manifest.json depuis les datasets
    python -m sonar_bench fetch [--no-nc]   # télécharge l'audio et les références listés dans le manifeste
    python -m sonar_bench run --label v1    # analyse + métriques → results/<label>.json et .md
    python -m sonar_bench compare A.json B.json [--split test]

Indépendant du pipeline de production : appelle directement `app.analysis.engine.analyze_file`
sur un dérivé identique à celui de l'étape `prepare` (ffmpeg, mono, 22 050 Hz, PCM 16 bits).
"""

from __future__ import annotations

import argparse
import sys
from pathlib import Path


def main(argv: list[str] | None = None) -> int:
    p = argparse.ArgumentParser(prog="sonar_bench")
    sub = p.add_subparsers(dest="cmd", required=True)
    s = sub.add_parser("select")
    s.add_argument("--no-nc", action="store_true", help="exclure le sous-ensemble non commercial (ASAP/MAESTRO)")
    f = sub.add_parser("fetch")
    f.add_argument("--no-nc", action="store_true")
    sub.add_parser("refs", help="références de premiers temps tirées des annotations (GuitarSet, ASAP)")
    r = sub.add_parser("run")
    r.add_argument("--label", required=True)
    r.add_argument(
        "--backend",
        default=str(Path(__file__).resolve().parents[2] / "backend"),
        help="dossier backend contenant app/analysis (permet d'évaluer une autre version)",
    )
    r.add_argument("--split", choices=["dev", "test", "all"], default="all")
    r.add_argument("--only", nargs="*", help="identifiants à analyser")
    r.add_argument("--jobs", type=int, default=1)
    c = sub.add_parser("compare")
    c.add_argument("before")
    c.add_argument("after")
    c.add_argument("--split", choices=["dev", "test", "all"], default="all")
    c.add_argument("--out")
    a = p.parse_args(argv)

    if a.cmd == "select":
        from . import corpus

        m = corpus.build_manifest(corpus.select(include_noncommercial=not a.no_nc))
        print(f"{len(m['items'])} éléments → {corpus.MANIFEST}")
    elif a.cmd == "fetch":
        from . import corpus

        bad = corpus.fetch(corpus.load_manifest(), only={"guitarset", "fsld"} if a.no_nc else None)
        print("Empreintes différentes : " + ", ".join(bad) if bad else "Corpus prêt : " + str(corpus.data_dir()))
        return 1 if bad else 0
    elif a.cmd == "refs":
        from . import corpus

        s = corpus.write_downbeat_refs(corpus.load_manifest())
        print(f"{sum(1 for v in s.values() if v['available'])} / {len(s)} extraits annotés → {corpus.DOWNBEAT_REFS}")
    elif a.cmd == "run":
        sys.path.insert(0, a.backend)
        from . import run

        out = run.run(a.label, split=a.split, only=set(a.only) if a.only else None, jobs=a.jobs)
        print(out)
    elif a.cmd == "compare":
        from . import compare

        text = compare.compare(Path(a.before), Path(a.after), split=a.split)
        if a.out:
            Path(a.out).write_text(text)
        print(text)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
