# Comparaison v1.0.0-baseline → experiment-v1.1-shaath (split `test`, 37 extraits communs)

Avant : moteur 1.0.0 (git d942530). Après : moteur 1.1.0 (git 59db370).

| Métrique | Avant | Après |
|---|---|---|
| Tempo — couverture | 97 % | 92 % |
| Tempo — Acc1 (tous) | 51 % | 68 % |
| Tempo — Acc2 (tous) | 73 % | 84 % |
| Tempo — Acc1 (réponses) | 53 % | 74 % |
| Tempo — réf. ∈ {tempo, alternatives} | 73 % | 84 % |
| Tempo — erreur médiane (BPM) | 3.48 | 0.11 |
| Beats — F ±70 ms | 0.53 | 0.60 |
| Beats — CMLt | 0.39 | 0.49 |
| Beats — AMLt | 0.53 | 0.68 |
| Tonalité — couverture | 79 % | 79 % |
| Tonalité — MIREX (tous) | 0.55 | 0.50 |
| Tonalité — MIREX (réponses) | 0.69 | 0.64 |
| Tonalité — exacte (tous) | 46 % | 42 % |
| Faux changements de tempo | 4 / 30 | 0 / 30 |
| Tonalité affirmée sur contenu non harmonique | 2 / 7 | 1 / 7 |

## Par famille (après)

| Groupe | n | Tempo n | Couv. | Acc1 | Acc2 | Acc1 (réponses) | Beats n | F ±70 ms | AMLt | Tonalité n | Couv. | MIREX (tous) | MIREX (réponses) |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| acoustique | 3 | 3 | 100 % | 100 % | 100 % | 100 % | 3 | 0.98 | 0.98 | 3 | 100 % | 0.67 | 0.67 |
| cinematique | 2 | 2 | 100 % | 50 % | 100 % | 50 % | 0 | — | — | 1 | 0 % | 0.00 | — |
| classique | 7 | 7 | 86 % | 43 % | 71 % | 50 % | 7 | 0.51 | 0.60 | 7 | 57 % | 0.47 | 0.82 |
| electro | 7 | 7 | 100 % | 71 % | 86 % | 71 % | 0 | — | — | 0 | — | — | — |
| funk | 3 | 3 | 100 % | 100 % | 100 % | 100 % | 3 | 0.93 | 0.97 | 3 | 67 % | 0.33 | 0.50 |
| hip-hop | 3 | 3 | 100 % | 100 % | 100 % | 100 % | 0 | — | — | 0 | — | — | — |
| jazz | 3 | 3 | 67 % | 0 % | 67 % | 0 % | 3 | 0.31 | 0.46 | 3 | 100 % | 0.17 | 0.17 |
| live | 2 | 2 | 100 % | 100 % | 100 % | 100 % | 0 | — | — | 1 | 100 % | 1.00 | 1.00 |
| musiques-du-monde | 1 | 1 | 100 % | 100 % | 100 % | 100 % | 0 | — | — | 0 | — | — | — |
| pop-acoustique | 3 | 3 | 67 % | 67 % | 67 % | 100 % | 3 | 0.33 | 0.63 | 3 | 100 % | 0.67 | 0.67 |
| rock | 3 | 3 | 100 % | 67 % | 67 % | 67 % | 3 | 0.65 | 0.54 | 3 | 100 % | 0.77 | 0.77 |

## Changements par extrait

- `gs-02_BN3-119-G_comp` (test) : tempo other → correct ; beats wrong-period → correct ; F 0.43 → 0.96
- `gs-03_BN3-119-G_comp` (test) : beats wrong-period → correct ; F 0.60 → 0.99
- `gs-04_BN3-154-E_solo` (test) : F 0.76 → 0.99
- `gs-02_Funk3-112-C#_comp` (test) : key undetermined → fifth-above
- `gs-03_Funk3-112-C#_comp` (test) : beats wrong-period → correct ; F 0.41 → 0.93
- `gs-04_Funk3-112-C#_solo` (test) : F 0.81 → 0.94
- `gs-02_Jazz3-137-Eb_comp` (test) : tempo correct → half ; beats correct → metrical-half ; key exact → fifth-below ; F 0.96 → 0.60
- `gs-03_Jazz3-150-C_comp` (test) : tempo other → unavailable ; beats wrong-period → unavailable ; F 0.33 → 0.00
- `gs-04_Rock3-117-Bb_solo` (test) : F 0.42 → 0.62
- `gs-02_SS2-107-Ab_comp` (test) : tempo other → correct ; beats drift-or-local-errors → correct ; F 0.55 → 0.98
- `fsld-192346` (test) : tempo other → correct
- `fsld-175551` (test) : tempo other → correct
- `fsld-393330` (test) : tempo double → correct
- `fsld-141884` (test) : tempo half → correct
- `asap-Bach-Fugue_bwv_857` (test) : tempo correct → double ; beats constant-offset → metrical-double ; F 0.22 → 0.51
- `asap-Bach-Fugue_bwv_865` (test) : tempo double → correct ; beats metrical-double → constant-offset ; key fifth-above → undetermined
- `asap-Beethoven-Piano_Sonatas_21-1` (test) : tempo half → correct ; beats wrong-period → correct ; F 0.53 → 0.84
- `asap-Beethoven-Piano_Sonatas_12-1` (test) : F 0.99 → 0.80
- `asap-Chopin-Etudes_op_25_1` (test) : tempo other → unavailable ; beats wrong-period → unavailable ; F 0.65 → 0.00
