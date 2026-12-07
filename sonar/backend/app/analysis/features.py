"""Descripteurs partagés par les analyses musicales (calculés une seule fois par job).

Entrée : le dérivé d'analyse produit par l'étape `prepare` (WAV PCM mono 22 050 Hz). Aucune autre
conversion n'est faite.

- **Enveloppe d'onsets** (flux spectral sur spectrogramme mel en dB, identique à
  `librosa.onset.onset_strength`) : base du tempo, des beats et de la densité rythmique.
  `n_fft = 2048`, `hop = 256` (11,6 ms par trame à 22 050 Hz).
- **Chromagramme CQT** (12 classes de hauteur, 36 bins/octave, accord estimé) : base de la tonalité.
  `hop = 2048` (93 ms par trame), amplitudes non normalisées pour garder l'énergie de chaque trame.

Mémoire : le signal est chargé (≈ 106 Mo pour 20 min en float32), mais les spectrogrammes sont calculés
par blocs de 60 s. Le pic mémoire ne dépend donc pas de la durée au-delà du signal lui-même.
"""

from __future__ import annotations

from collections.abc import Callable
from dataclasses import dataclass, field

import librosa
import numpy as np
import soundfile as sf

SR = 22050
N_FFT = 2048
HOP = 256
N_MELS = 128
CHROMA_HOP = 2048
CHROMA_BINS_PER_OCTAVE = 36
CHUNK_SECONDS = 60.0
CHROMA_PAD_SECONDS = 3.0  # filtres CQT graves ≈ 1,6 s : marge suffisante aux bords des blocs
SILENCE_RMS = 1e-4  # ≈ −80 dBFS
N_MFCC = 13
LOW_HZ = 150.0  # bande basse : grosse caisse, basse
HIGH_HZ = 4000.0  # au-dessus : charleston, cymbales, brillance

ProgressFn = Callable[[float], None]


class FeatureError(Exception):
    def __init__(self, code: str, message: str) -> None:
        super().__init__(message)
        self.code = code
        self.message = message


@dataclass
class Features:
    sr: int
    duration: float
    hop: int
    onset_env: np.ndarray  # (n,) float32 — trame k centrée sur k * hop / sr
    chroma: np.ndarray  # (12, m) amplitudes CQT repliées sur 12 classes (Do = 0)
    chroma_hop: int
    tuning: float  # écart à La 440 en fraction de demi-ton
    rms: float  # RMS globale (linéaire)
    silent: bool
    # Ajouts 1.2.0 (mesure, phrases, énergie) — même pas que `onset_env`.
    mfcc: np.ndarray = field(default_factory=lambda: np.zeros((N_MFCC, 0), np.float32))  # (13, n) timbre
    band_energy: np.ndarray = field(default_factory=lambda: np.zeros((3, 0), np.float32))  # (3, n) basse/médium/aigu

    @property
    def frame_rate(self) -> float:
        return self.sr / self.hop

    @property
    def chroma_rate(self) -> float:
        return self.sr / self.chroma_hop


def load_analysis_audio(path: str) -> tuple[np.ndarray, int]:
    """Lit le dérivé d'analyse. Rééchantillonne seulement si le fichier n'est pas déjà au format attendu."""
    try:
        y, sr = sf.read(path, dtype="float32", always_2d=False)
    except Exception as e:  # soundfile lève RuntimeError/LibsndfileError selon les versions
        raise FeatureError("ANALYSIS_AUDIO_UNREADABLE", "Le fichier préparé pour l'analyse est illisible.") from e
    if y.ndim > 1:
        y = y.mean(axis=1, dtype=np.float32)
    if sr != SR:
        y = librosa.resample(y, orig_sr=sr, target_sr=SR).astype(np.float32)
        sr = SR
    if not np.all(np.isfinite(y)):
        raise FeatureError("ANALYSIS_AUDIO_INVALID", "Le signal préparé contient des valeurs invalides.")
    return y, sr


def spectral_frames(
    y: np.ndarray, sr: int, progress: ProgressFn | None = None
) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Enveloppe d'onsets, MFCC et énergies par bande, tirés d'un seul spectrogramme mel calculé par blocs.

    L'enveloppe est identique à `librosa.onset.onset_strength(y=y, sr=sr, hop_length=HOP)`.
    Énergies par bande : puissance linéaire sommée sur les bandes mel dont la fréquence centrale est
    < LOW_HZ (basse), entre LOW_HZ et HIGH_HZ (médium), > HIGH_HZ (aigu).
    """
    padded = np.pad(y, (N_FFT // 2, N_FFT // 2))  # recentrage identique à `center=True` (pad constant)
    n_frames = 1 + (len(padded) - N_FFT) // HOP
    if n_frames < 2:
        return np.zeros(0, np.float32), np.zeros((N_MFCC, 0), np.float32), np.zeros((3, 0), np.float32)
    mel_basis = librosa.filters.mel(sr=sr, n_fft=N_FFT, n_mels=N_MELS)
    frames_per_block = max(1, int(CHUNK_SECONDS * sr / HOP))
    mel = np.empty((N_MELS, n_frames), dtype=np.float32)
    window = librosa.filters.get_window("hann", N_FFT, fftbins=True).astype(np.float32)
    for start in range(0, n_frames, frames_per_block):
        stop = min(n_frames, start + frames_per_block)
        seg = padded[start * HOP : (stop - 1) * HOP + N_FFT]
        spec = librosa.stft(seg, n_fft=N_FFT, hop_length=HOP, window=window, center=False)
        mel[:, start:stop] = mel_basis @ (np.abs(spec) ** 2)
        if progress:
            progress(stop / n_frames)
    centers = librosa.mel_frequencies(n_mels=N_MELS + 2, fmax=sr / 2)[1:-1]
    low, high = centers < LOW_HZ, centers > HIGH_HZ
    bands = np.stack(
        [mel[low].sum(axis=0), mel[~low & ~high].sum(axis=0), mel[high].sum(axis=0)]
    ).astype(np.float32)
    s_db = librosa.power_to_db(mel)
    env = librosa.onset.onset_strength(S=s_db, sr=sr, hop_length=HOP, n_fft=N_FFT, center=True)
    mfcc = librosa.feature.mfcc(S=s_db, n_mfcc=N_MFCC).astype(np.float32)
    return env.astype(np.float32), mfcc, bands


def onset_envelope(y: np.ndarray, sr: int, progress: ProgressFn | None = None) -> np.ndarray:
    """Équivalent de `librosa.onset.onset_strength(y=y, sr=sr, hop_length=HOP)`, calculé par blocs."""
    return spectral_frames(y, sr, progress)[0]


def chromagram(y: np.ndarray, sr: int, tuning: float, progress: ProgressFn | None = None) -> np.ndarray:
    n_frames = 1 + len(y) // CHROMA_HOP
    frames_per_block = max(1, int(CHUNK_SECONDS * sr / CHROMA_HOP))
    pad = int(CHROMA_PAD_SECONDS * sr / CHROMA_HOP)
    out = np.zeros((12, n_frames), dtype=np.float32)
    for start in range(0, n_frames, frames_per_block):
        stop = min(n_frames, start + frames_per_block)
        a = max(0, start - pad)
        b = min(n_frames, stop + pad)
        seg = y[a * CHROMA_HOP : b * CHROMA_HOP]
        if len(seg) < CHROMA_HOP * 2:
            continue
        c = librosa.feature.chroma_cqt(
            y=seg,
            sr=sr,
            hop_length=CHROMA_HOP,
            tuning=tuning,
            norm=None,
            bins_per_octave=CHROMA_BINS_PER_OCTAVE,
            n_chroma=12,
        )
        lo = start - a
        take = min(stop - start, c.shape[1] - lo)
        if take > 0:
            out[:, start : start + take] = c[:, lo : lo + take]
        if progress:
            progress(stop / n_frames)
    return out


def estimate_tuning(y: np.ndarray, sr: int) -> float:
    """Accord estimé sur au plus 60 s centrales (piptrack), en fraction de demi-ton ; 0 si indéterminable."""
    n = len(y)
    span = min(n, 60 * sr)
    mid = y[(n - span) // 2 : (n - span) // 2 + span]
    try:
        t = float(librosa.estimate_tuning(y=mid, sr=sr, bins_per_octave=12))
    except Exception:
        return 0.0
    return t if np.isfinite(t) else 0.0


def extract(path: str, progress: ProgressFn | None = None) -> Features:
    y, sr = load_analysis_audio(path)
    duration = len(y) / sr
    if duration < 1.0:
        raise FeatureError("ANALYSIS_AUDIO_TOO_SHORT", "Le signal est trop court pour une analyse musicale.")
    rms = float(np.sqrt(np.mean(np.square(y, dtype=np.float64)))) if len(y) else 0.0
    silent = rms < SILENCE_RMS
    report = progress or (lambda _p: None)
    if silent:
        report(1.0)
        return Features(
            sr, duration, HOP, np.zeros(0, np.float32), np.zeros((12, 0), np.float32), CHROMA_HOP, 0.0, rms, True
        )
    env, mfcc, bands = spectral_frames(y, sr, lambda p: report(0.05 + 0.45 * p))
    tuning = estimate_tuning(y, sr)
    report(0.55)
    chroma = chromagram(y, sr, tuning, lambda p: report(0.55 + 0.45 * p))
    return Features(sr, duration, HOP, env, chroma, CHROMA_HOP, tuning, rms, False, mfcc, bands)
