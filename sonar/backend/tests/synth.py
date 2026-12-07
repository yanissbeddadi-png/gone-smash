"""Signaux synthétiques de vérité terrain connue pour les tests du moteur musical.

Ces signaux valident le comportement des algorithmes : tempo, positions des beats, tonalité. Ils ne
remplacent pas une évaluation sur de vrais enregistrements (voir docs/MUSICAL_ANALYSIS.md).
"""

from __future__ import annotations

import numpy as np

SR = 22050
NOTE_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"]


def _env(n: int, decay_s: float) -> np.ndarray:
    return np.exp(-np.arange(n) / (decay_s * SR))


def click(sr: int = SR) -> np.ndarray:
    n = int(0.03 * sr)
    rng = np.random.default_rng(1)
    return (rng.standard_normal(n) * _env(n, 0.005)).astype(np.float32)


def kick(sr: int = SR) -> np.ndarray:
    n = int(0.25 * sr)
    t = np.arange(n) / sr
    f = 50 + 100 * np.exp(-t * 30)
    return (np.sin(2 * np.pi * np.cumsum(f) / sr) * _env(n, 0.08)).astype(np.float32)


def snare(sr: int = SR) -> np.ndarray:
    n = int(0.18 * sr)
    rng = np.random.default_rng(2)
    return (0.6 * rng.standard_normal(n) * _env(n, 0.04)).astype(np.float32)


def hat(sr: int = SR) -> np.ndarray:
    n = int(0.05 * sr)
    rng = np.random.default_rng(3)
    x = rng.standard_normal(n)
    x = np.diff(x, prepend=0)  # passe-haut grossier
    return (0.25 * x * _env(n, 0.01)).astype(np.float32)


def place(out: np.ndarray, sample: np.ndarray, t: float, gain: float = 1.0) -> None:
    i = round(t * SR)
    if i >= len(out):
        return
    j = min(len(out), i + len(sample))
    out[i:j] += gain * sample[: j - i]


def beat_times(bpm: float, duration: float, offset: float = 0.5) -> np.ndarray:
    return np.arange(offset, duration - 0.3, 60.0 / bpm)


def clicks(bpm: float, duration: float, offset: float = 0.5) -> tuple[np.ndarray, np.ndarray]:
    y = np.zeros(int(duration * SR), dtype=np.float32)
    times = beat_times(bpm, duration, offset)
    c = click()
    for t in times:
        place(y, c, t, 0.8)
    return y, times


def drum_pattern(bpm: float, duration: float, offset: float = 0.5, hats: bool = True) -> tuple[np.ndarray, np.ndarray]:
    """Kick sur 1 et 3, snare sur 2 et 4, charleston en croches (pop/rock 4/4)."""
    y = np.zeros(int(duration * SR), dtype=np.float32)
    times = beat_times(bpm, duration, offset)
    k, s, h = kick(), snare(), hat()
    for i, t in enumerate(times):
        place(y, k if i % 2 == 0 else s, t, 0.9)
        if hats:
            place(y, h, t, 1.0)
            place(y, h, t + 30.0 / bpm, 0.8)
    return y, times


def tempo_step(bpm_a: float, bpm_b: float, duration: float) -> tuple[np.ndarray, np.ndarray]:
    """Moitié du morceau à bpm_a, moitié à bpm_b (changement net)."""
    half = duration / 2
    ta = np.arange(0.5, half, 60.0 / bpm_a)
    tb = np.arange(ta[-1] + 60.0 / bpm_b, duration - 0.3, 60.0 / bpm_b)
    times = np.concatenate([ta, tb])
    y = np.zeros(int(duration * SR), dtype=np.float32)
    k, s = kick(), snare()
    for i, t in enumerate(times):
        place(y, k if i % 2 == 0 else s, t, 0.9)
    return y, times


def noise(duration: float, gain: float = 0.2) -> np.ndarray:
    rng = np.random.default_rng(4)
    return (gain * rng.standard_normal(int(duration * SR))).astype(np.float32)


def silence(duration: float) -> np.ndarray:
    return np.zeros(int(duration * SR), dtype=np.float32)


def sine(freq: float, duration: float, gain: float = 0.3) -> np.ndarray:
    t = np.arange(int(duration * SR)) / SR
    return (gain * np.sin(2 * np.pi * freq * t)).astype(np.float32)


def midi_hz(m: float) -> float:
    return 440.0 * 2 ** ((m - 69) / 12)


def tone(midi: float, dur: float, gain: float, cents: float = 0.0) -> np.ndarray:
    """Note à harmoniques décroissantes (timbre de type orgue/piano doux)."""
    n = int(dur * SR)
    t = np.arange(n) / SR
    f0 = midi_hz(midi + cents / 100)
    x = sum((0.6**h) * np.sin(2 * np.pi * f0 * (h + 1) * t) for h in range(5) if f0 * (h + 1) < SR / 2)
    a = np.minimum(1, t / 0.02) * np.minimum(1, (dur - t) / 0.05)
    return (gain * x * a).astype(np.float32)


MAJOR_PROGRESSION = [
    (0, [0, 4, 7]),
    (5, [0, 4, 7]),
    (7, [0, 4, 7, 10]),
    (0, [0, 4, 7]),
    (9, [0, 3, 7]),
    (2, [0, 3, 7]),
    (7, [0, 4, 7]),
    (0, [0, 4, 7]),
]
MINOR_PROGRESSION = [
    (0, [0, 3, 7]),
    (5, [0, 3, 7]),
    (7, [0, 4, 7, 10]),
    (0, [0, 3, 7]),
    (8, [0, 4, 7]),
    (3, [0, 4, 7]),
    (7, [0, 4, 7]),
    (0, [0, 3, 7]),
]
# Mélodies en degrés (demi-tons depuis la tonique) : gammes majeure / mineure harmonique.
MAJOR_SCALE = [0, 2, 4, 5, 7, 9, 11]
MINOR_SCALE = [0, 2, 3, 5, 7, 8, 11]


def chord_progression(tonic: int, mode: str, duration: float, bpm: float = 100.0, cents: float = 0.0) -> np.ndarray:
    """Cadences I–IV–V7–I–vi–ii–V–I (majeur) ou i–iv–V7–i–VI–III–V–i (mineur), basse et mélodie."""
    prog = MAJOR_PROGRESSION if mode == "major" else MINOR_PROGRESSION
    scale = MAJOR_SCALE if mode == "major" else MINOR_SCALE
    bar = 4 * 60.0 / bpm
    y = np.zeros(int(duration * SR), dtype=np.float32)
    rng = np.random.default_rng(tonic * 2 + (mode == "minor"))
    t, i = 0.0, 0
    while t < duration - 0.2:
        root, chord = prog[i % len(prog)]
        base = 48 + tonic + root
        for iv in chord:
            place(y, tone(base + iv + 12, min(bar, duration - t), 0.12, cents), t)
        place(y, tone(base - 12 + (0 if base - 12 >= 36 else 12), min(bar, duration - t), 0.18, cents), t)
        for q in range(4):  # mélodie en noires dans la gamme
            deg = scale[int(rng.integers(0, len(scale)))]
            place(y, tone(72 + tonic + deg, min(bar / 4, duration - t - q * bar / 4), 0.08, cents), t + q * bar / 4)
        t += bar
        i += 1
    peak = float(np.max(np.abs(y))) or 1.0
    return (0.5 * y / peak).astype(np.float32)


def song(bpm: float, tonic: int, mode: str, duration: float) -> tuple[np.ndarray, np.ndarray]:
    """Batterie + progression harmonique : tempo et tonalité connus en même temps."""
    drums, times = drum_pattern(bpm, duration)
    harm = chord_progression(tonic, mode, duration, bpm)
    y = 0.6 * drums / (np.max(np.abs(drums)) or 1) + harm
    return (0.8 * y / np.max(np.abs(y))).astype(np.float32), times


def write_wav(path: str, y: np.ndarray, sr: int = SR) -> None:
    import soundfile as sf

    sf.write(path, y, sr, subtype="PCM_16")


def jittered_clicks(bpm: float, duration: float, jitter_s: float) -> tuple[np.ndarray, np.ndarray]:
    """Clics dont chaque position est décalée aléatoirement (±jitter_s, uniforme) : pulsation irrégulière."""
    rng = np.random.default_rng(5)
    base = beat_times(bpm, duration)
    times = base + rng.uniform(-jitter_s, jitter_s, len(base))
    y = np.zeros(int(duration * SR), dtype=np.float32)
    c = click()
    for t in times:
        place(y, c, max(0.0, t), 0.8)
    return y, times


# --- Mesure et sections connues (moteur 1.2.0) ------------------------------------------------


def _chord_at(y: np.ndarray, tonic: int, bar_index: int, t: float, dur: float, gain: float) -> None:
    """Accord de la progression mineure (un par mesure) : le changement d'harmonie marque le premier temps."""
    root, chord = MINOR_PROGRESSION[bar_index % len(MINOR_PROGRESSION)]
    base = 48 + tonic + root
    for iv in chord:
        place(y, tone(base + iv + 12, dur, gain), t)


def bar_track(
    bpm: float,
    beats_per_bar: int,
    bars: int,
    offset: float = 0.5,
    first_downbeat_beat: int = 0,
    tonic: int = 9,
    mode: str = "minor",
) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Batterie + accords dont le premier temps de chaque mesure est connu.

    Premier temps : grosse caisse forte et changement d'accord. Autres temps : grosse caisse faible
    (temps 3 en 4/4), caisse claire sur 2 et 4 en 4/4, charleston sur tous les temps.
    `first_downbeat_beat` temps d'anacrouse précèdent la première mesure. `mode` est gardé pour la
    symétrie avec `song` ; la progression utilisée est mineure.
    """
    ibi = 60.0 / bpm
    n = first_downbeat_beat + bars * beats_per_bar
    beats = offset + np.arange(n) * ibi
    y = np.zeros(int((beats[-1] + ibi + 0.5) * SR), dtype=np.float32)
    k, s, h = kick(), snare(), hat()
    bar_dur = beats_per_bar * ibi
    for i, t in enumerate(beats):
        pos = (i - first_downbeat_beat) % beats_per_bar
        place(y, h, t, 0.8)
        if pos == 0:
            place(y, k, t, 1.0)
            bar_i = (i - first_downbeat_beat) // beats_per_bar
            _chord_at(y, tonic, bar_i, t, min(bar_dur, len(y) / SR - t), 0.12)
        elif beats_per_bar == 4 and pos in (1, 3):
            place(y, s, t, 0.6)
        elif beats_per_bar == 4 and pos == 2:
            place(y, k, t, 0.45)
    if first_downbeat_beat:  # anacrouse : accord précédent tenu jusqu'au premier temps
        _chord_at(y, tonic, -1, float(beats[0]), first_downbeat_beat * ibi, 0.12)
    peak = float(np.max(np.abs(y))) or 1.0
    return (0.8 * y / peak).astype(np.float32), beats, beats[first_downbeat_beat::beats_per_bar]


SECTION_ROLES = ("intro", "build", "main", "break", "outro")


def sectioned_track(
    bpm: float, layout: list[tuple[str, int]], tonic: int = 9, offset: float = 0.5
) -> tuple[np.ndarray, list[float], np.ndarray]:
    """Morceau 4/4 en sections de rôle connu (intro, build, main, break, outro).

    - intro / outro : charleston et accords doux, sans grosse caisse ;
    - build : batterie dont le gain monte linéairement de 0,2 à 1 ;
    - main : grosse caisse sur chaque temps, caisse claire sur 2 et 4, basse et accords ;
    - break : accords seuls, sans percussion.
    Renvoie (signal, débuts de section en s, premiers temps de mesure).
    """
    ibi = 60.0 / bpm
    bar_dur = 4 * ibi
    total_bars = sum(b for _, b in layout)
    y = np.zeros(int((offset + total_bars * bar_dur + 0.5) * SR), dtype=np.float32)
    k, s, h = kick(), snare(), hat()
    starts: list[float] = []
    bar = 0
    for role, n_bars in layout:
        if role not in SECTION_ROLES:
            raise ValueError(role)
        starts.append(offset + bar * bar_dur)
        for j in range(n_bars):
            t0 = offset + (bar + j) * bar_dur
            gain = 0.2 + 0.8 * j / max(1, n_bars - 1) if role == "build" else 1.0
            chord_gain = {"intro": 0.05, "outro": 0.05, "build": 0.08, "main": 0.1, "break": 0.07}[role]
            _chord_at(y, tonic, bar + j, t0, bar_dur, chord_gain)
            for b in range(4):
                t = t0 + b * ibi
                if role in ("intro", "outro"):
                    place(y, h, t + ibi / 2, 0.5)
                elif role in ("build", "main"):
                    place(y, k, t, gain)
                    if b in (1, 3):
                        place(y, s, t, 0.6 * gain)
                    place(y, h, t + ibi / 2, 0.6 * gain)
                if role == "main":
                    root = MINOR_PROGRESSION[(bar + j) % len(MINOR_PROGRESSION)][0]
                    place(y, tone(36 + tonic + root, ibi * 0.9, 0.25), t)
        bar += n_bars
    downbeats = offset + np.arange(total_bars) * bar_dur
    peak = float(np.max(np.abs(y))) or 1.0
    return (0.8 * y / peak).astype(np.float32), starts, downbeats


def flat_clicks(bpm: float, duration: float) -> np.ndarray:
    """Clics strictement identiques sur chaque temps : aucun accent, aucune mesure perceptible."""
    return clicks(bpm, duration)[0]
