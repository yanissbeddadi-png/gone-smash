# SONAR DJ — Phase 1a : analyse (mesure, phrases, énergie, Camelot) — plan d'implémentation

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal :** faire passer le moteur musical de 1.1.0 à 1.2.0. Il ajoute le premier temps de mesure avec la signature (4/4, 3/4), les limites de phrases, la courbe d'énergie par mesure, les sections (intro, montée, pleine, break, outro) et la notation Camelot. Tout est évalué là où des références ouvertes existent.

**Architecture :**
- **Trois nouveaux modules** dans `backend/app/analysis/` (`meter.py`, `phrases.py`, `energy.py`). Ils sont branchés après la grille des temps.
- **Mêmes descripteurs** : ils partent de ceux calculés une seule fois dans `features.py`, enrichis de MFCC et d'énergies par bande issues du spectrogramme mel déjà calculé.
- **Résultats additifs.** Ils sont stockés dans `musical_analyses.extra` (`meter`, `structure`) et exposés par un nouvel endpoint `GET /analyses/{id}/structure`.
- **Ce qui ne change pas** : tempo, beats et tonalité restent identiques bit à bit à la 1.1.0. Seule exception, le champ ajouté `camelot` dans la tonalité.

**Tech Stack :** Python 3.13, librosa 0.11 / numpy / scipy, FastAPI + pydantic 2, Celery, pytest, ruff, mypy ; banc d'essai `sonar_bench` (mir_eval) ; front Next.js/TypeScript (identifiants d'étapes seulement).

**Spec :** `sonar/docs/superpowers/specs/2026-12-07-sonar-dj-set-builder-design.md` (§ 5.2, 5.6, 5.7 phase 1a, 5.8–5.9).

## Global Constraints

**Ne rien casser ni changer de l'existant**
- Ne supprimer aucune fonctionnalité existante.
- Ne casser aucune API existante. Les ajouts sont additifs. `BeatsResult.meter` reste `None`. `PRIMARY = ("tempo","beats","key")` ne change pas, donc le statut global calculé reste le même.
- Pas de migration Alembic : `extra` (JSON) suffit.
- Aucune dépendance nouvelle : librosa, numpy, scipy et mir_eval sont déjà installés.

**Règles du moteur**
- `ENGINE_VERSION = "1.2.0"`, `SCHEMA_VERSION` reste `1`.
- Estimations seulement : statut `unavailable` avec un `reason` stable si le résultat n'est pas concluant. Jamais de signature, de phase ou de tonalité forcée.
- Les `confidence.score` sont des indices heuristiques non calibrés, jamais des probabilités ni des pourcentages.
- Aucune donnée musicale inventée.
- La table `musical_analyses` n'est jamais écrasée.

**Banc d'essai**
- Seuils réglés sur le split **dev** uniquement. Le split **test** est lancé une seule fois, à la fin.
- Les références du banc d'essai ne sont jamais modifiées. `benchmark/manifest.json` reste identique octet pour octet.
- Les résultats v1.0.0 et v1.1.0 restent intacts ; les nouveaux résultats sont versionnés.
- Aucun audio dans Git ; aucun audio commercial téléchargé. Les morceaux du propriétaire ne servent pas à l'évaluation.

**Périmètre et livraison**
- Ne modifier que `sonar/` : GONE SMASH n'est pas touché.
- Aucun secret commité.
- Pousser uniquement sur `claude/sonar-frontend-build-dzjnpm`.
- Commits avec les lignes `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>` et `Claude-Session: https://claude.ai/code/session_016moPhx86WFUjjdLKC9y8fP`.

**Conventions**
- Codes API en anglais, comme l'existant : rôles `intro`, `build`, `main`, `break`, `outro`. Le libellé français (montée, pleine) viendra en phase 1b.
- Le 2/4 est rangé avec le 4/4. Le 6/8, le 5/4 et le 7/8 sont hors périmètre et donnent `unavailable`.

## Review Focus

1. **Boucle de percussions aux accents égaux** (clics identiques) : la mesure doit être `unavailable / WEAK_ACCENTS`, jamais un 4/4 forcé. Test dans la tâche 3.
2. **Ambiguïté de demi-mesure en 4/4** (phase p contre p+2) : la phase retenue est juste sur un signal sans ambiguïté, et l'autre est donnée en `alternative`. Test dans la tâche 3.
3. **Changement de tempo ou passage où la phase bascule** : le niveau de confiance ne doit pas être `high`, et la zone doit apparaître dans `uncertainZones`. Test dans la tâche 3.
4. **Morceau qui commence par 8 s de silence ou de nappe sans temps** : aucun premier temps placé avant le premier temps détecté, et les mesures commencent au premier temps fort. Test dans la tâche 3.
5. **Analyse ancienne (1.1.0) lue par le nouvel endpoint** : réponse 200 avec `meter` en `NOT_IMPLEMENTED` et `structure` en `unavailable / NOT_COMPUTED`, pas d'erreur 500. Test dans la tâche 6.

---

### Task 1 : descripteurs supplémentaires (MFCC, énergies par bande)

**Files :**
- Modify : `sonar/backend/app/analysis/features.py`
- Test : `sonar/backend/tests/test_features_extra.py`

**Interfaces :**
- Produces :
  - `Features` reçoit trois champs à défaut vide, ajoutés en fin de dataclass pour que les constructions positionnelles existantes restent valides :
    - `mfcc: np.ndarray` (13, n) ;
    - `band_energy: np.ndarray` (3, n), puissance linéaire des bandes basse (< 150 Hz), médium (150–4 000 Hz) et aigu (> 4 000 Hz) ;
    - `n` = nombre de trames d'onsets, au pas `HOP`.
  - Constantes `LOW_HZ = 150.0`, `HIGH_HZ = 4000.0`, `N_MFCC = 13`.
  - `onset_envelope` devient `spectral_frames(y, sr, progress) -> tuple[np.ndarray, np.ndarray, np.ndarray]` et renvoie `(onset_env, mfcc, band_energy)`. On garde `onset_envelope(y, sr, progress) -> np.ndarray` comme mince enveloppe qui renvoie seulement `onset_env`.

- [ ] **Step 1 : écrire les tests qui échouent**

```python
def test_onset_env_unchanged():           # bit à bit identique à librosa sur 20 s de synth.drum_pattern(120, 20)
    y, _ = synth.drum_pattern(120, 20.0)
    env, mfcc, bands = features.spectral_frames(y, synth.SR)
    ref = librosa.onset.onset_strength(y=y, sr=synth.SR, hop_length=features.HOP)
    np.testing.assert_allclose(env, ref, rtol=1e-5, atol=1e-5)
    assert mfcc.shape == (13, len(env)) and bands.shape == (3, len(env))

def test_band_energy_separates_kick_and_hat():   # grosse caisse seule → bande basse dominante ; charleston seul → aigu
def test_extract_populates_new_fields(tmp_path): # extract() remplit mfcc/band_energy ; silence → tableaux vides
```

- [ ] **Step 2 : lancer et vérifier l'échec.** `cd sonar/backend && .venv/bin/pytest tests/test_features_extra.py -v` → FAIL (`spectral_frames` absent).
- [ ] **Step 3 : implémenter `spectral_frames`** dans la boucle par blocs existante. Calculer les énergies par bande à partir de `mel` (somme des bandes mel selon leur fréquence centrale `librosa.mel_frequencies(N_MELS+2)[1:-1]`) et les MFCC avec `librosa.feature.mfcc(S=s_db, n_mfcc=N_MFCC)`. L'appel `onset_strength` reste inchangé.
- [ ] **Step 4 : lancer les tests.** `.venv/bin/pytest tests/test_features_extra.py tests/test_analysis.py -v` → PASS ; les 98 tests existants (`.venv/bin/pytest`) passent toujours.
- [ ] **Step 5 : commit.** `SONAR moteur : descripteurs MFCC et énergies par bande (sans effet sur tempo/beats/tonalité)`.

### Task 2 : signaux de test à structure connue

**Files :**
- Modify : `sonar/backend/tests/synth.py`
- Test : `sonar/backend/tests/test_synth_structure.py`

**Interfaces :**
- Produces :
  - `bar_track(bpm: float, beats_per_bar: int, bars: int, offset: float = 0.5, first_downbeat_beat: int = 0, tonic: int = 9, mode: str = "minor") -> tuple[np.ndarray, np.ndarray, np.ndarray]`. Renvoie `(y, beat_times, downbeat_times)`.
    - Sur le premier temps : grosse caisse forte et changement d'accord.
    - Sur les autres temps : grosse caisse plus faible, caisse claire sur les temps 2 et 4 en 4/4, charleston sur tous les temps.
    - `first_downbeat_beat` décale le premier temps fort de 0 à `beats_per_bar-1` temps après le début.
  - `sectioned_track(bpm: float, layout: list[tuple[str, int]], tonic: int = 9) -> tuple[np.ndarray, list[float], np.ndarray]`. Renvoie `(y, section_start_times, downbeat_times)`.
    - `layout` est une liste de `(role, bars)` avec les rôles :
      - `intro` : charleston et accords doux, sans grosse caisse ;
      - `build` : batterie dont le gain monte linéairement de 0,2 à 1 ;
      - `main` : batterie complète, basse et accords ;
      - `break` : accords seuls, sans percussion ;
      - `outro` : comme `intro`.
  - `flat_clicks(bpm: float, duration: float) -> np.ndarray` : clics identiques sur chaque temps, sans aucun accent.

- [ ] **Step 1 : test qui échoue.** `test_bar_track_downbeats_every_n_beats` vérifie que `downbeat_times == beat_times[first_downbeat_beat::beats_per_bar]`. `test_sectioned_track_boundaries` vérifie que les débuts de section valent `cumsum(bars) * beats * 60/bpm + offset`.
- [ ] **Step 2 : lancer.** `.venv/bin/pytest tests/test_synth_structure.py -v` → FAIL.
- [ ] **Step 3 : implémenter** avec `kick`, `snare`, `hat`, `place`, `tone` et `chord_progression` existants.
- [ ] **Step 4 : lancer.** → PASS.
- [ ] **Step 5 : commit.** `SONAR tests : signaux synthétiques à mesure et sections connues`.

### Task 3 : `meter.py`, premier temps et signature

**Files :**
- Create : `sonar/backend/app/analysis/meter.py`
- Test : `sonar/backend/tests/test_meter.py`

**Interfaces :**
- Consumes : `Features` (tâche 1) ; le dict `beats` renvoyé par `beats.track` (`status`, `times`) ; helpers de la tâche 2.
- Produces : `estimate(features: Features, beats: dict[str, Any]) -> dict[str, Any]`, qui renvoie (camelCase) :

```
{status: "completed"|"unavailable", reason?, message?,
 beatsPerBar: 4|3, signature: "4/4"|"3/4", phase: int,      # index dans beats.times du 1er premier-temps
 downbeats: list[float], barCount: int,
 confidence: {score: float, level: "high"|"medium"|"low"},
 alternative: {beatsPerBar: int, phase: int, score: float} | None,
 stability: {agreement: float, windowsAnalyzed: int, windowsTotal: int},
 uncertainZones: list[{start: float, end: float, reason: "PHASE_DISAGREEMENT"}],
 method: {...constantes}}
```

  - Codes `reason` : `NO_BEATS` (beats non `completed`), `NOT_ENOUGH_BARS` (moins de `MIN_BARS = 8` mesures pour 4/4), `WEAK_ACCENTS`.

- [ ] **Step 1 : écrire les tests qui échouent** :

```python
@pytest.mark.parametrize("first", [0, 1, 2, 3])
def test_4_4_phase_found(first):  # bar_track(124, 4, 32, first_downbeat_beat=first) → beatsPerBar 4, downbeats à ±70 ms des vrais pour ≥ 90 %
def test_3_4_found():             # bar_track(150, 3, 32) → beatsPerBar 3, signature "3/4"
def test_flat_clicks_weak_accents():   # flat_clicks(120, 60) → status unavailable, reason WEAK_ACCENTS
def test_too_short_not_enough_bars():  # bar_track(120, 4, 5) → unavailable NOT_ENOUGH_BARS
def test_no_beats():                   # beats {"status": "unavailable"} → unavailable NO_BEATS
def test_half_bar_alternative():       # 4/4 net : alternative.phase == (phase + 2) % 4 ou alternative.beatsPerBar == 3
def test_phase_flip_flags_zone():      # concat de bar_track(phase 0, 16 mesures) + bar_track(phase 2, 16 mesures) → uncertainZones non vide et level != "high"
def test_silent_intro_no_early_downbeat():  # 8 s de silence + bar_track → downbeats[0] >= premier beat détecté
```

- [ ] **Step 2 : lancer.** `.venv/bin/pytest tests/test_meter.py -v` → FAIL.
- [ ] **Step 3 : implémenter.** L'algorithme n'est pas déterminé par les tests, le voici :
  1. **Descripteurs par temps** i, sur l'intervalle `[t_i, t_{i+1})` :
     - `onset` = max de l'enveloppe à ±2 trames de `t_i` ;
     - `low` = moyenne de `band_energy[0]` sur le premier quart de l'intervalle (en log) ;
     - `harm` = distance cosinus entre le chroma moyen du temps i et celui du temps i−1 ;
     - `timbre` = distance euclidienne des MFCC moyens entre i et i−1.
  2. Centrer-réduire chaque descripteur de façon robuste (médiane/MAD), puis le borner à ±3.
  3. `accent_i = Σ W_d·desc_d`, avec les poids initiaux `W = {"onset": 0.2, "low": 0.3, "harm": 0.3, "timbre": 0.2}`. Pas de règle « grosse caisse = premier temps ».
  4. Pour m ∈ (4, 3) et p ∈ [0, m) : t de Welch entre `accent[i ≡ p mod m]` et le reste. Garder le meilleur couple ; l'alternative est le meilleur des autres.
  5. `margin = t_best − t_alt`. Résultat `unavailable / WEAK_ACCENTS` si `t_best < T_MIN = 2.0` ou `margin < MARGIN_MIN = 0.5`.
  6. `score = clip(margin / MARGIN_FULL, 0, 1)` avec `MARGIN_FULL = 4.0`. Niveaux : `high` ≥ 0.65, `medium` ≥ 0.4, sinon `low`.
  7. **Fenêtres** de 16 mesures, pas de 8 : meilleure phase locale pour le m retenu. `agreement` = part des fenêtres d'accord avec la phase globale ; les fenêtres en désaccord vont dans `uncertainZones`. Si `agreement < 0.5`, le niveau est plafonné à `low`.

  Toutes ces constantes sont des valeurs de départ, réglées en tâche 7 sur dev uniquement.
- [ ] **Step 4 : lancer.** → PASS ; `ruff check . && mypy app` propres.
- [ ] **Step 5 : commit.** `SONAR moteur : premier temps de mesure et signature (meter.py)`.

### Task 4 : `phrases.py` et `energy.py`, phrases, énergie et sections

**Files :**
- Create : `sonar/backend/app/analysis/phrases.py`, `sonar/backend/app/analysis/energy.py`
- Test : `sonar/backend/tests/test_structure.py`

**Interfaces :**
- Consumes : `Features` ; le dict `meter` (tâche 3) avec `downbeats` ; helpers `sectioned_track`, `bar_track`.
- Produces :
  - `phrases.estimate(features, meter: dict) -> dict` renvoie :
    `{status, reason?, boundaries: list[{bar: int, time: float, strength: float}], grid: {periodBars: int, offsetBars: int, share: float} | None, method}`.
    - Codes `reason` : `NO_DOWNBEATS`, `NOT_ENOUGH_BARS` (moins de 16 mesures).
  - `energy.estimate(features, meter: dict, phrases: dict) -> dict` renvoie :
    `{status, reason?, curve: list[{bar: int, start: float, energy: float}], sections: list[{start: float, end: float, startBar: int, endBar: int, role: "intro"|"build"|"main"|"break"|"outro", energy: float}], method}`.
    - `energy` est une valeur de 0 à 1, **relative au morceau**.
    - `sections` vaut `[]` si `phrases.status != "completed"`.
    - Code `reason` : `NO_DOWNBEATS`.

- [ ] **Step 1 : tests qui échouent** :

```python
LAYOUT = [("intro", 16), ("build", 8), ("main", 32), ("break", 16), ("main", 32), ("outro", 16)]
def test_phrase_boundaries_on_sections():   # chaque début de section (sauf 0) a une limite à ±1 mesure
def test_phrase_grid_8_or_16():             # grid.periodBars in (8, 16) et share ≥ 0.7
def test_section_roles():                   # rôles prédits, après fusion des voisins identiques == ["intro","build","main","break","main","outro"]
def test_energy_curve_monotonic_in_build(): # énergie croissante (Spearman > 0.8) sur les mesures de la section build
def test_short_track_not_enough_bars():     # bar_track(120, 4, 10) → phrases unavailable NOT_ENOUGH_BARS ; energy completed (courbe) avec sections []
def test_no_downbeats():                    # meter unavailable → phrases et energy unavailable NO_DOWNBEATS
```

- [ ] **Step 2 : lancer.** `.venv/bin/pytest tests/test_structure.py -v` → FAIL.
- [ ] **Step 3 : implémenter.**
  - **Phrases.**
    1. Matrice par mesure : chroma moyen normalisé L2 (12), MFCC moyens (13), log des énergies par bande (3). Standardiser chaque dimension.
    2. Matrice d'autosimilarité cosinus, puis nouveauté de Foote avec un noyau en damier gaussien de demi-largeur 4 mesures.
    3. Pics = maxima locaux sur ±2 mesures et au-dessus de `médiane + NOVELTY_K·MAD`, avec `NOVELTY_K = 1.0`.
    4. Grille : pour P ∈ (32, 16, 8, 4) et o ∈ [0, P), calculer la part des limites (pondérées par leur force) où `(bar − o) % P == 0`. Retenir le plus grand P dont la part est ≥ 0.7 et qui compte au moins 3 limites ; sinon `None`.
  - **Énergie.**
    1. Par mesure : RMS en dB tirée de la somme des bandes, part de basses `low/total`, moyenne de l'enveloppe d'onsets.
    2. Normaliser chaque valeur de 0 à 1 entre les percentiles 5 et 95 du morceau, puis faire la moyenne.
  - **Sections** = segments entre limites.
    - `HIGH = 0.6`, `LOW = 0.4`.
    - Avant le premier segment ≥ HIGH : `intro`. Après le dernier : `outro`.
    - Entre les deux :
      - ≥ HIGH → `main` ;
      - < LOW ou part de basses inférieure à 50 % de la médiane du morceau → `break` ;
      - pente de régression > `SLOPE_MIN = 0.15` sur le segment → `build` ;
      - sinon → `main` si l'énergie est ≥ 0.5, `break` en dessous.
    - Fusionner les voisins de même rôle.
- [ ] **Step 4 : lancer.** → PASS ; ruff et mypy propres.
- [ ] **Step 5 : commit.** `SONAR moteur : phrases, courbe d'énergie et sections`.

### Task 5 : Camelot et intégration au moteur (1.2.0)

**Files :**
- Modify : `sonar/backend/app/analysis/key.py`, `sonar/backend/app/analysis/engine.py`, `sonar/backend/app/analysis/schemas.py`
- Test : `sonar/backend/tests/test_analysis.py` (ajouts), `sonar/backend/tests/test_engine_v12.py`

**Interfaces :**
- Consumes : `meter.estimate`, `phrases.estimate`, `energy.estimate`.
- Produces :
  - **Camelot dans `key.py`** :
    - `key.camelot(tonic: int, mode: str) -> str`. Calcul : `n = ((t*7 + 7) % 12) + 1` avec `t = tonic` en majeur (lettre `B`), ou `t = (tonic+3) % 12` en mineur (lettre `A`). Exemples : C majeur = `8B`, la mineur = `8A`, sol majeur = `9B`, si majeur = `1B`.
    - `_key_dict` ajoute `"camelot"`.
  - **Moteur (`engine.py`)** :
    - `run_meter(features, beats) -> dict` et `run_structure(features, meter) -> dict`. Le second renvoie `{status, reason?, message?, phrases: dict, energy: dict}` : `completed` si phrases et énergie sont `completed`, `partial` si seule l'énergie l'est, sinon le statut et la raison de l'énergie.
    - `ENGINE_VERSION = "1.2.0"`.
    - `build_document` ajoute `"structure": analyses.get("structure")`. `meter` vient de `analyses["meter"]` quand il a été calculé, sinon `METER_UNAVAILABLE`.
    - `analyze_file` exécute meter puis structure après beats, sous `guarded`.
    - `engine_info()["parameters"]` reçoit `meter`, `phrases` et `energy`, avec leurs constantes.
  - **Schémas (`schemas.py`)** :
    - `KeyName.camelot: str | None = None` ;
    - `MeterResult(AnalysisBase)`, `PhrasesResult`, `EnergyResult`, `StructureResult(AnalysisBase)` décrivant les dicts ci-dessus ;
    - `MusicalDocument.meter: MeterResult`, `MusicalDocument.structure: StructureResult | None = None` ;
    - le statut `partial` est autorisé pour `StructureResult` (déjà dans `AnalysisStatus`).

- [ ] **Step 1 : tests qui échouent**
  - `test_camelot_table` : les 24 tonalités ; on vérifie notamment `camelot(0,"major")=="8B"`, `camelot(9,"minor")=="8A"`, `camelot(11,"major")=="1B"`, `camelot(4,"minor")=="9A"`.
  - `test_document_v12` : `analyze_file` sur un `sectioned_track` écrit en WAV donne `engine.version=="1.2.0"`, `meter.status=="completed"`, `structure.status=="completed"`, et `MusicalDocument.model_validate(doc)` passe.
  - `test_v11_fields_identical` : sur `synth.song(120, 9, "minor", 30)`, `tempo`, `beats` et `key` (hors `camelot`) sont identiques à ce que donne le moteur avec meter et structure désactivés (monkeypatch de `run_meter` et `run_structure` en `unavailable`).
- [ ] **Step 2 : lancer.** `.venv/bin/pytest tests/test_engine_v12.py tests/test_analysis.py -v` → FAIL.
- [ ] **Step 3 : implémenter** selon les interfaces.
- [ ] **Step 4 : lancer** la suite complète `.venv/bin/pytest && ruff check . && mypy app` → PASS. Les tests existants qui vérifient `engine.version == "1.1.0"` sont mis à jour vers `"1.2.0"` ; aucun test n'est supprimé.
- [ ] **Step 5 : commit.** `SONAR moteur 1.2.0 : mesure, structure et Camelot dans le document`.

### Task 6 : pipeline, persistance, API, identifiants d'étapes du front

**Files :**
- Modify : `sonar/backend/app/pipeline/steps.py`, `sonar/backend/app/pipeline/runner.py`, `sonar/backend/app/api/analysis.py`, `sonar/backend/app/analysis/schemas.py`
- Modify (front) : `sonar/src/types/project.ts`, `sonar/src/services/jobs/apply-event.ts`, `sonar/tests/music.test.ts:107`, ainsi que toute liste d'étapes trouvée par `grep -rn "key_detection" sonar/src sonar/tests sonar/e2e`
- Test : `sonar/backend/tests/test_musical_pipeline.py`, `sonar/backend/tests/test_api.py` (ajouts)

**Interfaces :**
- Consumes : `music.run_meter` et `music.run_structure` (tâche 5).
- Produces :
  - **Étapes** :
    - nouvelles `StepDef("meter_detection", "Mesure et premier temps", "Premier temps de chaque mesure et signature (4/4, 3/4), avec fiabilité.", 0.3)` et `StepDef("structure_analysis", "Phrases et énergie", "Limites de phrases, courbe d'énergie par mesure et sections.", 0.5)` ;
    - elles s'insèrent entre `beat_grid` et `key_detection`, avec `step_meter_detection` et `step_structure_analysis` dans `STEP_FUNCS`.
  - **Persistance** : `extra` reçoit aussi `"structure"`.
  - **Résumé** : `analysis_summary` ajoute `"meter": {"status", "signature", "confidenceLevel"}`.
  - **API** :
    - `StructureOut(Model)` : `{analysis_id, meter: MeterResult, structure: StructureResult}` ;
    - `GET /analyses/{analysis_id}/structure`. Pour une ligne sans `extra.structure`, on renvoie `structure = {"status": "unavailable", "reason": "NOT_COMPUTED", "message": "Analyse calculée par une version antérieure du moteur."}`.
  - **Front** : `StageId` reçoit `'meter_detection' | 'structure_analysis'` ; `WEIGHTS` reçoit `meter_detection: 0.3, structure_analysis: 0.5`.

- [ ] **Step 1 : tests qui échouent**
  - Dans `test_musical_pipeline.py` : un job sur un `sectioned_track` donne `extra.meter.status == "completed"`, et `extra.structure` existe.
  - Dans `test_api.py` :
    - `test_structure_endpoint` : 200, `meter.signature == "4/4"` ;
    - `test_structure_endpoint_old_row` : on insère une ligne `MusicalAnalysis` façon 1.1.0 avec `extra={"meter": METER_UNAVAILABLE}`. On attend 200, `structure.reason == "NOT_COMPUTED"` et `meter.reason == "NOT_IMPLEMENTED"` ;
    - `test_structure_404`.
  - Dans `tests/music.test.ts` : la liste des identifiants inclut les deux étapes.
- [ ] **Step 2 : lancer.** `cd sonar/backend && .venv/bin/pytest tests/test_musical_pipeline.py tests/test_api.py -v` → FAIL.
- [ ] **Step 3 : implémenter.** Un échec de meter ou de structure ne fait jamais échouer le job : il passe par `_run_analysis`.
- [ ] **Step 4 : vérifier.**
  - `cd sonar/backend && .venv/bin/pytest && ruff check . && mypy app` passe.
  - `cd sonar && npm run check` passe.
  - Avec les services lancés (PostgreSQL, redis, moto avec `AWS_REQUEST_CHECKSUM_CALCULATION=when_required AWS_RESPONSE_CHECKSUM_VALIDATION=when_required`, uvicorn, celery, `npm run start`), `npm run test:e2e && npm run test:e2e:api` passent.
- [ ] **Step 5 : commit.** `SONAR pipeline : étapes mesure et structure, endpoint /analyses/{id}/structure`.

### Task 7 : banc d'essai, premiers temps et non-régression

**Files :**
- Modify : `sonar/benchmark/sonar_bench/corpus.py`, `metrics.py`, `run.py`, `report.py`, `compare.py`, `__main__.py`
- Create : `sonar/benchmark/downbeat_refs.json` (généré), `sonar/benchmark/results/v1.2.0.json`, `.md`, `compare-v1.1.0-v1.2.0-{dev,test}.md`
- Test : `sonar/benchmark/tests/test_metrics.py` (ajouts), `sonar/benchmark/tests/test_downbeat_refs.py`

**Interfaces :**
- Produces :
  - `corpus.downbeat_reference(item: dict) -> dict | None`, qui lit uniquement les annotations sources en cache :
    - **GuitarSet** : JAMS `beat_position`, temps où `value.position == 1`, et `beatsPerBar = value.num_beats` ;
    - **ASAP** : `performance_downbeats` jusqu'à 45 s, et `beatsPerBar` = médiane du nombre de temps entre deux premiers temps de `performance_beats`, plus `meterChanges` = nombre d'entrées de `perf_time_signatures` dans l'extrait ;
    - **FSLD** : `None`.
  - Nouvelle commande `python -m sonar_bench refs`. Elle écrit `refs/{id}.downbeats.json` dans le cache, et `downbeat_refs.json` (sans les temps) : `{id: {available, beatsPerBar, count, meterChanges, method, limits}}`.
  - `metrics.downbeat_item(ref_downbeats: list[float], ref_bpb: int, est: dict) -> dict | None` donne :
    - `f` (`mir_eval.beat.f_measure`, tolérance 0,07 s) ;
    - `answered` ;
    - `meterCorrect` ;
    - `level`.
  - `metrics.downbeat_summary(rows) -> dict` donne :
    - n annotés, n évalués, couverture ;
    - F moyenne parmi les réponses, et F moyenne si la F des beats ≥ 0,8 ;
    - exactitude de la signature ;
    - F par niveau de confiance ;
    - part `unavailable`.
  - `report.py` et `compare.py` reçoivent une section « Premier temps et mesure ».

- [ ] **Step 1 : tests qui échouent**
  - `test_downbeat_item_perfect` : F = 1, `meterCorrect`.
  - `test_downbeat_item_half_bar_shift` : un décalage de 2 temps donne F = 0.
  - `test_downbeat_item_unanswered` : `answered` False, exclu du calcul de F.
  - `test_manifest_untouched` : le sha256 de `manifest.json` est égal à sa valeur au début de la tâche, notée dans le test.
  - `test_refs_from_annotations_only` : pour un JAMS GuitarSet minimal en fixture, les premiers temps extraits sont ceux de `position == 1`.
- [ ] **Step 2 : lancer.** `cd sonar/benchmark && PYTHONPATH=../backend ../backend/.venv/bin/pytest tests -v` → FAIL.
- [ ] **Step 3 : implémenter** les interfaces, puis lancer `python -m sonar_bench refs`.
- [ ] **Step 4 : réglage sur dev uniquement.**
  - Lancer `python -m sonar_bench run --label exp-meter --split dev --jobs 4`.
  - Ajuster uniquement les constantes de `meter.py` (`W`, `T_MIN`, `MARGIN_MIN`, `MARGIN_FULL`).
  - Consigner chaque essai et sa justification dans `docs/PROGRESS.md`.
  - Revenir aux valeurs initiales si aucune variante ne bat les valeurs de départ sur dev.
- [ ] **Step 5 : évaluation finale.**
  - Lancer une fois `python -m sonar_bench run --label v1.2.0 --jobs 4`, puis `compare results/v1.1.0.json results/v1.2.0.json --split dev|test --out …`.
  - Vérifier que les métriques tempo, beats et tonalité sont **identiques** à la v1.1.0 ; tout écart bloque la tâche.
  - Si la mesure ne généralise pas sur test (exactitude de signature ou F inférieure sur test à ce qu'elle était sur dev de plus de 0,15), le dire dans le rapport, sans changer les seuils après coup.
- [ ] **Step 6 : commit.** `SONAR benchmark : références de premiers temps (GuitarSet, ASAP) et résultats v1.2.0`.

### Task 8 : performance, documentation, vérification finale

**Files :**
- Modify : `sonar/docs/MUSICAL_ANALYSIS.md`, `API_CONTRACTS.md`, `MUSICAL_BENCHMARK.md`, `ARCHITECTURE.md`, `ROADMAP.md`, `PROGRESS.md`, `sonar/README.md`, `CLAUDE.md` (ligne SONAR uniquement)
- Test : `sonar/backend/tests/test_engine_v12.py` (ajout perf, marqué `slow`)

- [ ] **Step 1 : test de performance qui échoue** : `test_long_track_budget`. On génère 10 min de `sectioned_track` stéréo à 44,1 kHz, préparées en mono 22 050 Hz. On vérifie que `timings` de meter et de structure sont chacun < 10 % du temps `features`, et que le pic RSS (`resource.getrusage`) est < 1,5 Go.
- [ ] **Step 2 : lancer, mesurer, corriger** si besoin : `.venv/bin/pytest tests/test_engine_v12.py -k long -v`. Consigner les temps mesurés (features, meter, structure) dans `MUSICAL_ANALYSIS.md`.
- [ ] **Step 3 : documentation.**
  - Décrire les modules, les codes `reason`, les constantes et les rôles, ainsi que les limites :
    - 4/4 et 3/4 seulement ;
    - phrases et sections **non évaluées sur données réelles** (aucune référence ouverte), seulement sur signaux synthétiques ;
    - énergie relative au morceau.
  - Documenter le nouvel endpoint et les résultats v1.2.0, avec n, couverture, exclusions et tolérance.
  - Dans `ROADMAP` : phases 1b, 1c et 2, et mission 03 ter suspendue.
  - Dans `PROGRESS` : point de reprise.
  - Ne rien documenter qui ne soit pas implémenté.
- [ ] **Step 4 : vérification complète.**
  - `cd sonar/backend && .venv/bin/pytest && ruff check . && mypy app` ;
  - `cd sonar && npm run check && npm run test:e2e && npm run test:e2e:api` (services lancés) ;
  - tests du banc d'essai.
  - Tout doit passer ; noter les sorties dans `PROGRESS.md`.
- [ ] **Step 5 : commit et push.** `SONAR moteur 1.2.0 : documentation et mesures de performance`, puis `git push -u origin claude/sonar-frontend-build-dzjnpm`.
