# Benchmark du moteur musical sur enregistrements réels

Mission 03 bis. Ce document décrit :

- le corpus annoté ;
- les métriques ;
- l’outil de benchmark (`sonar/benchmark/`) ;
- les résultats de `sonar-musical` 1.0.0 → 1.1.0 ;
- les limites statistiques.

> Les chiffres ci-dessous valent **pour ce corpus seulement** (59 extraits, majoritairement guitare seule, boucles et piano). Ils ne prédisent pas la justesse sur un morceau pop/rap mixé avec voix, absent du corpus. Les indices de confiance du moteur restent **heuristiques et non calibrés** : ce ne sont pas des probabilités.

## 1. Corpus

59 extraits issus de trois datasets publics, sélectionnés par script (`python -m sonar_bench select`, graine 2026), décrits dans `benchmark/manifest.json`.

Pour chaque extrait, le manifeste donne :

- l’identifiant, la source (archive, membre, offset, durée), la licence et l’attribution ;
- le genre, la famille, la description du contenu ;
- la fréquence d’échantillonnage et la durée ;
- le tempo, les beats et la tonalité de référence, avec leur méthode d’annotation et leurs limites ;
- l’empreinte sha256 de l’extrait.

**Aucun audio n’est versionné** : `fetch` le télécharge dans un cache local. **Toute valeur de référence vient des annotations du dataset ; une valeur inconnue reste `null`** et n’est jamais complétée par une sortie du moteur.

| Dataset | Extraits | Licence | Références utilisées | Méthode d’annotation |
| --- | --- | --- | --- | --- |
| [GuitarSet](https://zenodo.org/records/3371780) (Xi et al., 2018) | 25 (dev 10 / test 15) | CC BY 4.0 (page Zenodo ; le chargeur mirdata indique « MIT », la page Zenodo fait foi) | tempo du métronome, beats (`beat_position` JAMS), tonalité (`key_mode` JAMS) | joué au clic : tempo et grille sont ceux du métronome, pas une annotation de l’interprétation |
| [Freesound Loop Dataset](https://zenodo.org/records/3967852) (Ramires et al., 2020) | 23 (dev 8 / test 15) | annotations CC BY 4.0 ; chaque son garde sa licence Freesound — seuls **CC0 et CC BY 3.0** retenus (NC et Sampling+ exclus) | BPM si les **deux annotateurs** concordent ; tonalité si les deux concordent ; pas de beats | annotation humaine indépendante par deux personnes |
| [ASAP](https://github.com/fosfrancesco/asap-dataset) (Foscarin et al., 2020) + audio [MAESTRO v3](https://magenta.tensorflow.org/datasets/maestro) | 11 (dev 4 / test 7), extraits de 45 s | **CC BY-NC-SA 4.0 : usage interne non commercial uniquement**, exclu par `--no-nc` | beats annotés de l’interprétation ; tempo = 60 / IBI médian ; tonalité = tonalité de l’œuvre au catalogue, vérifiée contre l’armure ASAP | annotations alignées à la main sur l’interprétation (rubato réel) |

Commit ASAP figé : `afc815c75c42e83a79c03feb6da8a35e77d4c6b8`. Les extraits MAESTRO sont découpés puis le fichier brut est supprimé.

**Familles** :

| Famille | Extraits |
| --- | --- |
| classique | 11 |
| electro | 10 |
| acoustique, funk, jazz, rock, pop-acoustique, hip-hop | 5 chacune |
| cinematique | 3 |
| live | 3 |
| musiques-du-monde | 2 |

**Références disponibles** :

- tempo : 59 ;
- beats : 36 (GuitarSet, ASAP) ;
- tonalité : 41 ;
- `harmonic = false` (percussions/effets seuls, selon les deux annotateurs FSLD) : 9 ;
- tempo constant : 48 extraits.

**Split** :

- dev = réglage ; test = évaluation tenue à l’écart ;
- GuitarSet : joueurs 00–01 en dev, 02–04 en test ;
- FSLD : par auteur (hachage), pour qu’un même auteur ne soit pas dans les deux splits ;
- ASAP : par pièce.

## 2. Métriques

Toutes calculées avec `mir_eval` 0.8.2 (`benchmark/sonar_bench/metrics.py`).

### Tempo

- **Acc1** : estimation à ±4 % de la référence. Variantes à 2 % et 8 %.
- **Acc2** : Acc1 contre ×{1, 2, ½, 3, ⅓} de la référence (erreurs d’octave et ternaires tolérées).
- Mesures « tous » : un tempo `unavailable` compte faux. Mesures « réponses » : seulement les extraits où le moteur répond.
- **Réf. ∈ {tempo, alternatives}** : la référence est le tempo retenu ou une alternative signalée par l’ambiguïté.
- Erreur absolue et relative (médianes).
- Catégories : `correct`, `double`, `half`, `triple`, `third`, `other`, `unavailable`.
- **Faux changement de tempo** : plus d’un segment de tempo sur un extrait à tempo constant.

### Beats

- **F-mesure à ±70 ms** (après exclusion des 5 premières secondes, convention MIREX), précision et rappel.
- Cemgil, CMLt / AMLt (continuité, niveau métrique correct / admis), P-score.
- F à ±50 / 70 / 100 / 150 ms.
- Décalage signé médian (ms), phase (fraction de période), dérive (ms/min).
- Catégories :
  - `correct` (F ≥ 0,7) ;
  - `metrical-double`, `metrical-half`, `metrical-triple`, `metrical-third` : bon pas à un autre niveau métrique ;
  - `phase-offbeat` : bonne période, sur les contretemps ;
  - `constant-offset` : bonne période, décalage fixe ;
  - `drift-or-local-errors` ;
  - `wrong-period` ;
  - `unavailable`.

### Tonalité

- **Score MIREX pondéré** :
  - exacte 1 ;
  - quinte supérieure 0,5 (mir_eval ne crédite que la quinte au-dessus) ;
  - relative 0,3 ;
  - homonyme 0,2 ;
  - autre 0.
- Catégories : `exact`, `fifth-above`, `fifth-below`, `relative`, `parallel`, `other`, `undetermined`, `failed`.
- Calculé **avec** les indéterminés (comptés 0, mesure « tous ») et **sans** (mesure « réponses »), plus la couverture.
- **Faux positif** : tonalité affirmée sur un extrait `harmonic = false`.

### Premiers temps et mesure (1.2.0)

- **Références** : `benchmark/downbeat_refs.json`, généré par `python -m sonar_bench refs` à partir des annotations déjà téléchargées, sans toucher au manifeste (empreinte vérifiée par un test). GuitarSet : premiers temps du JAMS (`beat_position` = 1) ; ASAP : marqueurs `db` de l’annotation, ramenés à la fenêtre de l’extrait. 36 extraits annotés sur 59 (34 en 4/4, 2 en 3/4 ; 14 en dev, 22 en test) ; FSLD n’a pas de premiers temps.
- **F des premiers temps** à ±70 ms (`mir_eval.beat.f_measure`, sans rognage des 5 premières secondes), sur les réponses et sur tous (refus = 0), plus la couverture.
- **F si la grille est juste** : même mesure, restreinte aux extraits dont la F des temps est ≥ 0,8. Elle sépare les erreurs de mesure des erreurs héritées de la grille.
- **Signature exacte** : `beatsPerBar` égal à la référence, sur les réponses.
- Justesse par niveau de confiance affiché et décompte des raisons de refus.

### Confiance

Justesse par niveau affiché (high / medium / low), pour vérifier si le niveau prédit la justesse.

## 3. Outil

```bash
cd sonar/benchmark
pip install -r requirements.txt           # mir_eval, remotezip (+ dépendances du backend)
python -m sonar_bench fetch               # ≈ 380 Mo dans $SONAR_BENCH_DATA (défaut ~/.cache/sonar-benchmark)
python -m sonar_bench fetch --no-nc       # sans le sous-ensemble non commercial ASAP/MAESTRO
python -m sonar_bench refs                # → downbeat_refs.json (premiers temps de référence)
python -m sonar_bench run --label v1.1.0 --jobs 4            # → results/v1.1.0.json et .md
python -m sonar_bench run --label exp --split dev            # réglage sur dev seulement
python -m sonar_bench compare results/A.json results/B.json --split test --out results/cmp.md
```

- **Téléchargement** : `fetch` lit les archives Zenodo par requêtes HTTP Range (`remotezip`), sans télécharger les zips entiers. Il vérifie l’empreinte de chaque extrait et ne retélécharge pas un extrait déjà présent et identique.
- **Autre version du moteur** : `--backend` pointe vers un autre dossier `backend`. Exemple :

  ```bash
  git worktree add /tmp/engine-v1.0 d942530
  python -m sonar_bench run --label v1.0.0 --backend /tmp/engine-v1.0/sonar/backend
  ```

- **Indépendant du pipeline de production** :
  - l’extrait est converti par la même commande ffmpeg que l’étape `prepare` (mono, 22 050 Hz, PCM 16 bits) ;
  - puis passé à `app.analysis.engine.analyze_file` ;
  - aucune base, aucun Celery, aucun MinIO.
- **Sortie** : le JSON contient, pour chaque extrait, la prédiction complète, les métriques et le temps de calcul, avec les versions (moteur, git, bibliothèques).
- **Tests** : `cd benchmark && pytest && ruff check .` (12 tests : métriques, premiers temps, références).

## 4. Résultats

Fichiers : `benchmark/results/v1.0.0-baseline.{json,md}`, `v1.1.0.{json,md}`, `compare-v1.0.0-v1.1.0-{dev,test,all}.md`, `v1.2.0.{json,md}`, `compare-v1.1.0-v1.2.0-{dev,test}.md`, `v1.2.1.{json,md}`, `compare-v1.2.0-v1.2.1-{dev,test}.md`.

### Moteur 1.2.0 : premiers temps et mesure

Tempo, temps et tonalité : **identiques** à 1.1.0 sur les 59 extraits (métriques et prédictions ; aucun changement de catégorie). Premiers temps, tolérance ±70 ms :

| Métrique | dev (14 annotés) | test (22 annotés) | corpus (36) |
| --- | --- | --- | --- |
| Couverture | 21 % (3) | 50 % (11) | 39 % (14) |
| F sur les réponses | 0,53 | **0,33** | 0,37 |
| F, refus comptés 0 | 0,11 | 0,16 | 0,14 |
| F si grille juste (F beats ≥ 0,8) | 0,48 | 0,45 | 0,46 (n = 10) |
| Signature exacte (réponses) | 100 % | 91 % | 93 % |

- Par niveau affiché, test : élevé F 0,68 (n = 4), moyen 0,00 (n = 3), faible 0,23 (n = 4). Corpus : élevé 0,72 (n = 6), moyen 0,00 (n = 3), faible 0,18 (n = 5).
- Refus (corpus) : `WEAK_ACCENTS` 14, `NO_BEATS` 5, `NOT_ENOUGH_BARS` 3.
- **Lecture** : le résultat **ne se généralise pas** (0,53 sur dev, sur 3 réponses, contre 0,33 sur test). L’erreur dominante est la phase d’une demi-mesure. Seul le niveau « élevé » est exploitable ; il sera présenté comme tel, et les autres « à vérifier ».
- **Réglage** : les constantes initiales ont été essayées sur dev seul, sans gain net (n = 14) ; elles sont gardées telles quelles. Test n’a été lancé qu’une fois, et aucun seuil n’a été modifié ensuite.
- Phrases et sections : **non évaluées** (aucune référence de structure dans le corpus).

### Moteur 1.2.1 : correctifs de la revue de la phase 1a

Changements : refus (`WEAK_ACCENTS`) quand le contraste global est insuffisant ou qu’aucune fenêtre ne confirme la phase (au lieu d’une mesure forcée sur des boucles sans accent) ; zones `TEMPO_CHANGE` et niveau plafonné à « moyen » quand le tempo varie ; alternative 4/4 = phase décalée d’une demi-mesure ; aucune section si l’énergie est quasi constante (`LOW_CONTRAST`). Ce sont des corrections de défauts trouvés sur signaux synthétiques, pas un réglage sur le corpus. Tempo, temps et tonalité inchangés.

| Métrique (premiers temps) | dev 1.2.0 → 1.2.1 | test 1.2.0 → 1.2.1 |
| --- | --- | --- |
| Couverture | 21 % → 21 % | 50 % → 46 % |
| F sur les réponses | 0,53 → 0,53 | 0,33 → 0,34 |
| F, refus comptés 0 | 0,11 → 0,11 | 0,16 → 0,15 |
| Signature exacte (réponses) | 100 % → 100 % | 91 % → 100 % |

Lecture : même niveau de fiabilité, un peu moins de réponses sur test ; la conclusion de 1.2.0 tient (seul « élevé » est exploitable).


### Split test (tenu à l’écart du réglage, 37 extraits)

| Métrique | 1.0.0 | 1.1.0 |
| --- | --- | --- |
| Tempo — couverture | 97 % | 92 % |
| Tempo — Acc1 (tous) | 51 % | **68 %** |
| Tempo — Acc2 (tous) | 73 % | **84 %** |
| Tempo — Acc1 (réponses) | 53 % | **74 %** |
| Tempo — réf. ∈ {tempo, alternatives} | 73 % | 84 % |
| Tempo — erreur médiane | 3,48 BPM | 0,11 BPM |
| Beats — F ±70 ms (22 réf.) | 0,53 | **0,60** |
| Beats — CMLt / AMLt | 0,39 / 0,53 | 0,49 / 0,68 |
| Tonalité — couverture (24 réf.) | 79 % | 79 % |
| Tonalité — MIREX (tous / réponses) | 0,55 / 0,69 | 0,55 / 0,69 |
| Tonalité — exacte (tous) | 46 % | 46 % |
| Faux changements de tempo | 4 / 30 | **0 / 30** |
| Tonalité affirmée sur contenu non harmonique | 2 / 7 | 2 / 7 |

### Split dev (réglage, 22 extraits)

- tempo Acc1 55 % → 77 % ;
- beats F 0,40 → 0,49.

### Corpus entier (59 extraits)

| Métrique | 1.0.0 | 1.1.0 |
| --- | --- | --- |
| Tempo — Acc1 / Acc2 | 52 % / 71 % | 71 % / 85 % |
| Tempo — couverture | 97 % | 92 % |
| Beats — F / AMLt | 0,48 / 0,51 | 0,56 / 0,68 |
| Tonalité — MIREX (tous / réponses) | 0,53 / 0,66 | 0,53 / 0,66 |
| Tonalité — exacte / couverture | 44 % / 80 % | 44 % / 80 % |
| Faux changements de tempo | 7 / 48 | 1 / 48 |
| Tonalité sur contenu non harmonique | 3 / 9 | 3 / 9 |

### Par dataset (1.1.0, corpus entier)

| Dataset | Tempo Acc1 (1.0 → 1.1) | Beats F (1.0 → 1.1) | MIREX tous |
| --- | --- | --- | --- |
| GuitarSet (25) | 56 % → 72 % | 0,46 → 0,60 (AMLt 0,51 → 0,74) | 0,51 |
| FSLD (23) | 61 % → 87 % | — | 0,44 (5 réf.) |
| ASAP/MAESTRO (11) | 27 % → 36 % | 0,51 → **0,45** | 0,60 |

### Par famille (1.1.0, corpus entier)

| Famille | n | Tempo Acc1 | Acc2 | Beats F | MIREX (tous) | Remarque |
| --- | --- | --- | --- | --- | --- | --- |
| acoustique | 5 | 100 % | 100 % | 0,78 | 0,60 | |
| hip-hop | 5 | 100 % | 100 % | — | 0,60 (2) | boucles |
| live | 3 | 100 % | 100 % | — | 1,00 (1) | |
| musiques-du-monde | 2 | 100 % | 100 % | — | — | |
| electro | 10 | 80 % | 90 % | — | — | |
| funk | 5 | 80 % | 80 % | 0,82 | **0,14** | tonalité rarement trouvée |
| rock | 5 | 80 % | 80 % | 0,72 | 0,52 | |
| pop-acoustique | 5 | 80 % | 80 % | **0,30** | 0,60 | grattage sur les contretemps |
| cinematique | 3 | 67 % | 100 % | — | 0 (1) | |
| classique | 11 | **36 %** | 64 % | 0,45 | 0,60 | rubato |
| jazz | 5 | **20 %** | 80 % | 0,38 | 0,70 | erreurs d’octave (swing rapide) |

Les familles comptent 2 à 11 extraits : un extrait vaut 9 à 50 points de pourcentage. Ces chiffres indiquent des tendances, pas des taux.

### Justesse par niveau de confiance (1.1.0)

| Analyse | Niveau | n | Acc1 / exacte | Acc2 / MIREX moyen |
| --- | --- | --- | --- | --- |
| tempo | élevé | 16 | 75 % | 94 % |
| tempo | moyen | 28 | 82 % | 93 % |
| tempo | faible | 10 | 70 % | 90 % |
| tonalité | élevé | 20 | 60 % | 0,72 |
| tonalité | moyen | 5 | 80 % | 0,80 |
| tonalité | faible | 8 | 25 % | 0,41 |

**Constat** :

- **Tempo** : le niveau mesure la netteté de la pulsation, **pas** la justesse du BPM. Un tempo « confiance élevée » est faux une fois sur quatre au niveau Acc1, souvent d’un facteur 2.
- **Tonalité** : le niveau « faible » discrimine bien (25 % d’exactes) ; « élevé » ne dépasse pas 60 %.

C’est pourquoi l’interface a été changée :

- tempo : « Pulsation nette / moyenne / faible » au lieu de « Confiance élevée » ;
- tonalité : « Indice élevé / moyen / faible » ;
- la note de la carte cite ces ordres de grandeur.

Aucun pourcentage n’est affiché ; les statuts `completed` / `partial` / `unavailable` / `failed` sont inchangés.

## 5. Erreurs, par catégorie

### Avant (1.0.0)

**Tempo** :

- 15 erreurs « autre » : la plupart en rapport 4/3 ou 2/3 (figures pointées, accent de croche) ;
- 7 erreurs « double » et 4 « moitié » ;
- 2 tempos indisponibles.

**Beats** : 12 « période fausse » (conséquence directe des tempos faux) sur 36.

**Faux changements de tempo** : 7/48. Un segment local parasite remplaçait un tempo global juste.

### Après (1.1.0)

| Extrait | Référence | SONAR 1.1 | Catégorie | Cause probable | Piste |
| --- | --- | --- | --- | --- | --- |
| `gs-00_BN1-129-Eb_comp`, `gs-00_SS1-100-C#_comp`, `gs-03_SS1-100-C#_comp` | 129 / 100 BPM | bon tempo, beats décalés d’une demi-période (−190 à −280 ms) | contretemps (phase) | grattage accentué sur les contretemps, sans basse ni grosse caisse | estimation du premier temps (downbeat) / modèle de phase appris |
| `gs-00_Jazz2-187-F#_comp`, `gs-02_Jazz3-137-Eb_comp`, `gs-04_Jazz2-187-F#_solo` | 137–187 BPM | ≈ 69–93 BPM (moitié signalée en alternative 2 fois sur 3) | moitié | swing rapide : la blanche porte plus d’énergie que la noire | a priori de tempo par contexte, détection du swing |
| `fsld-238660`, `fsld-179544` | 78 / 140 BPM | 156 / 70 BPM (alternative = référence) | double / moitié | ambiguïté d’octave réelle dans une boucle | rien de plus à attendre sans contexte ; l’alternative est déjà signalée |
| `asap-Bach-Prelude_bwv_846`, `bwv_864`, `Fugue_bwv_857` | 66–93 BPM (noire) | ×2 (croches) | double | la croche est le niveau le plus saillant ; la référence suit la notation | inévitable sans connaissance de la partition ; Acc2 correct |
| `asap-Beethoven-23-1`, `asap-Chopin-10_12`, `asap-Chopin-25_1` | 93–145 BPM | `NO_CLEAR_PULSE` | indisponible | rubato, arpèges continus, pédale | acceptable : le moteur s’abstient plutôt que d’inventer |
| `asap-Schubert-D899_1` | 87,8 BPM | 97,9 BPM | autre | rubato prononcé (référence = IBI médian) | — |
| `gs-03_Rock1-130-A_comp`, `gs-00_Funk1-114-Ab_comp` | 130 / 114 BPM | 87 / 150 BPM | autre (2/3, 4/3) | figure rythmique syncopée dominante | peigne métrique plus long, modèle de mesure |
| `gs-04_BN3-154-E_solo`, `gs-04_SS2-88-F_solo`, `gs-01_BN2-131-B_solo` | Mi M / Fa m / Si m | Sol# m / Ré# M / Mi M | autre | solo monodique : quelques notes, profil peu représentatif | chroma pondéré par la durée des notes, refus sous un seuil de notes |
| `gs-0x_Funk3-112-C#` ×3, `gs-00_Funk1-114-Ab_comp` | Do# M / Sol# M | `LOW_CONFIDENCE` ou quinte | indéterminée | harmonie funk/dominante (accords de 7ᵉ, mixolydien) | modes, profils appris |
| `gs-0x_Rock3-117-Bb` ×2, `asap-Debussy`, `asap-Bach-bwv_864` | Si♭ M / La m / La M | relative | relative | relatives confondues, ambiguïté réelle du profil | basse / premier accord pondérés |
| `fsld-393330`, `fsld-261318`, `fsld-93637` | percussions seules | tonalité affirmée | faux positif | les fûts accordés et les effets ont un profil de hauteurs non plat | séparation harmonique/percussive avant chroma |

## 6. Modifications du moteur (1.1.0)

Toutes ont été réglées sur **dev seulement** et jugées sur **test**.

### 1. Peigne métrique pour le tempo (`tempo.py`)

- **Changement** : le score d’un candidat devient la moyenne de l’autocorrélation à 1, 2, 3 et 4 fois sa période (limitée aux multiples disponibles), plus 0,25 × l’autocorrélation à la demi-période, le tout × l’a priori.
- **Motif** : un vrai tempo est confirmé à ses multiples ; un pic de figure pointée (4/3, 2/3) ne l’est pas.
- **Réglage** : grille K ∈ {2, 3, 4} × poids ∈ {0 ; 0,25 ; 0,5 ; 0,75 ; 1} sur dev. Toutes les configurations battent 1.0. K = 4, w = 0,25 donne dev Acc1 0,77 / Acc2 0,86.
- **Test** : Acc1 51 → 68 %.
- Nouveau test synthétique : doubles croches à 100 BPM accentuées sur le temps. 1.0 donnait 132,8 BPM, 1.1 donne 99,7.

### 2. Validation des segments de tempo

- **Changement** : un segment qui s’écarte du tempo global ne l’emporte que si l’évidence du peigne y est ≥ 1,5 × celle du tempo global sur la même section. Sinon, il est fusionné.
- **Calibrage** : vrai changement 100 → 130 : rapport ×2,4 ; segments parasites du corpus : ×1,1.
- **Résultat** : faux changements 7/48 → 1/48. Le test de changement 100 → 130 passe toujours.

### 3. Grille plus rigide (`beats.py`)

- **Changement** : tightness 100 → 400.
- **Balayage** sur dev {50, 100, 200, 400, 800} → F 0,383 / 0,397 / 0,412 / **0,490** / 0,476.
- **Compromis** : ASAP (rubato) perd 0,06 de F (0,51 → 0,45), compensé par GuitarSet (+0,14).
- La gigue est désormais mesurée sur un second suivi souple (tightness 100). Sinon, la grille rigide masquait l’irrégularité et le test de gigue échouait.

### 4. Correctif : beats strictement croissants

Le recalage parabolique pouvait produire deux beats sur le même pic. Ils sont maintenant dédupliqués. Test de régression ajouté.

### 5. Essai rejeté : profils de tonalité de Sha’ath

Profils vérifiés dans `key.cpp` d’Essentia.

| Split | KK | Sha’ath |
| --- | --- | --- |
| dev MIREX | 0,50 | 0,67 |
| test MIREX | 0,55 | 0,50 |

Le gain ne tient pas sur test : on revient à Krumhansl–Kessler. Le résultat est conservé dans `results/experiment-v1.1-shaath.json` et `compare-v1.0.0-shaath-test.md`.

Les profils Temperley (dev 0,518) ont aussi été essayés. Albrecht–Shanahan n’a pas été retenu : valeurs non vérifiables à la source.

### Non modifiés

- les seuils d’indétermination de la tonalité ;
- les niveaux de confiance ;
- le contrat JSON (`schemaVersion` inchangé).

`ENGINE_VERSION` passe à 1.1.0. Les analyses 1.0.0 déjà en base restent (table `musical_analyses` jamais écrasée).

## 7. Performances

Moteur seul, signal synthétique, 4 cœurs, cache numba chaud. Les mesures sont bruitées : d’autres services tournaient.

| Durée | 1.0.0 | 1.1.0 | Pic mémoire (RSS du processus) |
| --- | --- | --- | --- |
| 30 s | 0,16–0,17 s | 0,23–0,26 s | 294 Mo |
| 2 min | 0,48–0,50 s | 0,57–0,73 s | 362 Mo |
| 5 min | 0,95–1,02 s | 1,0–1,6 s | 421 Mo |
| 20 min | 3,4–4,4 s | 3,5–5,0 s | 681 Mo |

- Sur 20 min, les descripteurs prennent 3,38 s dans les deux versions.
- Surcoût de 1.1 : tempo 0,08 → 0,19 s (autocorrélation plus longue) ; beats 0,05 → 0,10 s (second suivi pour la gigue).
- Mémoire inchangée.
- Benchmark complet : ≈ 12 s pour 59 extraits avec 4 processus (≈ 3 s de compilation numba par processus au premier extrait).

## 8. Limites statistiques

- **Petit n** : 37 extraits en test ; 22 pour les beats et 24 pour la tonalité. Un extrait pèse ≈ 3 à 4 points. Le gain de tempo test (+17 points Acc1, soit 6 extraits) est net. Les variations de tonalité de ±5 points ne le sont pas, d’où le rejet de Sha’ath.
- **Corpus non représentatif de l’usage visé** :
  - pas de morceau pop/rap/électro mixé complet avec voix ;
  - GuitarSet = guitare seule ;
  - FSLD = boucles de 6 à 66 s ;
  - ASAP = piano solo.
- **Références** :
  - GuitarSet est joué au clic : la grille de référence est celle du métronome, pas un placement annoté des temps joués ;
  - les mêmes grilles d’accords reviennent entre joueurs ; le split par joueur limite, sans supprimer, la fuite entre dev et test ;
  - FSLD : tempo et tonalité seulement quand deux annotateurs concordent (biais vers les cas faciles), pas de beats ;
  - ASAP : tempo = IBI médian, sur une interprétation en rubato ; la tonalité est celle de l’œuvre, alors qu’un extrait de 45 s peut moduler.
- **Non mesurable ici** :
  - faux tempos sur du contenu sans pulsation (aucune référence « pas de pulsation ») ;
  - premier temps et mesure : 36 extraits seulement (guitare au clic, piano), un extrait pèse ≈ 5 à 9 points ; pas de musique électronique ni de morceau à voix, l’usage DJ visé ;
  - phrases et sections (aucune référence) ;
  - fiabilité au-delà de 45 s.
- **Licence** : le sous-ensemble ASAP/MAESTRO est non commercial. Il sert à l’évaluation interne et peut être exclu (`--no-nc`, 48 extraits restants).

## 9. Prochaines étapes

- Ajouter au corpus des morceaux complets mixés avec voix, sous licence libre et annotés : tempo, beats, premiers temps, tonalité.
- Premier temps (1.2.0, à améliorer) : corriger l’erreur de demi-mesure, références sur musique électronique et morceaux à voix, puis recalibrer les niveaux.
- Erreurs d’octave du jazz et du swing rapide : a priori contextuel, détection du swing.
- Tonalité :
  - séparation harmonique/percussive avant le chroma (faux positifs sur percussions) ;
  - prise en compte des modes ;
  - refus sur les solos trop pauvres en notes.
- Recalibrer les niveaux de confiance du tempo pour qu’ils prédisent la justesse, une fois le corpus plus grand.
