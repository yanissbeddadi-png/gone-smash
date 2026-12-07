# Comparaison v1.2.0 → v1.2.1 (split `test`, 37 extraits communs)

Avant : moteur 1.2.0 (git 5eeeb4f). Après : moteur 1.2.1 (git a33f36f).

| Métrique | Avant | Après |
|---|---|---|
| Tempo — couverture | 92 % | 92 % |
| Tempo — Acc1 (tous) | 68 % | 68 % |
| Tempo — Acc2 (tous) | 84 % | 84 % |
| Tempo — Acc1 (réponses) | 74 % | 74 % |
| Tempo — réf. ∈ {tempo, alternatives} | 84 % | 84 % |
| Tempo — erreur médiane (BPM) | 0.11 | 0.11 |
| Beats — F ±70 ms | 0.60 | 0.60 |
| Beats — CMLt | 0.49 | 0.49 |
| Beats — AMLt | 0.68 | 0.68 |
| Tonalité — couverture | 79 % | 79 % |
| Tonalité — MIREX (tous) | 0.55 | 0.55 |
| Tonalité — MIREX (réponses) | 0.69 | 0.69 |
| Tonalité — exacte (tous) | 46 % | 46 % |
| Premier temps — couverture | 50 % | 46 % |
| Premier temps — F ±70 ms (réponses) | 0.33 | 0.34 |
| Premier temps — F ±70 ms (tous, refus = 0) | 0.16 | 0.15 |
| Premier temps — F si grille juste (beats F ≥ 0,8) | 0.45 | 0.49 |
| Signature — exacte (réponses) | 91 % | 100 % |
| Faux changements de tempo | 0 / 30 | 0 / 30 |
| Tonalité affirmée sur contenu non harmonique | 2 / 7 | 2 / 7 |

## Par famille (après)

| Groupe | n | Tempo n | Couv. | Acc1 | Acc2 | Acc1 (réponses) | Beats n | F ±70 ms | AMLt | Tonalité n | Couv. | MIREX (tous) | MIREX (réponses) |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| acoustique | 3 | 3 | 100 % | 100 % | 100 % | 100 % | 3 | 0.98 | 0.98 | 3 | 100 % | 0.67 | 0.67 |
| cinematique | 2 | 2 | 100 % | 50 % | 100 % | 50 % | 0 | — | — | 1 | 0 % | 0.00 | — |
| classique | 7 | 7 | 86 % | 43 % | 71 % | 50 % | 7 | 0.51 | 0.60 | 7 | 71 % | 0.54 | 0.76 |
| electro | 7 | 7 | 100 % | 71 % | 86 % | 71 % | 0 | — | — | 0 | — | — | — |
| funk | 3 | 3 | 100 % | 100 % | 100 % | 100 % | 3 | 0.93 | 0.97 | 3 | 33 % | 0.17 | 0.50 |
| hip-hop | 3 | 3 | 100 % | 100 % | 100 % | 100 % | 0 | — | — | 0 | — | — | — |
| jazz | 3 | 3 | 67 % | 0 % | 67 % | 0 % | 3 | 0.31 | 0.46 | 3 | 100 % | 0.50 | 0.50 |
| live | 2 | 2 | 100 % | 100 % | 100 % | 100 % | 0 | — | — | 1 | 100 % | 1.00 | 1.00 |
| musiques-du-monde | 1 | 1 | 100 % | 100 % | 100 % | 100 % | 0 | — | — | 0 | — | — | — |
| pop-acoustique | 3 | 3 | 67 % | 67 % | 67 % | 100 % | 3 | 0.33 | 0.63 | 3 | 100 % | 0.67 | 0.67 |
| rock | 3 | 3 | 100 % | 67 % | 67 % | 67 % | 3 | 0.65 | 0.54 | 3 | 100 % | 0.77 | 0.77 |

## Changements par extrait

Aucun changement de catégorie.
