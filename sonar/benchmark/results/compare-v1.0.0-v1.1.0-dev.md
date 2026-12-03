# Comparaison v1.0.0-baseline → v1.1.0 (split `dev`, 22 extraits communs)

Avant : moteur 1.0.0 (git d942530). Après : moteur 1.1.0 (git 4bfe2e9).

| Métrique | Avant | Après |
|---|---|---|
| Tempo — couverture | 96 % | 91 % |
| Tempo — Acc1 (tous) | 55 % | 77 % |
| Tempo — Acc2 (tous) | 68 % | 86 % |
| Tempo — Acc1 (réponses) | 57 % | 85 % |
| Tempo — réf. ∈ {tempo, alternatives} | 64 % | 77 % |
| Tempo — erreur médiane (BPM) | 0.91 | 0.18 |
| Beats — F ±70 ms | 0.40 | 0.49 |
| Beats — CMLt | 0.23 | 0.39 |
| Beats — AMLt | 0.47 | 0.67 |
| Tonalité — couverture | 82 % | 82 % |
| Tonalité — MIREX (tous) | 0.50 | 0.50 |
| Tonalité — MIREX (réponses) | 0.61 | 0.61 |
| Tonalité — exacte (tous) | 41 % | 41 % |
| Faux changements de tempo | 3 / 18 | 1 / 18 |
| Tonalité affirmée sur contenu non harmonique | 1 / 2 | 1 / 2 |

## Par famille (après)

| Groupe | n | Tempo n | Couv. | Acc1 | Acc2 | Acc1 (réponses) | Beats n | F ±70 ms | AMLt | Tonalité n | Couv. | MIREX (tous) | MIREX (réponses) |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| acoustique | 2 | 2 | 100 % | 100 % | 100 % | 100 % | 2 | 0.48 | 0.98 | 2 | 100 % | 0.50 | 0.50 |
| cinematique | 1 | 1 | 100 % | 100 % | 100 % | 100 % | 0 | — | — | 0 | — | — | — |
| classique | 4 | 4 | 50 % | 25 % | 50 % | 50 % | 4 | 0.35 | 0.39 | 4 | 100 % | 0.70 | 0.70 |
| electro | 3 | 3 | 100 % | 100 % | 100 % | 100 % | 0 | — | — | 1 | 0 % | 0.00 | — |
| funk | 2 | 2 | 100 % | 50 % | 50 % | 50 % | 2 | 0.67 | 0.52 | 2 | 50 % | 0.10 | 0.20 |
| hip-hop | 2 | 2 | 100 % | 100 % | 100 % | 100 % | 0 | — | — | 2 | 100 % | 0.60 | 0.60 |
| jazz | 2 | 2 | 100 % | 50 % | 100 % | 50 % | 2 | 0.49 | 0.76 | 2 | 100 % | 1.00 | 1.00 |
| live | 1 | 1 | 100 % | 100 % | 100 % | 100 % | 0 | — | — | 0 | — | — | — |
| musiques-du-monde | 1 | 1 | 100 % | 100 % | 100 % | 100 % | 0 | — | — | 0 | — | — | — |
| pop-acoustique | 2 | 2 | 100 % | 100 % | 100 % | 100 % | 2 | 0.26 | 0.77 | 2 | 50 % | 0.50 | 1.00 |
| rock | 2 | 2 | 100 % | 100 % | 100 % | 100 % | 2 | 0.82 | 0.87 | 2 | 100 % | 0.15 | 0.15 |

## Changements par extrait

- `gs-01_BN2-131-B_solo` (dev) : beats drift-or-local-errors → correct ; F 0.62 → 0.97
- `gs-01_Funk1-97-C_solo` (dev) : tempo other → correct ; beats wrong-period → correct ; F 0.32 → 0.95
- `gs-00_Jazz2-187-F#_comp` (dev) : tempo correct → half ; beats correct → metrical-half ; F 1.00 → 0.67
- `gs-01_Jazz3-137-Eb_solo` (dev) : beats drift-or-local-errors → phase-offbeat ; F 0.51 → 0.31
- `gs-00_Rock3-117-Bb_comp` (dev) : tempo other → correct ; beats wrong-period → correct ; F 0.33 → 1.00
- `gs-01_Rock2-85-F_solo` (dev) : tempo other → correct ; beats wrong-period → drift-or-local-errors ; F 0.29 → 0.64
- `gs-01_SS1-100-C#_solo` (dev) : tempo double → correct ; beats metrical-double → drift-or-local-errors ; F 0.32 → 0.51
- `fsld-200897` (dev) : tempo double → correct
- `fsld-128493` (dev) : tempo other → correct
- `asap-Beethoven-Piano_Sonatas_23-1` (dev) : tempo other → unavailable ; beats wrong-period → unavailable ; F 0.36 → 0.00
