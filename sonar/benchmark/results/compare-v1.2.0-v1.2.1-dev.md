# Comparaison v1.2.0 → v1.2.1 (split `dev`, 22 extraits communs)

Avant : moteur 1.2.0 (git 5eeeb4f). Après : moteur 1.2.1 (git a33f36f).

| Métrique | Avant | Après |
|---|---|---|
| Tempo — couverture | 91 % | 91 % |
| Tempo — Acc1 (tous) | 77 % | 77 % |
| Tempo — Acc2 (tous) | 86 % | 86 % |
| Tempo — Acc1 (réponses) | 85 % | 85 % |
| Tempo — réf. ∈ {tempo, alternatives} | 77 % | 77 % |
| Tempo — erreur médiane (BPM) | 0.18 | 0.18 |
| Beats — F ±70 ms | 0.49 | 0.49 |
| Beats — CMLt | 0.39 | 0.39 |
| Beats — AMLt | 0.67 | 0.67 |
| Tonalité — couverture | 82 % | 82 % |
| Tonalité — MIREX (tous) | 0.50 | 0.50 |
| Tonalité — MIREX (réponses) | 0.61 | 0.61 |
| Tonalité — exacte (tous) | 41 % | 41 % |
| Premier temps — couverture | 21 % | 21 % |
| Premier temps — F ±70 ms (réponses) | 0.53 | 0.53 |
| Premier temps — F ±70 ms (tous, refus = 0) | 0.11 | 0.11 |
| Premier temps — F si grille juste (beats F ≥ 0,8) | 0.48 | 0.48 |
| Signature — exacte (réponses) | 100 % | 100 % |
| Faux changements de tempo | 1 / 18 | 1 / 18 |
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

Aucun changement de catégorie.
