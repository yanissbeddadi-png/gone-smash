"""Constructeur de sets DJ (app/sets) : compatibilité, ordre, fiches de transition, export rekordbox."""

from __future__ import annotations

import xml.etree.ElementTree as ET
from typing import Any

import pytest

from app.sets import builder, rekordbox


def track(
    tid: str,
    bpm: float | None = 124.0,
    camelot: str | None = "8A",
    bars: int = 128,
    level: str | None = "high",
    onset_rate: float = 4.0,
    outro_bars: int = 16,
    intro_bars: int = 16,
    grid_ok: bool = True,
    first: float = 0.5,
) -> dict[str, Any]:
    """Faits d'un morceau tels que `builder.facts_from_analysis` les produit."""
    bar = 4 * 60 / bpm if bpm else 2.0
    downbeats = [round(first + k * bar, 4) for k in range(bars)] if level else []
    sections = []
    if level and bars >= intro_bars + outro_bars + 8:
        sections = [
            {"role": "intro", "startBar": 0, "endBar": intro_bars},
            {"role": "main", "startBar": intro_bars, "endBar": bars - outro_bars},
        ]
        if outro_bars:
            sections.append({"role": "outro", "startBar": bars - outro_bars, "endBar": bars})
    return {
        "id": tid,
        "name": f"{tid}.mp3",
        "duration": first + bars * bar + 1.0,
        "bpm": bpm,
        "gridOk": grid_ok,
        "firstBeat": first,
        "camelot": camelot,
        "keyName": "Am" if camelot else None,
        "meterLevel": level,
        "beatsPerBar": 4,
        "downbeats": downbeats,
        "sections": sections,
        "phraseBars": [0, 16, 32, 64, 96, 112] if level else [],
        "onsetRate": onset_rate,
    }


@pytest.mark.parametrize(
    ("a", "b", "rel"),
    [
        ("8A", "8A", "same"),
        ("8A", "9A", "adjacent"),
        ("8A", "7A", "adjacent"),
        ("12A", "1A", "adjacent"),
        ("8A", "8B", "relative"),
        ("8A", "10A", "boost"),
        ("8A", "3B", "clash"),
        (None, "8A", "unknown"),
    ],
)
def test_camelot_relation(a: str | None, b: str | None, rel: str) -> None:
    assert builder.camelot_relation(a, b) == rel


def test_tempo_match_pitch_and_double() -> None:
    m = builder.tempo_match(124.0, 126.0)
    assert m is not None and m["factor"] == 1.0 and m["pitchPercent"] == pytest.approx(-1.59, abs=0.01)
    d = builder.tempo_match(140.0, 70.0)
    assert d is not None and d["factor"] == 2.0 and abs(d["pitchPercent"]) < 0.01
    assert builder.tempo_match(None, 124.0) is None


def test_order_keeps_all_and_respects_opener_closer() -> None:
    facts = [track(f"t{i}", bpm=120 + i, camelot=f"{(i % 12) + 1}A", onset_rate=2 + i) for i in range(8)]
    s = builder.build_set(facts, {"shape": "rise", "openerId": "t5", "closerId": "t2"})
    ids = [t["id"] for t in s["tracks"]]
    assert sorted(ids) == sorted(f["id"] for f in facts)
    assert ids[0] == "t5" and ids[-1] == "t2"
    assert len(s["transitions"]) == len(ids) - 1


def test_order_prefers_harmonic_chain() -> None:
    # Une chaîne 5A-6A-7A-8A mélangée avec un intrus éloigné (2B) : l'intrus ne doit pas couper la chaîne.
    facts = [track("c", camelot="7A"), track("a", camelot="5A"), track("x", camelot="2B"), track("d", camelot="8A")]
    facts.append(track("b", camelot="6A"))
    ids = [t["id"] for t in builder.build_set(facts, {"shape": "free"})["tracks"]]
    chain = [i for i in ids if i != "x"]
    assert chain in (["a", "b", "c", "d"], ["d", "c", "b", "a"]), ids


def test_rise_shape_orders_by_intensity() -> None:
    facts = [track(f"t{i}", onset_rate=r, camelot="8A") for i, r in enumerate([9, 1, 5, 3, 7])]
    ids = [t["id"] for t in builder.build_set(facts, {"shape": "rise"})["tracks"]]
    assert ids == ["t1", "t3", "t2", "t4", "t0"]


def test_fixed_order_kept() -> None:
    facts = [track("a"), track("b", camelot="3B"), track("c")]
    s = builder.build_set(facts, {"order": ["b", "c", "a"]})
    assert [t["id"] for t in s["tracks"]] == ["b", "c", "a"]


def test_blend_when_reliable_close_and_compatible() -> None:
    a, b = track("a", bpm=124), track("b", bpm=125, camelot="9A")
    tr = builder.plan_transition(a, b)
    assert tr["technique"] == "blend" and not tr["needsCheck"]
    assert tr["lengthBars"] == 16
    assert tr["outCue"]["bar"] == 128 - 16 and tr["outCue"]["time"] == a["downbeats"][112]
    assert tr["inCue"]["time"] == b["downbeats"][0]
    assert tr["pitch"]["targetBpm"] == 124.0
    text = " ".join(tr["steps"])
    assert "LOW" in text and "SYNC" in text
    assert tr["difficulty"] in {"facile", "intermédiaire", "avancé"}


def test_echo_when_tempo_too_far() -> None:
    tr = builder.plan_transition(track("a", bpm=124), track("b", bpm=100))
    assert tr["technique"] == "echo"
    assert "ECHO" in " ".join(tr["steps"])


def test_echo_on_key_clash() -> None:
    tr = builder.plan_transition(track("a", camelot="8A"), track("b", camelot="2B"))
    assert tr["technique"] == "echo"


def test_loop_when_a_has_no_outro() -> None:
    tr = builder.plan_transition(track("a", outro_bars=0), track("b"))
    assert tr["technique"] == "loop"
    assert tr["loopBeats"] == 4


def test_uncertain_downbeat_needs_check() -> None:
    tr = builder.plan_transition(track("a", level="medium"), track("b"))
    assert tr["needsCheck"] and any("premier temps" in r for r in tr["checkReasons"])


def test_no_downbeats_falls_back_to_cut_and_check() -> None:
    a = track("a", level=None, grid_ok=False)
    tr = builder.plan_transition(a, track("b"))
    assert tr["technique"] == "cut" and tr["needsCheck"]
    assert 0 < tr["outCue"]["time"] < a["duration"]


def test_unknown_key_warns() -> None:
    tr = builder.plan_transition(track("a", camelot=None), track("b"))
    assert any("tonalité" in w for w in tr["warnings"])


def test_incomplete_tracks_excluded() -> None:
    s = builder.build_set([track("a"), track("b", bpm=None), track("c")], {})
    assert [t["id"] for t in s["tracks"]] == ["a", "c"]
    assert s["excluded"][0]["id"] == "b" and s["excluded"][0]["reason"]


def test_set_duration_and_track_cues() -> None:
    s = builder.build_set([track("a"), track("b")], {"order": ["a", "b"]})
    first, second = s["tracks"]
    assert first["playFrom"] == pytest.approx(first["downbeats0"])
    assert first["playUntil"] > s["transitions"][0]["outCue"]["time"]
    assert s["durationSeconds"] > 0
    assert second["cues"][0]["name"].startswith("Entrée")


def test_facts_from_analysis() -> None:
    tempo = {"status": "completed", "bpm": 124.0, "stability": {"class": "stable"}, "confidence": {"level": "high"}}
    beats = {"status": "completed", "times": [0.5, 0.98, 1.47]}
    key = {"status": "completed", "key": {"tonic": 9, "tonicName": "La", "mode": "minor", "camelot": "8A"}}
    extra = {
        "meter": {"status": "completed", "beatsPerBar": 4, "downbeats": [0.5, 2.44], "confidence": {"level": "high"}},
        "structure": {
            "status": "completed",
            "phrases": {"status": "completed", "boundaries": [{"bar": 16}]},
            "energy": {"status": "completed", "sections": [{"role": "intro", "startBar": 0, "endBar": 16}]},
        },
        "rhythmDensity": {"status": "completed", "onsetsPerSecond": 3.2},
    }
    f = builder.facts_from_analysis("id1", "My Track.mp3", 300.0, tempo, beats, key, extra)
    assert f["bpm"] == 124.0 and f["camelot"] == "8A" and f["keyName"] == "Am"
    assert f["gridOk"] and f["meterLevel"] == "high" and f["downbeats"] == [0.5, 2.44]
    assert f["sections"][0]["role"] == "intro" and f["phraseBars"] == [0, 16] and f["onsetRate"] == 3.2
    weak = builder.facts_from_analysis("id2", "x.wav", 100.0, {"status": "unavailable"}, {"status": "failed"}, {}, {})
    assert weak["bpm"] is None and not weak["gridOk"] and weak["meterLevel"] is None


def test_rekordbox_xml() -> None:
    facts = [track("a"), track("b", camelot="9A")]
    facts[1]["name"] = "Mon morceau #2.mp3"
    s = builder.build_set(facts, {"order": ["a", "b"]})
    xml = rekordbox.to_xml(s, facts, "C:\\Users\\dj\\Music\\", "Set test")
    root = ET.fromstring(xml)
    coll = root.find("COLLECTION")
    assert coll is not None and coll.get("Entries") == "2"
    tracks = coll.findall("TRACK")
    loc = tracks[1].get("Location") or ""
    assert loc == "file://localhost/C:/Users/dj/Music/Mon%20morceau%20%232.mp3"
    tempo = tracks[0].find("TEMPO")
    assert tempo is not None and tempo.get("Bpm") == "124.00" and tempo.get("Battito") == "1"
    assert tempo.get("Inizio") == "0.500"
    marks = tracks[0].findall("POSITION_MARK")
    assert {m.get("Num") for m in marks} >= {"-1", "0", "1"}
    assert all(m.get("Type") in {"0", "4"} for m in marks)
    pl = root.find("PLAYLISTS/NODE/NODE")
    assert pl is not None and pl.get("Name") == "Set test" and pl.get("Entries") == "2"
    keys = [t.get("Key") for t in pl.findall("TRACK")]
    assert keys == [tracks[0].get("TrackID"), tracks[1].get("TrackID")]
    assert tracks[0].get("Tonality") == "Am"
