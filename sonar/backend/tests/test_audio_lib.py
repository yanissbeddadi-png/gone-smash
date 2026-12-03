"""Fonctions audio pures : nettoyage des noms, signatures binaires, ffprobe."""

from __future__ import annotations

from pathlib import Path

import pytest

from app import audio


@pytest.mark.parametrize(
    ("raw", "expected"),
    [
        ("Mon titre.wav", "Mon titre.wav"),
        ("../../etc/passwd.mp3", "passwd.mp3"),
        ("C:\\Users\\x\\son.flac", "son.flac"),
        ("a\x00b\x1f.wav", "ab.wav"),
        ("<script>.wav", "_script_.wav"),
        ("", "audio"),
        ("...", "audio"),
    ],
)
def test_sanitize_filename(raw: str, expected: str) -> None:
    assert audio.sanitize_filename(raw) == expected


def test_sanitize_long_name_keeps_extension() -> None:
    out = audio.sanitize_filename("x" * 500 + ".flac")
    assert len(out) <= 200 and out.endswith(".flac")


def test_sniff_real_files(audio_dir: Path) -> None:
    assert audio.sniff_format(audio_dir / "tone.wav") == "wav"
    assert audio.sniff_format(audio_dir / "tone.mp3") == "mp3"
    assert audio.sniff_format(audio_dir / "tone.flac") == "flac"
    assert audio.sniff_format(audio_dir / "tone.ogg") is None
    assert audio.sniff_format(audio_dir / "notes.wav") is None


def test_sniff_mp3_without_id3(tmp_path: Path) -> None:
    f = tmp_path / "frame.mp3"
    f.write_bytes(bytes([0xFF, 0xFB, 0x90, 0x64]) + b"\x00" * 100)
    assert audio.sniff_format(f) == "mp3"
    g = tmp_path / "garbage.mp3"
    g.write_bytes(b"\x00\x01" + bytes([0xFF, 0xFB, 0x90, 0x64]) + b"\x00" * 100)
    assert audio.sniff_format(g) is None


def test_probe_and_mismatch(audio_dir: Path) -> None:
    r = audio.probe(str(audio_dir / "tone.mp3"))
    assert r.codec == "mp3" and r.channels == 2 and r.tags["artist"] == "SONAR"
    audio.check_probe_matches("mp3", r)
    with pytest.raises(audio.AudioError) as e:
        audio.check_probe_matches("flac", r)
    assert e.value.code == "FORMAT_MISMATCH"
    with pytest.raises(audio.AudioError) as e:
        audio.probe(str(audio_dir / "notes.wav"))
    assert e.value.code == "INVALID_AUDIO"
