"""Inspection et mesures techniques audio (fonctions sans état, testées).

- `sanitize_filename` : nom d'origine nettoyé (affichage uniquement, jamais utilisé comme clé).
- `sniff_format` : vérification réelle du format via la signature binaire (pas l'extension ni le MIME).
- `probe` : ffprobe (durée, fréquence, canaux, débit, codec, balises).
- `measure_signal` : décodage en flux via ffmpeg + numpy (crête, RMS, dynamique, corrélation…).
- `measure_loudness` : EBU R128 via le filtre ffmpeg `ebur128` (LUFS intégrés, LRA, true peak).
- `render_analysis_wav` : dérivé mono normalisé en fréquence, destiné aux futurs moteurs.

Aucune de ces fonctions ne produit d'information musicale (BPM, tonalité, genre…).
"""

from __future__ import annotations

import json
import math
import os
import re
import subprocess
import tempfile
import unicodedata
from collections.abc import Callable
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

import numpy as np

AUDIO_FORMATS: dict[str, dict[str, Any]] = {
    "mp3": {"content_type": "audio/mpeg", "ffprobe_names": {"mp3"}, "codecs": {"mp3"}},
    "wav": {"content_type": "audio/wav", "ffprobe_names": {"wav"}, "codecs": None},  # PCM ou autre codec WAV
    "flac": {"content_type": "audio/flac", "ffprobe_names": {"flac"}, "codecs": {"flac"}},
}

ProgressFn = Callable[[float], None]


class AudioError(Exception):
    def __init__(self, code: str, message: str) -> None:
        super().__init__(message)
        self.code = code
        self.message = message


# ---------------------------------------------------------------------------
# Noms de fichiers
# ---------------------------------------------------------------------------

_UNSAFE = re.compile(r"[^\w .()\[\]'&,+-]", re.UNICODE)


def sanitize_filename(name: str | None, max_length: int = 200) -> str:
    """Garde un nom lisible : pas de chemin, pas de caractères de contrôle ni de séparateurs."""
    raw = (name or "").replace("\\", "/").split("/")[-1]
    raw = unicodedata.normalize("NFC", raw)
    raw = "".join(ch for ch in raw if unicodedata.category(ch)[0] != "C")
    raw = _UNSAFE.sub("_", raw).strip(" .")
    raw = re.sub(r"_+", "_", raw)
    if not raw:
        raw = "audio"
    if len(raw) > max_length:
        stem, dot, ext = raw.rpartition(".")
        raw = (stem[: max_length - len(ext) - 1] + "." + ext) if dot and len(ext) <= 8 else raw[:max_length]
    return raw


def extension_of(name: str) -> str:
    _, dot, ext = name.rpartition(".")
    return ext.lower() if dot else ""


# ---------------------------------------------------------------------------
# Signature binaire
# ---------------------------------------------------------------------------


def _id3_size(header: bytes) -> int | None:
    if len(header) < 10 or header[:3] != b"ID3":
        return None
    size_bytes = header[6:10]
    if any(b & 0x80 for b in size_bytes):
        return None
    size = (size_bytes[0] << 21) | (size_bytes[1] << 14) | (size_bytes[2] << 7) | size_bytes[3]
    footer = 10 if header[5] & 0x10 else 0
    return 10 + size + footer


def _is_mpeg_frame(b: bytes) -> bool:
    if len(b) < 4 or b[0] != 0xFF or (b[1] & 0xE0) != 0xE0:
        return False
    version = (b[1] >> 3) & 0x03
    layer = (b[1] >> 1) & 0x03
    bitrate = (b[2] >> 4) & 0x0F
    rate = (b[2] >> 2) & 0x03
    return version != 0x01 and layer != 0x00 and bitrate not in (0x00, 0x0F) and rate != 0x03


def sniff_format(path: str | os.PathLike[str]) -> str | None:
    """Retourne 'wav', 'flac', 'mp3' ou None selon le contenu réel du fichier."""
    with open(path, "rb") as f:
        head = f.read(12)
        if len(head) >= 12 and head[:4] in (b"RIFF", b"RF64") and head[8:12] == b"WAVE":
            return "wav"
        if head[:4] == b"fLaC":
            return "flac"
        offset = 0
        tag = _id3_size(head + f.read(0))
        if tag is not None:
            offset = tag
            f.seek(offset)
            after = f.read(4)
            if after == b"fLaC":
                return "flac"
            # Tolère quelques octets de remplissage après la balise ID3.
            f.seek(offset)
            window = f.read(4096)
        else:
            f.seek(0)
            window = f.read(4096)
        for i in range(0, max(0, len(window) - 3)):
            if window[i] == 0xFF and _is_mpeg_frame(window[i : i + 4]):
                # Confirme sur au moins un en-tête valide ; ffprobe vérifiera la suite du flux.
                return "mp3"
            if tag is None and i > 0:
                break  # sans balise ID3, la trame MPEG doit être au tout début
    return None


# ---------------------------------------------------------------------------
# ffprobe
# ---------------------------------------------------------------------------


@dataclass
class ProbeResult:
    format_name: str
    codec: str | None
    duration: float | None
    sample_rate: int | None
    channels: int | None
    bitrate: int | None
    bits_per_sample: int | None
    tags: dict[str, str] = field(default_factory=dict)

    def as_dict(self) -> dict[str, Any]:
        return {
            "formatName": self.format_name,
            "codec": self.codec,
            "duration": self.duration,
            "sampleRate": self.sample_rate,
            "channels": self.channels,
            "bitrate": self.bitrate,
            "bitsPerSample": self.bits_per_sample,
            "tags": self.tags,
        }


def _int(v: object) -> int | None:
    try:
        return int(str(v))
    except (TypeError, ValueError):
        return None


def _float(v: object) -> float | None:
    try:
        f = float(str(v))
    except (TypeError, ValueError):
        return None
    return f if math.isfinite(f) else None


_TAG_KEYS = {"title", "artist", "album", "date", "genre", "track", "album_artist"}


def probe(path: str, ffprobe: str = "ffprobe", timeout: int = 60) -> ProbeResult:
    try:
        proc = subprocess.run(
            [ffprobe, "-v", "error", "-print_format", "json", "-show_format", "-show_streams", "--", path],
            capture_output=True,
            timeout=timeout,
            check=False,
        )
    except FileNotFoundError as e:
        raise AudioError("FFPROBE_UNAVAILABLE", "ffprobe est introuvable sur le serveur.") from e
    except subprocess.TimeoutExpired as e:
        raise AudioError("PROBE_TIMEOUT", "L'inspection du fichier a dépassé le délai autorisé.") from e
    if proc.returncode != 0:
        raise AudioError("INVALID_AUDIO", "Le fichier n'a pas pu être lu comme un fichier audio valide.")
    try:
        data = json.loads(proc.stdout or b"{}")
    except json.JSONDecodeError as e:
        raise AudioError("INVALID_AUDIO", "Réponse ffprobe illisible.") from e
    streams = [s for s in data.get("streams", []) if s.get("codec_type") == "audio"]
    if not streams:
        raise AudioError("INVALID_AUDIO", "Aucun flux audio détecté dans le fichier.")
    st = streams[0]
    fmt = data.get("format", {})
    raw_tags = {**(fmt.get("tags") or {}), **(st.get("tags") or {})}
    tags = {k.lower(): str(v)[:200] for k, v in raw_tags.items() if k.lower() in _TAG_KEYS}
    bits = _int(st.get("bits_per_raw_sample")) or _int(st.get("bits_per_sample")) or None
    return ProbeResult(
        format_name=str(fmt.get("format_name", "")),
        codec=st.get("codec_name"),
        duration=_float(st.get("duration")) or _float(fmt.get("duration")),
        sample_rate=_int(st.get("sample_rate")),
        channels=_int(st.get("channels")),
        bitrate=_int(st.get("bit_rate")) or _int(fmt.get("bit_rate")),
        bits_per_sample=bits if bits else None,
        tags=tags,
    )


def check_probe_matches(detected: str, result: ProbeResult) -> None:
    spec = AUDIO_FORMATS[detected]
    names = set(result.format_name.split(","))
    if not names & spec["ffprobe_names"]:
        raise AudioError("FORMAT_MISMATCH", f"Le contenu n'est pas un {detected.upper()} valide selon ffprobe.")
    codecs = spec["codecs"]
    if codecs is not None and result.codec not in codecs:
        raise AudioError("INVALID_AUDIO", f"Codec inattendu pour un fichier {detected.upper()} : {result.codec}.")
    if not result.duration or result.duration <= 0:
        raise AudioError("INVALID_AUDIO", "Durée audio nulle ou introuvable.")
    if not result.sample_rate or not result.channels:
        raise AudioError("INVALID_AUDIO", "Fréquence d'échantillonnage ou nombre de canaux introuvable.")


# ---------------------------------------------------------------------------
# ffmpeg (avec progression)
# ---------------------------------------------------------------------------


def run_ffmpeg(
    args: list[str],
    duration: float | None,
    on_progress: ProgressFn | None = None,
    ffmpeg: str = "ffmpeg",
    timeout: int = 600,
) -> str:
    """Lance ffmpeg avec `-progress pipe:1`, remonte la progression, retourne stderr (journal)."""
    cmd = [ffmpeg, "-nostdin", "-hide_banner", "-nostats", "-progress", "pipe:1", *args]
    with tempfile.TemporaryFile() as err:
        try:
            proc = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=err)
        except FileNotFoundError as e:
            raise AudioError("FFMPEG_UNAVAILABLE", "ffmpeg est introuvable sur le serveur.") from e
        assert proc.stdout is not None
        try:
            for raw in proc.stdout:
                line = raw.decode("utf-8", "replace").strip()
                if line.startswith("out_time_us=") and duration and on_progress:
                    us = _int(line.split("=", 1)[1])
                    if us is not None and us >= 0:
                        on_progress(min(0.99, us / 1e6 / duration))
            code = proc.wait(timeout=timeout)
        except BaseException:
            proc.kill()
            proc.wait()
            raise
        err.seek(0)
        log = err.read().decode("utf-8", "replace")
    if code != 0:
        raise AudioError("DECODE_FAILED", "ffmpeg n'a pas pu décoder le fichier : " + log.strip()[-300:])
    return log


_LUFS = re.compile(r"I:\s+(-?[\d.]+|-inf)\s+LUFS")
_LRA = re.compile(r"LRA:\s+(-?[\d.]+)\s+LU")
_TP = re.compile(r"Peak:\s+(-?[\d.]+|-inf)\s+dBFS")


def _num(m: re.Match[str] | None) -> float | None:
    if not m:
        return None
    v = m.group(1)
    return None if v == "-inf" else float(v)


def measure_loudness(
    path: str, duration: float | None, on_progress: ProgressFn | None = None, ffmpeg: str = "ffmpeg", timeout: int = 600
) -> dict[str, float | None]:
    log = run_ffmpeg(
        ["-i", path, "-map", "0:a:0", "-af", "ebur128=peak=true:framelog=quiet", "-f", "null", "-"],
        duration,
        on_progress,
        ffmpeg,
        timeout,
    )
    summary = log[log.rfind("Summary:") :] if "Summary:" in log else log
    return {
        "integratedLufs": _num(_LUFS.search(summary)),
        "loudnessRangeLu": _num(_LRA.search(summary)),
        "truePeakDbtp": _num(_TP.search(summary)),
    }


def render_analysis_wav(
    path: str,
    out: str,
    sample_rate: int,
    duration: float | None,
    on_progress: ProgressFn | None = None,
    ffmpeg: str = "ffmpeg",
    timeout: int = 600,
) -> None:
    run_ffmpeg(
        ["-y", "-i", path, "-map", "0:a:0", "-ac", "1", "-ar", str(sample_rate), "-c:a", "pcm_s16le", "-f", "wav", out],
        duration,
        on_progress,
        ffmpeg,
        timeout,
    )


# ---------------------------------------------------------------------------
# Mesures du signal (même définition que src/lib/signal.ts côté frontend)
# ---------------------------------------------------------------------------

PEAK_BUCKETS = 1600
CURVE_POINTS = 240
WINDOW_SECONDS = 0.4


def _db(x: float) -> float:
    return 20 * math.log10(x) if x > 0 else -math.inf


def _round(x: float, n: int = 1) -> float:
    return round(x, n) if math.isfinite(x) else -120.0


def measure_signal(
    path: str,
    duration: float | None,
    channels: int | None,
    sample_rate: int | None,
    on_progress: ProgressFn | None = None,
    should_stop: Callable[[], None] | None = None,
    ffmpeg: str = "ffmpeg",
    timeout: int = 600,
) -> dict[str, Any]:
    """Décode le fichier en flux (float32, ≤ 2 canaux, ≤ 48 kHz) sans le charger entièrement en mémoire."""
    ch = 2 if (channels or 1) >= 2 else 1
    rate = min(sample_rate or 44100, 48000)
    cmd = [
        ffmpeg,
        "-nostdin",
        "-hide_banner",
        "-v",
        "error",
        "-i",
        path,
        "-map",
        "0:a:0",
        "-ac",
        str(ch),
        "-ar",
        str(rate),
        "-f",
        "f32le",
        "-",
    ]
    try:
        proc = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    except FileNotFoundError as e:
        raise AudioError("FFMPEG_UNAVAILABLE", "ffmpeg est introuvable sur le serveur.") from e
    assert proc.stdout is not None

    window = max(1, int(WINDOW_SECONDS * rate))
    frame_bytes = 4 * ch
    chunk_frames = window * 5  # 2 s par lecture, multiple de la fenêtre
    fine = max(1, rate // 100)  # résolution 10 ms pour l'enveloppe

    peak = 0.0
    sum_sq = 0.0
    clipped = 0
    total = 0
    lr = ll = rr = 0.0
    window_rms: list[float] = []
    fine_max: list[float] = []
    carry = np.empty((0, ch), dtype=np.float32)
    pending = b""  # octets d'une trame incomplète (une lecture de pipe peut couper au milieu)
    try:
        while True:
            if should_stop:
                should_stop()
            buf = proc.stdout.read(chunk_frames * frame_bytes)
            if not buf:
                break
            buf = pending + buf
            usable = len(buf) - len(buf) % frame_bytes
            pending = buf[usable:]
            data = np.frombuffer(buf[:usable], dtype="<f4").reshape(-1, ch)
            data = np.concatenate([carry, data]) if len(carry) else data
            n_full = (len(data) // window) * window
            block, carry = data[:n_full], data[n_full:].copy()
            if len(block) == 0:
                continue
            _accumulate = block.astype(np.float64)
            a = np.abs(_accumulate)
            peak = max(peak, float(a.max()))
            clipped += int((a >= 0.999).sum())
            sum_sq += float((_accumulate**2).sum())
            total += len(block)
            if ch == 2:
                left, right = _accumulate[:, 0], _accumulate[:, 1]
                lr += float((left * right).sum())
                ll += float((left * left).sum())
                rr += float((right * right).sum())
            sq = (_accumulate**2).reshape(-1, window, ch).mean(axis=(1, 2))
            window_rms.extend(np.sqrt(sq).tolist())
            n_fine = (len(block) // fine) * fine
            if n_fine:
                fine_max.extend(a[:n_fine].reshape(-1, fine * ch).max(axis=1).tolist())
            if on_progress and duration:
                on_progress(min(0.99, total / rate / duration))
        # Reste (< une fenêtre)
        if len(carry):
            rest = carry.astype(np.float64)
            a = np.abs(rest)
            peak = max(peak, float(a.max()))
            clipped += int((a >= 0.999).sum())
            sum_sq += float((rest**2).sum())
            total += len(rest)
            if ch == 2:
                lr += float((rest[:, 0] * rest[:, 1]).sum())
                ll += float((rest[:, 0] ** 2).sum())
                rr += float((rest[:, 1] ** 2).sum())
            window_rms.append(float(np.sqrt((rest**2).mean())))
            fine_max.append(float(a.max()))
        code = proc.wait(timeout=timeout)
        err = proc.stderr.read().decode("utf-8", "replace") if proc.stderr else ""
    except BaseException:
        proc.kill()
        proc.wait()
        raise
    finally:
        proc.stdout.close()
        if proc.stderr:
            proc.stderr.close()
    if code != 0:
        raise AudioError("DECODE_FAILED", "Décodage impossible : " + err.strip()[-300:])
    if total == 0:
        raise AudioError("DECODE_FAILED", "Le décodage n'a produit aucun échantillon.")

    rms = math.sqrt(sum_sq / (total * ch))
    peak_db, rms_db = _db(peak), _db(rms)
    db_windows = sorted(v for v in (_db(x) for x in window_rms) if math.isfinite(v) and v > -90)

    def pct(p: float) -> float:
        if not db_windows:
            return 0.0
        return db_windows[min(len(db_windows) - 1, max(0, round(p * (len(db_windows) - 1))))]

    points = min(CURVE_POINTS, len(window_rms))
    energy: list[dict[str, float]] = []
    for i in range(points):
        a0 = (i * len(window_rms)) // points
        b0 = max(a0 + 1, ((i + 1) * len(window_rms)) // points)
        seg = window_rms[a0:b0]
        e_db = _db(math.sqrt(sum(x * x for x in seg) / len(seg)))
        energy.append({"t": round(a0 * window / rate, 2), "db": round(e_db, 1) if math.isfinite(e_db) else -90.0})

    peaks: list[float] = []
    if fine_max:
        arr = np.asarray(fine_max)
        edges = np.linspace(0, len(arr), num=min(PEAK_BUCKETS, len(arr)) + 1).astype(int)
        maxima = [float(arr[edges[i] : max(edges[i] + 1, edges[i + 1])].max()) for i in range(len(edges) - 1)]
        top = max(maxima) or 1.0
        peaks = [round(v / top, 3) for v in maxima]

    correlation: float | None = None
    if ch == 2:
        correlation = round(lr / math.sqrt(ll * rr), 2) if ll > 0 and rr > 0 else 1.0

    return {
        "decodedSampleRate": rate,
        "channels": ch,
        "duration": round(total / rate, 3),
        "peakDbfs": _round(peak_db),
        "rmsDbfs": _round(rms_db),
        "crestDb": round(peak_db - rms_db, 1) if math.isfinite(peak_db - rms_db) else 0.0,
        "dynamicSpreadDb": round(pct(0.95) - pct(0.1), 1),
        "stereoCorrelation": correlation,
        "clippedRatio": clipped / (total * ch),
        "peaks": peaks,
        "energyCurve": energy,
    }


def temp_dir(base: str | None) -> str:
    d = base or tempfile.gettempdir()
    Path(d).mkdir(parents=True, exist_ok=True)
    return d
