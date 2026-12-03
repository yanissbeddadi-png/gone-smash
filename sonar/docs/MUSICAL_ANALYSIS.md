# Moteur d’analyse musicale — `sonar-musical` 1.1.0

Premier moteur musical réel de SONAR (mission 03, révisé en 1.1.0 par la mission 03 bis après évaluation sur enregistrements réels). Il tourne **côté serveur, dans le worker Celery**, sur le dérivé mono 22 050 Hz produit par l’étape `prepare`. Il estime :

- le **tempo** : BPM, ambiguïtés moitié/double, confiance, stabilité, variations ;
- la **grille rythmique** : positions des temps, intervalle, régularité ;
- la **tonalité** : tonique, mode, confiance, alternatives, chroma, stabilité dans le temps.

Il ne fait rien d’autre. Genre, signature rythmique, accords, structure, stems et paroles **ne sont pas** estimés. Quand le signal ne permet pas de conclure, le résultat est `unavailable` avec une raison, jamais une valeur par défaut.

> Ce sont des **estimations algorithmiques**. Elles sont validées sur des signaux synthétiques de vérité terrain connue, et **mesurées sur un corpus réel annoté de 59 extraits** (guitare, boucles, piano ; voir `MUSICAL_BENCHMARK.md`) : tempo juste à ±4 % environ 7 fois sur 10, tonalité exacte environ 1 fois sur 2. Aucun morceau pop/rap mixé avec voix n’a encore été évalué (voir « Fiabilité mesurée » et « Limites »).

## Bibliothèques

| Paquet | Version | Usage |
| --- | --- | --- |
| `librosa` | 0.11.0 | spectrogramme mel, enveloppe d’onsets, CQT/chroma, estimation de l’accordage, `beat_track` |
| `scipy` | 1.18.1 | détection de pics, filtres (dépendance de librosa, utilisée directement) |
| `soundfile` | 0.14.0 | lecture du WAV préparé (libsndfile embarquée dans la roue) |
| `numba` | 0.68.1 | compilation JIT des noyaux librosa ; cache précompilé dans l’image (`NUMBA_CACHE_DIR`) |
| `numpy` | 2.3.5 | déjà présent |

Aucun modèle appris, aucun téléchargement à l’exécution.

## Modules (`backend/app/analysis/`)

| Fichier | Rôle |
| --- | --- |
| `features.py` | lecture du WAV ; calcul **une seule fois** des descripteurs partagés : enveloppe d’onsets, chromagramme CQT, accordage, RMS, détection du silence |
| `tempo.py` | tempo global, candidats, ambiguïtés, tempo local, segments de tempo |
| `beats.py` | grille rythmique, stabilité (complète le résultat du tempo), densité d’onsets |
| `key.py` | tonalité (Krumhansl–Schmuckler), alternatives, stabilité par fenêtres, segments locaux |
| `engine.py` | orchestration, isolation des échecs, statut global, document versionné, `warmup()` |
| `schemas.py` | contrat JSON v1 (Pydantic) : sert à l’OpenAPI et à la validation |

Les descripteurs sont calculés **par blocs de 60 s** (avec recouvrement pour la CQT) : la mémoire reste bornée et la progression est réelle.

## Algorithmes et paramètres

### Descripteurs partagés

- **Enveloppe d’onsets** : spectrogramme mel (n_fft 2048, hop 256, soit 86,1 trames/s ; 128 bandes), en dB, flux spectral positif moyenné sur les bandes. C’est la définition de `librosa.onset.onset_strength`, recalculée par blocs ; un test vérifie l’écart maximal < 1e-4 avec la version d’un seul tenant.
- **Chromagramme** : CQT à 36 bins/octave, hop 2048 (≈ 93 ms), sans normalisation par trame, replié sur 12 classes. L’accordage est estimé sur les 60 s centrales (`estimate_tuning`) et compensé : une source désaccordée de +35 cents reste correctement analysée.
- **Silence** : RMS global < 1e-4. Dans ce cas, toutes les analyses répondent `SILENT`.

### Tempo (`tempo.py`)

1. Enveloppe d’onsets désaccentuée (moyenne glissante de 1 s retranchée), puis autocorrélation par FFT, corrigée du biais et normalisée (valeur 1 au décalage nul).
2. Pics entre **30 et 300 BPM**, position affinée par interpolation parabolique.
3. Score = **peigne métrique** × a priori log-normal centré sur **120 BPM** (écart-type 1 octave). Le peigne (1.1.0) est la moyenne de l’autocorrélation à 1, 2, 3 et 4 fois la période du candidat (multiples disponibles seulement ; autocorrélation calculée jusqu’à 4 × la période maximale), plus 0,25 × sa valeur à la demi-période. Un vrai tempo est confirmé par ses multiples ; un pic de figure pointée (rapport 4/3 ou 2/3) ne l’est pas. Le meilleur score donne le tempo.
4. **Ambiguïté moitié/double** : le tempo ×2 ou ×½ est listé en alternative si son score (peigne × a priori) atteint au moins **0,7** fois le meilleur. On ne tranche pas arbitrairement : `ambiguous = true` et les alternatives sont exposées.
5. **Tempo local** : même estimation sur des fenêtres de 8 s (pas de 2 s), ramenée à l’octave du tempo global. Une médiane glissante détecte les **changements soutenus > 5 %** (segments). Chaque segment qui s’écarte du tempo global est ensuite **validé** (1.1.0) : il n’est conservé que si le peigne du nouveau tempo, sur la section, vaut au moins **1,5 ×** celui du tempo global (`CHANGE_EVIDENCE`) ; sinon il revient au tempo global et les segments égaux adjacents fusionnent (vrai changement 100 → 130 : rapport ≈ 2,4 ; segments parasites du corpus : ≈ 1,1). S’il reste plusieurs segments, l’octave est rechoisie sur toute la courbe et le tempo principal devient celui du segment le plus long (`bpmSource = "local-tempo"`).
6. Garde-fous, qui rendent le tempo `unavailable` :
   - `NO_ONSETS` : le 99ᵉ centile de l’enveloppe est < **0,5 dB**. Cas d’un son tenu ou d’une sinusoïde : l’autocorrélation normalisée y verrait une « pulsation parfaite » dans des fluctuations infimes. Mesures : sinusoïdes < 0,12 dB, cadences d’accords ≈ 2 dB, batterie > 10 dB.
   - `NO_CLEAR_PULSE` : la clarté (valeur d’autocorrélation au pic) est < **max(0,08 ; 3/√N)**, N étant le nombre de trames. C’est le plancher de bruit de l’autocorrélation : sans lui, un bruit blanc de 5 s donnait un tempo.
   - `NO_PULSE` : aucun pic.

### Grille rythmique (`beats.py`)

1. `librosa.beat.beat_track` (programmation dynamique, Ellis 2007), **tightness 400** (100 en 1.0.0 ; balayage sur le split dev du corpus réel : F 0,40 → 0,49), initialisé au tempo estimé. Si le tempo varie, la courbe de tempo local lui est passée trame par trame.
2. Chaque temps est recalé sur le maximum local de l’enveloppe à ±2 trames (±23 ms), avec interpolation parabolique. Les temps sont donnés en **secondes absolues** (0,1 ms près), indépendamment de toute résolution d’affichage, et restent strictement croissants (deux temps recalés sur le même pic n’en font qu’un ; correctif 1.1.0).
3. Statistiques des intervalles (IBI) : moyenne, médiane, écart-type, min, max.
   - **gigue** = MAD/médiane, mesurée sur un second suivi souple (tightness 100) : la grille rigide lisse les écarts et masquerait une pulsation irrégulière ;
   - **régularité** = 1 − gigue/0,12 (bornée entre 0 et 1) ;
   - **dérive** = (P90 − P10)/médiane de la courbe de tempo local.
4. **Stabilité** (distincte de la confiance) :
   - `irregular` : gigue ≥ 6 % ;
   - `variable` : dérive ≥ 6 % ou plusieurs segments ;
   - `stable` : gigue < 4 % ;
   - `undetermined` : moins de 8 temps.
5. Si la pulsation est stable, le BPM est affiné par régression linéaire des temps sur leur indice, sans changer de niveau métrique (±4 % au plus). On obtient `bpmSource = "beat-regression"` et l’estimation brute est conservée dans `bpmEstimate`.
6. **Densité rythmique** : onsets par seconde, global et par fenêtres de 10 s.
7. **Signature et temps forts** : non estimés (`meter.status = "unavailable"`, `NOT_IMPLEMENTED`) ; la fiabilité obtenue était insuffisante.

### Tonalité (`key.py`)

1. **Profil de hauteurs** : moyenne des trames du chroma normalisées (somme = 1), pondérée par la racine de leur énergie. Les trames < 1 % de l’énergie médiane sont ignorées.
2. **Corrélation de Pearson** avec les 24 profils de **Krumhansl–Kessler (1982)** ; la meilleure corrélation (r₁) donne la tonalité. Les profils de Sha’ath (Essentia) ont été essayés en 1.1 : meilleurs sur le split dev (MIREX 0,50 → 0,67) mais moins bons sur test (0,55 → 0,50), donc rejetés.
3. **Indéterminée** (`unavailable`) si :

   | Raison | Condition |
   | --- | --- |
   | `NO_HARMONIC_CONTENT` | entropie normalisée du profil > 0,985 (bruit, percussions) |
   | `NOT_ENOUGH_NOTES` | moins de 4 classes de hauteur à ≥ 5 % de l’énergie (note isolée, intervalle) |
   | `LOW_CONFIDENCE` | r₁ < 0,5 ou indice de confiance < 0,2 |
   | `UNSTABLE_KEY` | sur au moins 3 fenêtres concluantes, moins de 34 % donnent la tonalité globale (modulation, harmonie très mobile) ; les **segments locaux** restent fournis |

4. **Stabilité** : même estimation sur des fenêtres de 20 s (pas de 10 s). On en tire l’accord, c’est-à-dire la part des fenêtres concluantes qui donnent la tonalité globale. Entre 34 % et 60 % d’accord, l’indice de confiance est réduit en proportion. Les segments sont des plages d’au moins 2 fenêtres consécutives identiques.
5. **Alternatives** : candidats à moins de 0,15 de r₁, avec leur relation : `relative` (Do majeur / La mineur), `parallel` (Do majeur / Do mineur), `fifth`. Le chroma (12 valeurs) et les 5 meilleurs candidats sont toujours exposés.

## Ce que signifie « confiance »

Les deux indices sont **heuristiques et non calibrés : ce ne sont pas des probabilités**. Un 0,8 ne signifie pas « 80 % de chances d’être juste ». Ils ordonnent des résultats et commandent les seuils d’indétermination.

- **Tempo** : clarté de la pulsation, c’est-à-dire l’autocorrélation normalisée au tempo retenu (≈ 1 pour un métronome, ≈ 0 pour du bruit). Niveaux : `high` ≥ 0,5, `medium` ≥ 0,25, `low` ≥ 0,08, sinon `insufficient` (tempo indisponible).
- **Tonalité** : `0,5 × clip((r₁ − 0,5)/0,4) + 0,5 × clip((r₁ − r₂)/0,15)`. Le premier terme mesure l’ajustement au profil, le second l’écart avec la 2ᵉ tonalité. Niveaux : `high` ≥ 0,65, `medium` ≥ 0,4, `low` ≥ 0,2, sinon `insufficient`.

L’interface n’affiche **que le niveau en mots**, jamais de pourcentage, et précède les tempos de « ≈ ». Depuis la mission 03 bis, les mots décrivent ce que l’indice mesure réellement :

- tempo : « Pulsation nette / moyenne / faible ». Sur le corpus réel, le niveau ne prédit **pas** la justesse du BPM (Acc1 : élevé 75 %, moyen 82 %, faible 70 %) ; il dit seulement si la pulsation est marquée ;
- tonalité : « Indice élevé / moyen / faible ». Le niveau faible discrimine (25 % d’exactes), le niveau élevé plafonne à 60 % d’exactes.

## Statuts et isolation des échecs

- **Statut d’une analyse** :
  - `completed` ;
  - `unavailable` : aucune réponse honnête possible, avec une `reason` ;
  - `failed` : erreur de calcul (`ANALYSIS_ERROR`, `ANALYSIS_TIMEOUT`, `ANALYSIS_AUDIO_UNREADABLE`…).
- **Statut global** :
  - `completed` : tempo, grille et tonalité sont tous terminés ;
  - `partial` : au moins l’un d’eux est terminé ;
  - `unavailable` : aucun n’est terminé et aucun n’a échoué ;
  - `failed` : sinon.
- Chaque analyse est isolée : une exception dans la tonalité n’annule pas un tempo réussi (test `test_key_failure_keeps_tempo_and_job`).
- Dans le pipeline, une erreur du moteur **ne fait jamais échouer le job** : les mesures techniques restent disponibles. Seules l’annulation et la limite de temps Celery interrompent le job.
- **Budget de temps** : `MUSICAL_ANALYSIS_TIMEOUT_SECONDS` (300 s par défaut). Il est vérifié entre les blocs de calcul ; au-delà, l’analyse passe en `failed` / `ANALYSIS_TIMEOUT`.

## Intégration au pipeline

Après `prepare`, cinq étapes réelles avec leur poids dans la progression :

| Étape | Poids | Opération |
| --- | --- | --- |
| `musical_features` | 3 | descripteurs ; progression réelle par bloc |
| `tempo_detection` | 0,5 | tempo |
| `beat_grid` | 0,5 | grille, stabilité, densité |
| `key_detection` | 0,5 | tonalité |
| `persist_analysis` | 0,3 | insertion dans `musical_analyses` (conditionnée au job toujours en cours) |

- Événements SSE : `stage_*` pour chaque étape. Les `insight` sont `Tempo` (« ≈ 100 BPM · confiance élevée · ou 200 »), `Temps détectés` et `Tonalité` (« La mineur · confiance moyenne »), ou « Indéterminé(e) ».
- `job.result.analysis` contient un résumé (id, statut, tempo, tonalité). Le rapport complet est dans la table.

## Persistance et format

- **Table** `musical_analyses` (migration `0002`) : `id`, `project_id`, `audio_asset_id`, `job_id` (SET NULL), `engine_name`, `engine_version`, `schema_version`, `status`, `duration_ms`, `tempo` / `beats` / `key` / `extra` (JSON/JSONB), `created_at`.
- **Une ligne par calcul** : un recalcul (nouveau job ou nouvelle version du moteur) ajoute une ligne et n’écrase jamais les précédentes.
- Suppression en cascade avec le fichier audio et le projet.

Contrat JSON v1 : `backend/app/analysis/schemas.py`, routes dans `API_CONTRACTS.md`. Les champs inconnus sont ignorés en lecture : un moteur plus récent peut ajouter des clés sans casser un client v1. Tout changement incompatible incrémente `schemaVersion`.

## Validation (signaux synthétiques)

`backend/tests/test_analysis.py` (43 tests, dont 3 ajoutés en 1.1.0 : beats strictement croissants, segment parasite fusionné, figure pointée) et `test_musical_pipeline.py` (8 tests), avec les générateurs de `tests/synth.py`. Tolérances :

| Cas | Attendu |
| --- | --- |
| Clics 60, 90, 120, 140 BPM (30 s) | BPM à ±1 %, confiance élevée, stable ; F-mesure des temps ≥ 0,95 à ±70 ms, erreur médiane < 25 ms |
| Batterie 90 et 120 BPM | BPM à ±1 %, F-mesure ≥ 0,95 |
| Batterie 70 BPM (charleston en croches) | `ambiguous`, 70 et 140 tous deux proposés |
| Changement 100 → 130 BPM | 2 segments à ±3 %, changement à ±4 s, `variable`, F-mesure ≥ 0,9 |
| Clics avec gigue ±50 ms | `irregular`, confiance non élevée |
| Silence, bruit (5 à 60 s), sinusoïdes (dont 220 Hz × 120 s) | tempo `unavailable` |
| 9 tonalités majeures et mineures (cadences + mélodie) | tonique et mode exacts, confiance élevée, 2ᵉ candidat proche (quinte, relative, homonyme) mais à > 0,15 |
| +35 cents de désaccord | tonalité exacte, accordage mesuré entre 25 et 45 cents |
| Morceau complet (batterie + accords, 96 BPM, La mineur) | tempo, grille et tonalité exacts |
| Bruit, batterie seule, sinusoïde, silence | tonalité `unavailable` avec la bonne raison |
| Do majeur 45 s puis La majeur 45 s | `UNSTABLE_KEY`, segments locaux Do puis La |
| Exception dans la tonalité / fichier illisible / audio < 1 s | tempo conservé et statut `partial` / `failed` propre / pas d’exception |

Mesures observées sur ces signaux :

- précision des temps de 97 à 100 % à ±70 ms ;
- latence systématique d’environ +10 ms sur les clics et +15 ms sur la batterie, soit environ une trame de l’enveloppe ; elle est documentée, pas corrigée.

L’e2e API vérifie aussi deux parcours de bout en bout :

- une sinusoïde de 120 s reste « Indéterminé » ;
- un morceau généré en JavaScript (`e2e/synth-song.cjs` : batterie 100 BPM, cadences en La mineur) donne « ≈ 100 BPM » (ambiguïté avec 200 signalée), « La mineur », la grille et la navigation temps par temps.

## Fiabilité mesurée (corpus réel, 1.1.0)

Détails, protocole et limites : `MUSICAL_BENCHMARK.md`. Split test (37 extraits tenus à l’écart du réglage), 1.0.0 → 1.1.0 :

| Mesure | 1.0.0 | 1.1.0 |
| --- | --- | --- |
| Tempo à ±4 % (Acc1, indéterminés comptés faux) | 51 % | 68 % |
| Tempo à ±4 % à l’octave près (Acc2) | 73 % | 84 % |
| Couverture du tempo | 97 % | 92 % |
| F-mesure des temps à ±70 ms | 0,53 | 0,60 |
| Tonalité, score MIREX (indéterminés = 0) | 0,55 | 0,55 |
| Faux changements de tempo | 4 / 30 | 0 / 30 |

Points faibles mesurés :

- classique en rubato (tempo juste 36 %, souvent `NO_CLEAR_PULSE` ou croche au lieu de noire) ;
- jazz/swing rapide (moitié du tempo) ;
- grattage accentué sur les contretemps (grille juste en période, décalée d’un demi-temps) ;
- tonalité du funk (accords de 7ᵉ, mixolydien) et des solos monodiques ;
- tonalité affirmée sur 3 boucles de percussions sur 9.

## Performances mesurées

Mesures sur une machine à 4 cœurs, sur un signal synthétique (batterie + accords).

Moteur seul, cache numba chaud :

| Durée | Moteur | dont descripteurs | Pic mémoire ajouté |
| --- | --- | --- | --- |
| 30 s | 0,18 s | 0,17 s | +41 Mo |
| 2 min | 0,65 s | 0,59 s | +109 Mo |
| 5 min | 0,98 s | 0,91 s | +168 Mo |
| 20 min (max.) | 4,2 s | 3,9 s | +429 Mo |

Job complet dans Docker, FLAC 44,1 kHz stéréo, du `job_started` au `job_completed` :

| Durée | Job complet | Étapes musicales | Pic mémoire du worker |
| --- | --- | --- | --- |
| 30 s | 0,7 s | 0,24 s | ≈ 360 Mio |
| 2 min | 1,4 s | 0,48 s | — |
| 5 min | 3,4 s | 1,23 s | ≈ 370 Mio |
| 20 min | 12,5 s | 3,8 s | ≈ 870 Mio |

- La mémoire du worker est échantillonnée par `docker stats` toutes les ~2 s ; le job de 2 min, trop court, n’a pas été capturé.
- Sur 20 min, l’étape la plus longue reste la loudness ffmpeg (5,8 s).
- **Premier job d’un worker** : environ 3 s de compilation numba restante (21 s sans le cache précompilé dans l’image).
- **1.1.0** : surcoût d’environ +0,15 s sur 20 min (autocorrélation plus longue pour le peigne, second suivi pour la gigue) ; les descripteurs dominent toujours (3,4 s), mémoire inchangée. Voir `MUSICAL_BENCHMARK.md` › Performances.
- **Concurrence** : avec `WORKER_CONCURRENCY=2` (défaut), prévoir environ 1 Go de RAM de marge par processus pour des fichiers de 20 min. Les descripteurs utilisent un seul cœur par job.

## Limites connues

- **Évaluation réelle limitée** : 59 extraits (guitare seule, boucles, piano), aucun morceau mixé complet avec voix. Les chiffres de « Fiabilité mesurée » ne se transposent pas tels quels à de la pop ou du rap produits.
- **Tempo** :
  - les erreurs d’octave restent possibles ; elles sont signalées par `ambiguous`, mais le choix principal dépend de l’a priori à 120 BPM ;
  - la musique sans attaques nettes (nappes, rubato, classique) donne souvent `unavailable` ;
  - le swing et les mesures composées ne sont pas modélisés.
- **Grille** :
  - pas de premier temps ni de signature ;
  - latence d’environ une trame (10 à 15 ms) ;
  - les changements de tempo brusques ne sont détectés qu’à la résolution des fenêtres (8 s).
- **Tonalité** :
  - Krumhansl–Kessler est biaisé vers la musique tonale occidentale ;
  - modes (dorien, mixolydien…), musique modale ou atonale et harmonie jazz : résultat souvent `unavailable` ou relative/quinte confondues ;
  - les profils ne gèrent pas les tempéraments non égaux.
- Version **locale uniquement** : pas d’authentification ni de quotas. Ne pas exposer publiquement.

## Ajouter un moteur

1. Écrire une fonction `Features → dict`. Elle renvoie toujours un `status` (`completed` / `unavailable` + `reason` + `message`) et ne remplace jamais une donnée manquante par une valeur par défaut.
2. L’appeler via `engine.guarded` dans `analyze_file`, et via `_run_analysis` dans une nouvelle étape de `pipeline/runner.py`. Déclarer la `StepDef` (avec son poids) dans `pipeline/steps.py`, puis retirer le moteur de `FUTURE_ENGINES`.
3. Décrire la sortie dans `analysis/schemas.py`. Pour un résultat volumineux (stems, transcription), stocker un fichier dérivé dans MinIO et sa clé en JSON.
4. Ajouter le poids et le `StageId` côté frontend (`src/services/jobs/apply-event.ts`, `src/types/project.ts`), puis le mapper.
5. Tests : signaux de vérité terrain connue, cas indéterminés, isolation des échecs.
6. Incrémenter `ENGINE_VERSION`, et `SCHEMA_VERSION` si le contrat change.
