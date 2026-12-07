"""Export XML de bibliothèque rekordbox (import manuel par le DJ : rien n'est écrit dans la base rekordbox).

Format : `DJ_PLAYLISTS` > `COLLECTION` (morceaux, grille `TEMPO`, repères `POSITION_MARK`) et `PLAYLISTS`
(une playlist ordonnée). `POSITION_MARK` : `Num` = -1 repère mémoire, 0.. = hot cue A, B… ; `Type` 0 = repère,
4 = boucle. Le chemin `Location` est reconstitué à partir du dossier de musique indiqué par le DJ et du nom de
fichier d'origine (format Windows `file://localhost/C:/…`).
"""

from __future__ import annotations

import xml.etree.ElementTree as ET
from typing import Any
from urllib.parse import quote

HOT_COLORS = [(40, 226, 20), (230, 40, 40)]  # vert = entrée, rouge = sortie
KINDS = {"mp3": "MP3 File", "wav": "WAV File", "flac": "FLAC File", "m4a": "M4A File", "aiff": "AIFF File"}


def location(folder: str, filename: str) -> str:
    base = folder.replace("\\", "/").rstrip("/")
    path = f"{base}/{filename}" if base else filename
    return "file://localhost/" + quote(path.lstrip("/"), safe="/:")


def to_xml(built: dict[str, Any], facts: list[dict[str, Any]], music_folder: str, playlist_name: str) -> str:
    by_id = {f["id"]: f for f in facts}
    root = ET.Element("DJ_PLAYLISTS", Version="1.0.0")
    ET.SubElement(root, "PRODUCT", Name="SONAR", Version="1.0", Company="SONAR")
    coll = ET.SubElement(root, "COLLECTION", Entries=str(len(built["tracks"])))
    keys: list[str] = []
    for i, t in enumerate(built["tracks"], start=1):
        f = by_id[t["id"]]
        tid = str(i)
        keys.append(tid)
        ext = f["name"].rsplit(".", 1)[-1].lower() if "." in f["name"] else ""
        comment = " · ".join(x for x in (f"Camelot {f['camelot']}" if f["camelot"] else "", "SONAR") if x)
        el = ET.SubElement(
            coll,
            "TRACK",
            TrackID=tid,
            Name=f["name"].rsplit(".", 1)[0],
            Kind=KINDS.get(ext, "Audio File"),
            TotalTime=str(round(f["duration"])),
            AverageBpm=f"{f['bpm']:.2f}",
            Tonality=f["keyName"] or "",
            Comments=comment,
            Location=location(music_folder, f["name"]),
        )
        start = f["downbeats"][0] if f["downbeats"] else f["firstBeat"]
        if f["bpm"] and start is not None:
            ET.SubElement(
                el, "TEMPO", Inizio=f"{start:.3f}", Bpm=f"{f['bpm']:.2f}", Metro=f"{f['beatsPerBar']}/4", Battito="1"
            )
        for cue in t["cues"]:
            if cue.get("loop"):
                ET.SubElement(
                    el,
                    "POSITION_MARK",
                    Name=cue["name"],
                    Type="4",
                    Start=f"{cue['time']:.3f}",
                    End=f"{cue['end']:.3f}",
                    Num="-1",
                )
                continue
            ET.SubElement(el, "POSITION_MARK", Name=cue["name"], Type="0", Start=f"{cue['time']:.3f}", Num="-1")
            hot = cue.get("hot")
            if hot is not None:
                r, g, b = HOT_COLORS[hot % len(HOT_COLORS)]
                ET.SubElement(
                    el,
                    "POSITION_MARK",
                    Name=cue["name"],
                    Type="0",
                    Start=f"{cue['time']:.3f}",
                    Num=str(hot),
                    Red=str(r),
                    Green=str(g),
                    Blue=str(b),
                )
    playlists = ET.SubElement(root, "PLAYLISTS")
    node = ET.SubElement(playlists, "NODE", Type="0", Name="ROOT", Count="1")
    pl = ET.SubElement(node, "NODE", Name=playlist_name, Type="1", KeyType="0", Entries=str(len(keys)))
    for k in keys:
        ET.SubElement(pl, "TRACK", Key=k)
    ET.indent(root)
    return '<?xml version="1.0" encoding="UTF-8"?>\n' + ET.tostring(root, encoding="unicode")
