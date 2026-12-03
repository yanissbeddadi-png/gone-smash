# Comparaison v1.0.0-baseline → v1.1.0 (split `all`, 59 extraits communs)

Avant : moteur 1.0.0 (git d942530). Après : moteur 1.1.0 (git 4bfe2e9).

| Métrique | Avant | Après |
|---|---|---|
| Tempo — couverture | 97 % | 92 % |
| Tempo — Acc1 (tous) | 52 % | 71 % |
| Tempo — Acc2 (tous) | 71 % | 85 % |
| Tempo — Acc1 (réponses) | 54 % | 78 % |
| Tempo — réf. ∈ {tempo, alternatives} | 70 % | 81 % |
| Tempo — erreur médiane (BPM) | 2.59 | 0.15 |
| Beats — F ±70 ms | 0.48 | 0.56 |
| Beats — CMLt | 0.32 | 0.45 |
| Beats — AMLt | 0.51 | 0.68 |
| Tonalité — couverture | 80 % | 80 % |
| Tonalité — MIREX (tous) | 0.53 | 0.53 |
| Tonalité — MIREX (réponses) | 0.66 | 0.66 |
| Tonalité — exacte (tous) | 44 % | 44 % |
| Faux changements de tempo | 7 / 48 | 1 / 48 |
| Tonalité affirmée sur contenu non harmonique | 3 / 9 | 3 / 9 |

## Par famille (après)

| Groupe | n | Tempo n | Couv. | Acc1 | Acc2 | Acc1 (réponses) | Beats n | F ±70 ms | AMLt | Tonalité n | Couv. | MIREX (tous) | MIREX (réponses) |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| acoustique | 5 | 5 | 100 % | 100 % | 100 % | 100 % | 5 | 0.78 | 0.98 | 5 | 100 % | 0.60 | 0.60 |
| cinematique | 3 | 3 | 100 % | 67 % | 100 % | 67 % | 0 | — | — | 1 | 0 % | 0.00 | — |
| classique | 11 | 11 | 73 % | 36 % | 64 % | 50 % | 11 | 0.45 | 0.52 | 11 | 82 % | 0.60 | 0.73 |
| electro | 10 | 10 | 100 % | 80 % | 90 % | 80 % | 0 | — | — | 1 | 0 % | 0.00 | — |
| funk | 5 | 5 | 100 % | 80 % | 80 % | 80 % | 5 | 0.82 | 0.79 | 5 | 40 % | 0.14 | 0.35 |
| hip-hop | 5 | 5 | 100 % | 100 % | 100 % | 100 % | 0 | — | — | 2 | 100 % | 0.60 | 0.60 |
| jazz | 5 | 5 | 80 % | 20 % | 80 % | 25 % | 5 | 0.38 | 0.58 | 5 | 100 % | 0.70 | 0.70 |
| live | 3 | 3 | 100 % | 100 % | 100 % | 100 % | 0 | — | — | 1 | 100 % | 1.00 | 1.00 |
| musiques-du-monde | 2 | 2 | 100 % | 100 % | 100 % | 100 % | 0 | — | — | 0 | — | — | — |
| pop-acoustique | 5 | 5 | 80 % | 80 % | 80 % | 100 % | 5 | 0.30 | 0.69 | 5 | 80 % | 0.60 | 0.75 |
| rock | 5 | 5 | 100 % | 80 % | 80 % | 80 % | 5 | 0.72 | 0.67 | 5 | 100 % | 0.52 | 0.52 |

## Changements par extrait

- `gs-01_BN2-131-B_solo` (dev) : beats drift-or-local-errors → correct ; F 0.62 → 0.97
- `gs-02_BN3-119-G_comp` (test) : tempo other → correct ; beats wrong-period → correct ; F 0.43 → 0.96
- `gs-03_BN3-119-G_comp` (test) : beats wrong-period → correct ; F 0.60 → 0.99
- `gs-04_BN3-154-E_solo` (test) : F 0.76 → 0.99
- `gs-01_Funk1-97-C_solo` (dev) : tempo other → correct ; beats wrong-period → correct ; F 0.32 → 0.95
- `gs-03_Funk3-112-C#_comp` (test) : beats wrong-period → correct ; F 0.41 → 0.93
- `gs-04_Funk3-112-C#_solo` (test) : F 0.81 → 0.94
- `gs-00_Jazz2-187-F#_comp` (dev) : tempo correct → half ; beats correct → metrical-half ; F 1.00 → 0.67
- `gs-01_Jazz3-137-Eb_solo` (dev) : beats drift-or-local-errors → phase-offbeat ; F 0.51 → 0.31
- `gs-02_Jazz3-137-Eb_comp` (test) : tempo correct → half ; beats correct → metrical-half ; F 0.96 → 0.60
- `gs-03_Jazz3-150-C_comp` (test) : tempo other → unavailable ; beats wrong-period → unavailable ; F 0.33 → 0.00
- `gs-00_Rock3-117-Bb_comp` (dev) : tempo other → correct ; beats wrong-period → correct ; F 0.33 → 1.00
- `gs-01_Rock2-85-F_solo` (dev) : tempo other → correct ; beats wrong-period → drift-or-local-errors ; F 0.29 → 0.64
- `gs-04_Rock3-117-Bb_solo` (test) : F 0.42 → 0.62
- `gs-01_SS1-100-C#_solo` (dev) : tempo double → correct ; beats metrical-double → drift-or-local-errors ; F 0.32 → 0.51
- `gs-02_SS2-107-Ab_comp` (test) : tempo other → correct ; beats drift-or-local-errors → correct ; F 0.55 → 0.98
- `fsld-192346` (test) : tempo other → correct
- `fsld-200897` (dev) : tempo double → correct
- `fsld-175551` (test) : tempo other → correct
- `fsld-128493` (dev) : tempo other → correct
- `fsld-393330` (test) : tempo double → correct
- `fsld-141884` (test) : tempo half → correct
- `asap-Beethoven-Piano_Sonatas_23-1` (dev) : tempo other → unavailable ; beats wrong-period → unavailable ; F 0.36 → 0.00
- `asap-Bach-Fugue_bwv_857` (test) : tempo correct → double ; beats constant-offset → metrical-double ; F 0.22 → 0.51
- `asap-Bach-Fugue_bwv_865` (test) : tempo double → correct ; beats metrical-double → constant-offset
- `asap-Beethoven-Piano_Sonatas_21-1` (test) : tempo half → correct ; beats wrong-period → correct ; F 0.53 → 0.84
- `asap-Beethoven-Piano_Sonatas_12-1` (test) : F 0.99 → 0.80
- `asap-Chopin-Etudes_op_25_1` (test) : tempo other → unavailable ; beats wrong-period → unavailable ; F 0.65 → 0.00
