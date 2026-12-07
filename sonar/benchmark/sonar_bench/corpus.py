"""Corpus de référence : sélection reproductible, téléchargement, découpe et vérités terrain.

Trois sources, toutes sous licence Creative Commons et annotées par des humains (ou par métronome) :

- **GuitarSet** (Xi et al., ISMIR 2018), CC BY 4.0, zenodo.org/records/3371780. Guitare acoustique,
  5 styles, tempo du métronome, temps du métronome, tonalité de la grille d'accords.
- **Freesound Loop Dataset** (Ramires et al., ISMIR 2020), annotations CC BY 4.0,
  zenodo.org/records/3967852. Boucles de production (hip-hop, électro…). Chaque son garde la licence
  de son auteur sur Freesound : seuls CC0 et CC BY 3.0 sont retenus (pas de NC, pas de Sampling+).
- **ASAP** (Foscarin et al., ISMIR 2020), annotations CC BY-NC-SA 4.0, sur audio **MAESTRO v3**
  (Hawthorne et al., ICLR 2019), CC BY-NC-SA 4.0. Piano classique joué (rubato). Sous-ensemble
  **non commercial** : évaluation interne uniquement, jamais redistribué.

Rien n'est copié dans Git : l'audio et les annotations complètes sont téléchargés dans le cache
(`SONAR_BENCH_DATA`, par défaut `~/.cache/sonar-benchmark`). Seul le manifeste (sélection, licences,
résumés des références) est versionné.

Règle : une référence inconnue reste `null`. Aucune valeur n'est jamais complétée par le moteur SONAR.
"""

from __future__ import annotations

import ast
import csv
import hashlib
import io
import json
import os
import random
import re
import urllib.request
import zipfile
from collections.abc import Iterable
from pathlib import Path
from typing import Any

import numpy as np
import soundfile as sf

SEED = 2026
ROOT = Path(__file__).resolve().parents[1]
MANIFEST = ROOT / "manifest.json"

GUITARSET_RECORD = "https://zenodo.org/records/3371780/files"
FSLD_RECORD = "https://zenodo.org/records/3967852/files"
MAESTRO_ZIP = "https://storage.googleapis.com/magentadata/datasets/maestro/v3.0.0/maestro-v3.0.0.zip"
ASAP_RAW = "https://raw.githubusercontent.com/fosfrancesco/asap-dataset/{rev}"
# Révision figée du dépôt ASAP (annotations) : la sélection ne bouge pas si le dépôt évolue.
ASAP_REV = "afc815c75c42e83a79c03feb6da8a35e77d4c6b8"

LICENSES = {
    "CC-BY-4.0": "https://creativecommons.org/licenses/by/4.0/",
    "CC-BY-3.0": "https://creativecommons.org/licenses/by/3.0/",
    "CC0-1.0": "https://creativecommons.org/publicdomain/zero/1.0/",
    "CC-BY-NC-SA-4.0": "https://creativecommons.org/licenses/by-nc-sa/4.0/",
}

PITCH = {"C": 0, "D": 2, "E": 4, "F": 5, "G": 7, "A": 9, "B": 11}


def data_dir() -> Path:
    return Path(os.environ.get("SONAR_BENCH_DATA", Path.home() / ".cache" / "sonar-benchmark"))


def parse_key(name: str) -> int:
    """'Eb' / 'f#' / 'C#' → classe de hauteur."""
    n = name.strip()
    pc = PITCH[n[0].upper()]
    for ch in n[1:]:
        pc += {"#": 1, "b": -1}.get(ch, 0)
    return pc % 12


def sha256(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def download(url: str, dest: Path) -> Path:
    if dest.exists():
        return dest
    dest.parent.mkdir(parents=True, exist_ok=True)
    tmp = dest.with_suffix(dest.suffix + ".part")
    with urllib.request.urlopen(url, timeout=120) as r, open(tmp, "wb") as f:
        while chunk := r.read(1 << 20):
            f.write(chunk)
    tmp.rename(dest)
    return dest


def zip_member(url: str, member: str, dest: Path) -> Path:
    """Extrait un seul fichier d'une archive distante par requêtes HTTP Range (pas d'archive complète)."""
    if dest.exists():
        return dest
    dest.parent.mkdir(parents=True, exist_ok=True)
    data = _remote(url).read(member)
    tmp = dest.with_suffix(dest.suffix + ".part")
    tmp.write_bytes(data)
    tmp.rename(dest)
    return dest


_REMOTES: dict[str, Any] = {}


def _remote(url: str) -> Any:
    """Archive distante ouverte une seule fois (le répertoire central n'est lu qu'une fois)."""
    if url not in _REMOTES:
        from remotezip import RemoteZip  # dépendance du benchmark uniquement

        _REMOTES[url] = RemoteZip(url)
    return _REMOTES[url]


def local_zip(url: str, name: str) -> zipfile.ZipFile:
    return zipfile.ZipFile(download(url, data_dir() / "cache" / name))


# --------------------------------------------------------------------------------------------------
# GuitarSet
# --------------------------------------------------------------------------------------------------

GS_STYLES = {
    "BN": ("bossa-nova", "acoustique"),
    "Funk": ("funk", "funk"),
    "Jazz": ("jazz", "jazz"),
    "Rock": ("rock", "rock"),
    "SS": ("singer-songwriter", "pop-acoustique"),
}
GS_NAME = re.compile(r"^(\d\d)_([A-Za-z]+)(\d)-(\d+)-([A-G][b#]?)_(comp|solo)$")


def _gs_annotations() -> zipfile.ZipFile:
    return local_zip(f"{GUITARSET_RECORD}/annotation.zip", "guitarset-annotation.zip")


def _gs_reference(z: zipfile.ZipFile, title: str) -> dict[str, Any]:
    jams = json.loads(z.read(f"{title}.jams"))
    by_ns: dict[str, list[Any]] = {}
    for a in jams["annotations"]:
        by_ns.setdefault(a["namespace"], []).append(a["data"])
    tempo = by_ns["tempo"][0][0]["value"]
    beats = [round(float(b["time"]), 6) for b in by_ns["beat_position"][0]]
    tonic_s, mode = by_ns["key_mode"][0][0]["value"].split(":")
    return {
        "duration": float(jams["file_metadata"]["duration"]),
        "tempo": float(tempo),
        "beats": beats,
        "key": {"tonic": parse_key(tonic_s), "mode": mode},
    }


def gs_downbeats(jams: dict[str, Any]) -> tuple[list[float], int | None]:
    """Premiers temps annotés (`beat_position.position == 1`) et nombre de temps par mesure (`num_beats`)."""
    data = next(a["data"] for a in jams["annotations"] if a["namespace"] == "beat_position")
    downbeats = [round(float(b["time"]), 6) for b in data if int(b["value"]["position"]) == 1]
    nums = {int(b["value"]["num_beats"]) for b in data}
    return downbeats, (nums.pop() if len(nums) == 1 else None)


def select_guitarset() -> list[dict[str, Any]]:
    """5 styles × joueurs 00–04 ; joueurs 00–01 = dev, 02–04 = test ; solo pour les joueurs 01 et 04."""
    z = _gs_annotations()
    titles = sorted(n[:-5] for n in z.namelist() if n.endswith(".jams"))
    rng = random.Random(SEED)
    items = []
    for style, (genre, family) in GS_STYLES.items():
        for player in range(5):
            part = "solo" if player in (1, 4) else "comp"
            pool = [t for t in titles if t.startswith(f"{player:02d}_{style}") and t.endswith(part)]
            title = rng.choice(pool)
            m = GS_NAME.match(title)
            assert m, title
            ref = _gs_reference(z, title)
            harmonic = True  # solo = ligne mélodique : contenu tonal, mais peu d'accords
            items.append(
                {
                    "id": f"gs-{title}",
                    "dataset": "guitarset",
                    "split": "dev" if player < 2 else "test",
                    "family": family,
                    "genre": genre,
                    "content": "guitare acoustique seule, " + ("accompagnement en accords" if harmonic else "solo"),
                    "source": {
                        "archive": f"{GUITARSET_RECORD}/audio_mono-mic.zip",
                        "member": f"{title}_mic.wav",
                        "offset": 0.0,
                        "duration": None,
                        "page": "https://zenodo.org/records/3371780",
                    },
                    "license": {
                        "id": "CC-BY-4.0",
                        "url": LICENSES["CC-BY-4.0"],
                        "attribution": "GuitarSet — Q. Xi, R. Bittner, J. Pauwels, X. Ye, J. P. Bello (ISMIR 2018)",
                        "redistribution": "autorisée avec attribution (non utilisée : rien n'est redistribué)",
                    },
                    "reference": {
                        "tempo": {
                            "bpm": ref["tempo"],
                            "method": "tempo du métronome imposé au musicien (annotation `tempo` de GuitarSet)",
                            "constant": True,
                        },
                        "beats": {
                            "available": True,
                            "count": len(ref["beats"]),
                            "method": "grille du métronome (annotation `beat_position`) : temps réguliers depuis t = 0",
                            "limits": "grille théorique du clic, pas les attaques jouées ; le premier temps peut "
                            "précéder la première note (décompte)",
                        },
                        "key": {
                            **ref["key"],
                            "kind": "full",
                            "method": "tonalité de la grille d'accords composée pour l'enregistrement (`key_mode`)",
                            "limits": None if part == "comp" else "solo monodique : peu de contenu harmonique",
                        },
                    },
                    "harmonic": harmonic,
                    "tags": [part],
                }
            )
    return items


# --------------------------------------------------------------------------------------------------
# Freesound Loop Dataset
# --------------------------------------------------------------------------------------------------

FSLD_BUCKETS = [  # (genre FSLD, famille SONAR, nombre)
    ("hip hop", "hip-hop", 5),
    ("house / techno", "electro", 4),
    ("bass music", "electro", 3),
    ("other dance music", "electro", 3),
    ("cinematic", "cinematique", 3),
    ("live sounds", "live", 3),
    ("global", "musiques-du-monde", 2),
]
FSLD_LICENSES = {
    "http://creativecommons.org/licenses/by/3.0/": "CC-BY-3.0",
    "http://creativecommons.org/publicdomain/zero/1.0/": "CC0-1.0",
}
FSLD_MIN_DURATION = 6.0


def select_fsld() -> list[dict[str, Any]]:
    """Boucles annotées par deux annotateurs d'accord sur le BPM (accord sur la tonalité = référence de tonalité).

    Critères : non écartée, `defined_tempo` et `well_cut` pour les deux, licence CC0 / CC BY 3.0, au plus
    une boucle par auteur Freesound, durée ≥ 6 s. Ordre tiré au sort (graine fixe). Split : par auteur.
    """
    ann_zip = local_zip(f"{FSLD_RECORD}/annotations.zip", "fsld-annotations.zip")
    by_sound: dict[int, list[dict[str, Any]]] = {}
    for n in sorted(ann_zip.namelist()):
        if n.endswith(".json") and "sound-" in n:
            sid = int(n.rsplit("sound-", 1)[1][:-5])
            by_sound.setdefault(sid, []).append(json.loads(ann_zip.read(n)))
    meta_path = zip_member(f"{FSLD_RECORD}/FSL10K.zip", "metadata.json", data_dir() / "cache" / "fsld-metadata.json")
    metadata = json.loads(meta_path.read_text())
    names = _remote(f"{FSLD_RECORD}/FSL10K.zip").namelist()
    members = {
        int(n.split("/")[-1].split("_")[0]): n for n in names if n.startswith("audio/wav/") and n.endswith(".wav")
    }

    eligible: list[tuple[int, list[dict[str, Any]], dict[str, Any]]] = []
    for sid, anns in sorted(by_sound.items()):
        if len(anns) < 2 or sid not in members or str(sid) not in metadata:
            continue
        a, b = anns[0], anns[1]
        meta = metadata[str(sid)]
        if meta["license"] not in FSLD_LICENSES:
            continue
        if any(x.get("discard") for x in (a, b)):
            continue
        if not (a.get("defined_tempo") and b.get("defined_tempo") and a.get("well_cut") and b.get("well_cut")):
            continue
        if not a.get("bpm") or str(a["bpm"]).strip() != str(b.get("bpm")).strip():
            continue
        eligible.append((sid, [a, b], meta))

    rng = random.Random(SEED)
    rng.shuffle(eligible)
    used_users: set[str] = set()
    items: list[dict[str, Any]] = []
    for genre, family, count in FSLD_BUCKETS:
        taken = 0
        for sid, (a, b), meta in eligible:
            if taken >= count:
                break
            if meta["username"] in used_users:
                continue
            shared = set(a.get("genres") or []) & set(b.get("genres") or [])
            if genre not in shared:
                continue
            member = members[sid]
            path = zip_member(f"{FSLD_RECORD}/FSL10K.zip", member, data_dir() / "cache" / "fsld" / f"{sid}.wav")
            try:
                info = sf.info(str(path))
            except Exception:
                continue
            if info.duration < FSLD_MIN_DURATION:
                continue
            used_users.add(meta["username"])
            taken += 1
            items.append(_fsld_item(sid, a, b, meta, member, genre, family, info.duration))
    return items


def _fsld_item(
    sid: int,
    a: dict[str, Any],
    b: dict[str, Any],
    meta: dict[str, Any],
    member: str,
    genre: str,
    family: str,
    dur: float,
) -> dict[str, Any]:
    key_a = ((a.get("key") or "").strip(), (a.get("mode") or "").strip())
    key_b = ((b.get("key") or "").strip(), (b.get("mode") or "").strip())
    inst_a = {k for k, v in (a.get("instrumentation") or {}).items() if v}
    inst_b = {k for k, v in (b.get("instrumentation") or {}).items() if v}
    inst = inst_a & inst_b
    tonal = {"chords", "melody", "bass", "vocal"}
    # Non harmonique seulement si les deux annotateurs ne citent que percussions / effets.
    harmonic: bool | None = True if inst & tonal else (False if inst and not (inst_a | inst_b) & tonal else None)
    key: dict[str, Any]
    if key_a == key_b and key_a[0] and key_a[1] in ("maj", "min"):
        key = {
            "tonic": parse_key(key_a[0]),
            "mode": "major" if key_a[1] == "maj" else "minor",
            "kind": "full",
            "method": "deux annotateurs FSLD indépendants, tonalité et mode identiques",
            "limits": None,
        }
    else:
        key = {
            "tonic": None,
            "mode": None,
            "kind": "unknown",
            "method": "annotateurs en désaccord ou tonalité non renseignée",
            "limits": "tonalité inconnue : non évaluée",
        }
    lic = FSLD_LICENSES[meta["license"]]
    # Split par auteur (hash stable) : un même producteur n'est jamais dans dev et test.
    split = "dev" if int(sha256(meta["username"].encode())[:8], 16) % 5 < 2 else "test"
    return {
        "id": f"fsld-{sid}",
        "dataset": "fsld",
        "split": split,
        "family": family,
        "genre": genre,
        "content": "boucle de production : " + (", ".join(sorted(inst)) or "instrumentation non renseignée"),
        "source": {
            "archive": f"{FSLD_RECORD}/FSL10K.zip",
            "member": member,
            "offset": 0.0,
            "duration": None,
            "page": f"https://freesound.org/s/{sid}/",
        },
        "license": {
            "id": lic,
            "url": LICENSES[lic],
            "attribution": f"« {meta['name']} » par {meta['username']} (freesound.org/s/{sid}), via le Freesound Loop "
            "Dataset — A. Ramires et al. (ISMIR 2020)",
            "redistribution": "autorisée par la licence du son (non utilisée : rien n'est redistribué)",
        },
        "reference": {
            "tempo": {
                "bpm": float(a["bpm"]),
                "method": "BPM saisi par deux annotateurs FSLD indépendants, identique",
                "constant": True,
            },
            "beats": {
                "available": False,
                "count": 0,
                "method": None,
                "limits": "pas d'annotation de temps dans FSLD : grille non évaluée",
            },
            "key": key,
        },
        "harmonic": harmonic,
        "tags": sorted(inst),
        "_duration": round(dur, 3),
    }


# --------------------------------------------------------------------------------------------------
# ASAP + MAESTRO (classique, non commercial)
# --------------------------------------------------------------------------------------------------

# Tonalité principale de l'œuvre (catalogue). Vérifiée contre l'armure annotée par ASAP en début d'extrait.
ASAP_PIECES = [
    ("Bach", "Prelude_bwv_846", (0, "major"), "dev"),
    ("Beethoven", "Piano_Sonatas_23-1", (5, "minor"), "dev"),
    ("Chopin", "Etudes_op_10_12", (0, "minor"), "dev"),
    ("Debussy", "Pour_le_Piano_1", (9, "minor"), "dev"),
    ("Bach", "Fugue_bwv_857", (5, "minor"), "test"),
    ("Bach", "Prelude_bwv_864", (9, "major"), "test"),
    ("Bach", "Fugue_bwv_865", (9, "minor"), "test"),
    ("Beethoven", "Piano_Sonatas_21-1", (0, "major"), "test"),
    ("Beethoven", "Piano_Sonatas_12-1", (8, "major"), "test"),
    ("Chopin", "Etudes_op_25_1", (8, "major"), "test"),
    ("Schubert", "Impromptu_op.90_D.899_1", (0, "minor"), "test"),
]
ASAP_EXCERPT_S = 45.0
# Tonique majeure de l'armure (nombre d'altérations) : 0 → Do, −4 → La♭, 3 → La…
SIG_MAJOR = {n: (7 * n) % 12 for n in range(-7, 8)}


def _asap_files() -> tuple[list[dict[str, str]], dict[str, Any]]:
    base = ASAP_RAW.format(rev=ASAP_REV)
    meta_p = download(f"{base}/metadata.csv", data_dir() / "cache" / "asap-metadata.csv")
    ann_p = download(f"{base}/asap_annotations.json", data_dir() / "cache" / "asap_annotations.json")
    rows = list(csv.DictReader(io.StringIO(meta_p.read_text())))
    return rows, json.loads(ann_p.read_text())


def select_asap() -> list[dict[str, Any]]:
    rows, ann = _asap_files()
    items = []
    for composer, title, (tonic, mode), split in ASAP_PIECES:
        row = next(
            r for r in rows if r["composer"] == composer and r["title"] == title and r["maestro_audio_performance"]
        )
        a = ann[row["midi_performance"]]
        offset = float(row["start"]) if row["start"] else 0.0
        beats = [float(b) for b in _literal(a["performance_beats"]) if float(b) <= ASAP_EXCERPT_S]
        sigs = {float(t): v for t, v in _literal(a["perf_key_signatures"]).items()}
        first_sig = sigs[min(sigs)][1]
        sig_major = SIG_MAJOR[first_sig]
        rel_minor = (sig_major + 9) % 12
        consistent = (mode == "major" and tonic == sig_major) or (mode == "minor" and tonic == rel_minor)
        assert consistent, (title, tonic, mode, first_sig)
        changes_in_excerpt = [t for t in sigs if 0 < t <= ASAP_EXCERPT_S and t != min(sigs)]
        ibi = np.diff(beats)
        member = row["maestro_audio_performance"].replace("{maestro}", "maestro-v3.0.0")
        items.append(
            {
                "id": f"asap-{composer}-{title}".replace(".", "_"),
                "dataset": "asap-maestro",
                "split": split,
                "family": "classique",
                "genre": f"piano classique ({composer})",
                "content": "piano solo, interprétation humaine (rubato), enregistrement de concours",
                "source": {
                    "archive": MAESTRO_ZIP,
                    "member": member,
                    "offset": round(offset, 6),
                    "duration": ASAP_EXCERPT_S,
                    "page": "https://magenta.tensorflow.org/datasets/maestro",
                    "annotations": f"https://github.com/fosfrancesco/asap-dataset ({row['performance_annotations']})",
                },
                "license": {
                    "id": "CC-BY-NC-SA-4.0",
                    "url": LICENSES["CC-BY-NC-SA-4.0"],
                    "attribution": "Audio MAESTRO v3 — C. Hawthorne et al. (ICLR 2019) ; annotations ASAP — "
                    "F. Foscarin et al. (ISMIR 2020)",
                    "redistribution": "NON COMMERCIAL, partage à l'identique : usage d'évaluation interne uniquement",
                },
                "reference": {
                    "tempo": {
                        "bpm": round(60.0 / float(np.median(ibi)), 2),
                        "method": "dérivé des temps annotés : 60 / médiane des intervalles (niveau métrique de la "
                        "partition)",
                        "limits": "interprétation rubato : tempo variable ; le niveau métrique noté (ex. 12/8 "
                        "annoté en 4 temps) peut différer du niveau perçu",
                        "constant": False,
                    },
                    "beats": {
                        "available": True,
                        "count": len(beats),
                        "method": "temps de la partition alignés sur l'interprétation (ASAP, alignement "
                        "partition-interprétation vérifié manuellement)",
                        "limits": "niveau métrique de la notation",
                    },
                    "key": {
                        "tonic": tonic,
                        "mode": mode,
                        "kind": "full",
                        "method": "tonalité principale de l'œuvre (catalogue), cohérente avec l'armure "
                        "annotée par ASAP",
                        "limits": "tonalité de l'œuvre, pas de l'extrait : modulations possibles"
                        + (" (changement d'armure dans l'extrait)" if changes_in_excerpt else ""),
                    },
                },
                "harmonic": True,
                "tags": ["rubato", "pulsation-souple"],
                "_beats": beats,
            }
        )
    return items


def _literal(v: Any) -> Any:
    return ast.literal_eval(v) if isinstance(v, str) else v


# --------------------------------------------------------------------------------------------------
# Construction : manifeste + audio + références
# --------------------------------------------------------------------------------------------------


def _write_excerpt(raw: Path, offset: float, duration: float | None, dest: Path) -> dict[str, Any]:
    with sf.SoundFile(str(raw)) as f:
        sr = f.samplerate
        f.seek(round(offset * sr))
        frames = -1 if duration is None else round(duration * sr)
        y = f.read(frames, dtype="int16", always_2d=True)
        channels = f.channels
    dest.parent.mkdir(parents=True, exist_ok=True)
    buf = io.BytesIO()
    sf.write(buf, y, sr, format="WAV", subtype="PCM_16")
    data = buf.getvalue()
    dest.write_bytes(data)
    return {"sampleRate": sr, "channels": channels, "duration": round(len(y) / sr, 3), "sha256": sha256(data)}


def materialize(item: dict[str, Any], keep_raw: bool = False) -> dict[str, Any]:
    """Télécharge la source d'un élément, écrit l'extrait et ses références complètes dans le cache."""
    src = item["source"]
    root = data_dir()
    wav, ref_path = root / "audio" / f"{item['id']}.wav", root / "refs" / f"{item['id']}.json"
    if wav.exists() and ref_path.exists() and item.get("audio", {}).get("sha256") in (None, sha256(wav.read_bytes())):
        with sf.SoundFile(str(wav)) as f:
            return {
                "sampleRate": f.samplerate,
                "channels": f.channels,
                "duration": round(f.frames / f.samplerate, 3),
                "sha256": sha256(wav.read_bytes()),
            }
    raw = root / "cache" / item["dataset"] / Path(src["member"]).name
    if item["dataset"] == "fsld":
        raw = root / "cache" / "fsld" / f"{item['id'].split('-', 1)[1]}.wav"
    zip_member(src["archive"], src["member"], raw)
    audio = _write_excerpt(raw, src["offset"], src["duration"], root / "audio" / f"{item['id']}.wav")
    if item["dataset"] == "asap-maestro" and not keep_raw:
        raw.unlink(missing_ok=True)  # fichiers MAESTRO volumineux : seul l'extrait est conservé
    beats: list[float] = []
    if item["dataset"] == "guitarset":
        beats = _gs_reference(_gs_annotations(), item["id"][3:])["beats"]
    elif item["dataset"] == "asap-maestro":
        beats = item.get("_beats") or _asap_beats(item)
    ref = {"id": item["id"], "beats": beats, "reference": item["reference"]}
    (root / "refs").mkdir(parents=True, exist_ok=True)
    (root / "refs" / f"{item['id']}.json").write_text(json.dumps(ref))
    return audio


def _asap_beats(item: dict[str, Any]) -> list[float]:
    rows, ann = _asap_files()
    composer, title = next((c, t) for c, t, _, _ in ASAP_PIECES if f"asap-{c}-{t}".replace(".", "_") == item["id"])
    row = next(r for r in rows if r["composer"] == composer and r["title"] == title and r["maestro_audio_performance"])
    return [float(b) for b in _literal(ann[row["midi_performance"]]["performance_beats"]) if float(b) <= ASAP_EXCERPT_S]


def select(include_noncommercial: bool = True) -> list[dict[str, Any]]:
    items = select_guitarset() + select_fsld()
    if include_noncommercial:
        items += select_asap()
    return items


def build_manifest(items: Iterable[dict[str, Any]]) -> dict[str, Any]:
    out = []
    for it in items:
        audio = materialize(it)
        clean = {k: v for k, v in it.items() if not k.startswith("_")}
        clean["audio"] = audio
        out.append(clean)
    manifest = {
        "name": "sonar-musical-benchmark",
        "version": 1,
        "seed": SEED,
        "note": "Références issues des annotations des datasets uniquement ; `null` = inconnu. Audio non versionné.",
        "items": out,
    }
    MANIFEST.write_text(json.dumps(manifest, ensure_ascii=False, indent=1) + "\n")
    return manifest


def load_manifest() -> dict[str, Any]:
    return json.loads(MANIFEST.read_text())  # type: ignore[no-any-return]


def fetch(manifest: dict[str, Any], only: set[str] | None = None, verify: bool = True) -> list[str]:
    """Recrée l'audio et les références depuis le manifeste. Renvoie les éléments dont l'empreinte diffère."""
    mismatched = []
    for it in manifest["items"]:
        if only and it["dataset"] not in only:
            continue
        wav = data_dir() / "audio" / f"{it['id']}.wav"
        ref = data_dir() / "refs" / f"{it['id']}.json"
        if wav.exists() and ref.exists() and sha256(wav.read_bytes()) == it["audio"]["sha256"]:
            continue
        audio = materialize(it)
        if verify and audio["sha256"] != it["audio"]["sha256"]:
            mismatched.append(it["id"])
    return mismatched


# --------------------------------------------------------------------------------------------------
# Références de premiers temps (moteur 1.2.0) : tirées des annotations, jamais de SONAR
# --------------------------------------------------------------------------------------------------

DOWNBEAT_REFS = ROOT / "downbeat_refs.json"


def asap_downbeats(annotation: dict[str, Any], excerpt_s: float) -> tuple[list[float], int | None, int]:
    """Premiers temps ASAP de l'extrait, temps par mesure (médiane annotée) et changements de signature."""
    types = sorted(((float(t), v) for t, v in _literal(annotation["performance_beats_type"]).items()))
    inside = [(t, v) for t, v in types if t <= excerpt_s]
    downbeats = [t for t, v in inside if v == "db"]
    counts, n = [], None
    for _t, v in inside:
        if v == "db":
            if n is not None:
                counts.append(n)
            n = 1
        elif n is not None:
            n += 1
    bpb = int(np.median(counts)) if counts else None
    sigs = sorted(float(t) for t in _literal(annotation["perf_time_signatures"]))
    changes = sum(1 for t in sigs[1:] if t <= excerpt_s)
    return downbeats, bpb, changes


def downbeat_reference(item: dict[str, Any]) -> dict[str, Any] | None:
    """Référence complète (avec les temps) pour un élément, ou None si le dataset n'annote pas les mesures."""
    if item["dataset"] == "guitarset":
        jams = json.loads(_gs_annotations().read(f"{item['id'][3:]}.jams"))
        downbeats, bpb = gs_downbeats(jams)
        return {
            "downbeats": downbeats,
            "beatsPerBar": bpb,
            "meterChanges": 0,
            "method": "annotation GuitarSet `beat_position` (position = 1), grille du métronome imposé",
            "limits": "toutes les pièces GuitarSet sont en 4/4",
        }
    if item["dataset"] == "asap-maestro":
        rows, ann = _asap_files()
        composer, title = next(
            (c, t) for c, t, _, _ in ASAP_PIECES if f"asap-{c}-{t}".replace(".", "_") == item["id"]
        )
        row = next(
            r for r in rows if r["composer"] == composer and r["title"] == title and r["maestro_audio_performance"]
        )
        downbeats, bpb, changes = asap_downbeats(ann[row["midi_performance"]], ASAP_EXCERPT_S)
        return {
            "downbeats": downbeats,
            "beatsPerBar": bpb,
            "meterChanges": changes,
            "method": "ASAP `performance_beats_type` (db) ; temps par mesure = médiane des temps annotés entre deux "
            "premiers temps",
            "limits": "niveau métrique de la partition (ex. 6/8 noté en 2 ou 6 temps selon l'annotation)",
        }
    return None


def write_downbeat_refs(manifest: dict[str, Any]) -> dict[str, Any]:
    """Écrit refs/{id}.downbeats.json (cache) et downbeat_refs.json (versionné, sans les temps)."""
    summary: dict[str, Any] = {}
    (data_dir() / "refs").mkdir(parents=True, exist_ok=True)
    for item in manifest["items"]:
        ref = downbeat_reference(item)
        if ref is None:
            summary[item["id"]] = {"available": False}
            continue
        (data_dir() / "refs" / f"{item['id']}.downbeats.json").write_text(json.dumps(ref))
        summary[item["id"]] = {
            "available": True,
            "beatsPerBar": ref["beatsPerBar"],
            "count": len(ref["downbeats"]),
            "meterChanges": ref["meterChanges"],
            "method": ref["method"],
            "limits": ref["limits"],
        }
    DOWNBEAT_REFS.write_text(json.dumps(summary, ensure_ascii=False, indent=1) + "\n")
    return summary
