# Avancement — SONAR

Ce document répond à « où en est-on, qu’est-ce qui a été vérifié, et comment reprendre ? ». Mis à jour le 2026-12-07 (constructeur de sets DJ, V1).

## Constructeur de sets DJ — V1 fonctionnelle : livrée

Page `/sets` (mode backend). Backend `app/sets/` (sans état) : `builder.py` (faits par morceau, relations Camelot, tempo avec double/moitié, intensité relative au lot, ordre par recherche en faisceau, fiches de transition), `rekordbox.py` (XML de bibliothèque) ; routes `POST /api/v1/sets/{tracks,build,rekordbox}`.

| Élément | Statut | Notes |
| --- | --- | --- |
| Import en lot, analyse, suivi de l’état par morceau | ✅ | dans le navigateur ; dédoublonnage par nom + taille seulement |
| Ordre du set (tonalité, tempo, intensité ; montée/vagues/libre ; ouverture/clôture ; réordonner) | ✅ | heuristique, aucun score en % |
| Fiches de transition (fondu long, boucle, écho, coupe) + gestes FLX4 | ✅ | « à vérifier » sauf premier temps « élevé » et grille stable |
| Export XML rekordbox (grille, repères mémoire, hot cues A/B, boucle, playlist) | ✅ | chemins Windows `file://localhost/C:/…` |
| Import du XML dans un vrai rekordbox 7 | ⏳ | non testé (pas de Windows ici) |
| Moteur 1.2.1 (correctifs de la revue de la phase 1a) | ✅ | `MUSICAL_BENCHMARK.md` |
| Limite d’écriture locale relevée à 300 POST/DELETE par minute | ✅ | imports en lot ; le frontend réessaie sur 429 |

## Constructeur de sets DJ — phase 1a (analyse, moteur 1.2.0) : terminée

Nouvel objectif : un outil qui analyse une playlist et prépare un set (ordre, transitions) que l’utilisateur joue lui-même sur DDJ-FLX4 avec rekordbox. Spec : `docs/superpowers/specs/2026-12-07-sonar-dj-set-builder-design.md` ; plan 1a : `docs/superpowers/plans/2026-12-07-sonar-dj-phase-1a-analysis.md`. La mission 03 ter (corpus élargi) est suspendue ; son travail sur la mesure est repris. Détails : `MUSICAL_ANALYSIS.md`, `MUSICAL_BENCHMARK.md`.

| Élément | Statut | Notes |
| --- | --- | --- |
| Descripteurs : 13 MFCC et énergie de 3 bandes par trame | ✅ | tirés du spectrogramme mel existant |
| Mesure : 4/4 ou 3/4, premiers temps, suivi de phase, zones incertaines, confiance en niveaux | ✅ | `WEAK_ACCENTS` sur une pulsation sans accents |
| Phrases : nouveauté de Foote sur les mesures, grille 32/16/8/4 | ✅ | synthétique seulement |
| Énergie relative par mesure, sections intro/build/main/break/outro | ✅ | rôles énergétiques, pas couplet/refrain ; synthétique seulement |
| Camelot sur chaque tonalité | ✅ | notation, aucune tonalité changée |
| Pipeline : étapes `meter_detection` et `structure_analysis`, insights « Mesure » et « Structure » | ✅ | sans migration (`extra.meter`, `extra.structure`), `SCHEMA_VERSION` 1 |
| API `GET /analyses/{id}/structure` | ✅ | ligne ancienne → `NOT_COMPUTED` |
| Benchmark : références de premiers temps (36 extraits), métriques, `sonar_bench refs` | ✅ | manifeste inchangé |
| Non-régression tempo, grille, tonalité | ✅ | identiques sur les 59 extraits |
| Premiers temps fiables sur données réelles | ⚠️ | test : couverture 50 %, F 0,33 (dev 0,53 sur 3 réponses) ; ne se généralise pas ; seul le niveau « élevé » est exploitable (F 0,68, n = 4) |
| Interface (mesure, phrases, sections) | ⏳ | phase 1b |

Décisions prises pendant l’exécution :

- suivi de phase (Viterbi) et `phaseChanges` plutôt qu’une phase unique ; contraste local des attaques et seuil `EFFECT_MIN` contre les faux 3/4 sur une pulsation plate ; niveau plafonné à « moyen » dès qu’une zone est incertaine ;
- test du 3/4 à 120 BPM : à 150 BPM, le module tempo inchangé lit 75 BPM (limite documentée) ;
- grille de phrases fixée par les seules limites marquées (`GRID_MIN_STRENGTH` 0,5) ;
- constantes de la mesure non retouchées après le test (aucun gain net sur dev, n = 14).

Constat : une intro aux charlestons en contretemps décale la grille 1.1.0 d’un demi-temps jusqu’à l’entrée de la grosse caisse.

## Mission 03 bis : validation du moteur musical sur de vrais enregistrements — terminée

Détails, résultats par famille, erreurs et limites : `MUSICAL_BENCHMARK.md`.

| Élément | Statut | Notes |
| --- | --- | --- |
| Audit du moteur 1.0.0 et référence mesurée | ✅ | `benchmark/results/v1.0.0-baseline.*` |
| Corpus : 59 extraits, 11 familles, manifeste avec source, licence, méthode d’annotation, limites, sha256 | ✅ | GuitarSet (CC BY 4.0), FSLD (CC0 / CC BY 3.0 seulement), ASAP+MAESTRO (CC BY-NC-SA, interne, exclu par `--no-nc`) ; aucun audio versionné ; références inconnues = `null` |
| Métriques tempo (Acc1/Acc2, erreurs, octaves), beats (P/R/F, CMLt/AMLt, phase, décalage, dérive), tonalité (MIREX avec et sans indéterminés, catégories) | ✅ | `mir_eval` 0.8.2 ; justesse par niveau de confiance ; faux positifs |
| Outil `python -m sonar_bench select / fetch / run / compare` | ✅ | indépendant du pipeline ; `--backend` pour évaluer une autre version |
| Moteur 1.1.0 réglé sur dev, jugé sur test | ✅ | test : tempo Acc1 51 → 68 %, Acc2 73 → 84 %, F 0,53 → 0,60, faux changements 4/30 → 0/30, tonalité inchangée |
| Essai profils de Sha’ath | ❌ rejeté | dev 0,50 → 0,67 mais test 0,55 → 0,50 |
| Frontend : « Pulsation nette/moyenne/faible », « Indice élevé/moyen/faible », note de fiabilité chiffrée | ✅ | aucun pourcentage ; statuts inchangés |

Bugs trouvés grâce au corpus réel :

- **Temps non strictement croissants** : le recalage parabolique pouvait placer deux temps sur le même pic (`mir_eval` refusait la grille). Dédupliqués, test ajouté.
- **Segments de tempo parasites** : un segment local de 8 s remplaçait un tempo global juste (7 extraits sur 48 à tempo constant). Validation par le peigne, test ajouté.
- **Figures pointées prises pour le tempo** (rapport 4/3 ou 2/3) : peigne métrique, test ajouté.

## Mission 03 : premier moteur d’analyse musicale réel — terminée

Moteur `sonar-musical` 1.0.0 dans le worker Celery (détails, seuils, performances, limites : `MUSICAL_ANALYSIS.md`).

| Élément | Statut | Notes |
| --- | --- | --- |
| Descripteurs partagés (onsets mel par blocs, chroma CQT, accordage) | ✅ | calculés une fois ; enveloppe identique à librosa (écart < 1e-4) |
| Tempo : BPM, ambiguïtés moitié/double, confiance, stabilité, tempo local et segments | ✅ | `unavailable` sur silence, bruit, son tenu |
| Grille rythmique : temps en secondes, intervalles, régularité, BPM affiné | ✅ | temps forts / signature **non** estimés (`NOT_IMPLEMENTED`) |
| Tonalité : tonique, mode, confiance, alternatives, chroma, stabilité, segments locaux | ✅ | `unavailable` si contenu non harmonique, trop peu de notes, modulation |
| Densité rythmique | ✅ | onsets/s par fenêtres de 10 s |
| Statuts par analyse et global, isolation des échecs | ✅ | une tonalité en échec ne supprime pas le tempo ; le job n’échoue jamais à cause du moteur |
| Pipeline : 5 étapes réelles, progression réelle, insights, budget de temps | ✅ | `musical_features` progresse par bloc de 60 s |
| Table `musical_analyses` + migration `0002`, historique sans écrasement | ✅ | vérifiée SQLite (up/down/up) et PostgreSQL |
| API `/jobs/{id}/analysis`, `/audio/{id}/analysis(es)`, `/analyses/{id}[/beats,/key]` | ✅ | contrat v1 typé (`analysis/schemas.py`) |
| Frontend : KPI tempo/tonalité réels, carte « Analyse musicale », en-tête, notices | ✅ | niveau de confiance en mots, « ≈ », « Indéterminé » ; autres sections démo signalées |
| Studio : rangée « Temps », grille sur la piste originale, temps précédent/suivant | ✅ | synchronisés avec le zoom et le lecteur |
| Image Docker : librosa, cache numba précompilé | ✅ | ≈ 3 s au premier job au lieu de ≈ 21 s |

Bugs trouvés et corrigés pendant la validation :

- **Faux tempo sur un son tenu.** Une sinusoïde de 220 Hz pendant 120 s (fichier de l’e2e) donnait « 112 BPM, confiance élevée » : l’autocorrélation normalisée amplifiait des fluctuations périodiques infimes de l’enveloppe. Correctif : seuil d’amplitude des attaques (`NO_ONSETS`, P99 < 0,5 dB) et tests de régression.
- **Faux tempo sur un bruit court.** Un bruit blanc de 5 à 10 s dépassait le seuil fixe de clarté. Correctif : seuil fonction de la longueur, max(0,08 ; 3/√N).
- **Modulation lue comme une tonalité sûre.** Do majeur puis La majeur donnait « La mineur, confiance 0,99 ». Correctif : accord entre fenêtres, `UNSTABLE_KEY` et segments locaux.
- **Sinusoïde isolée lue comme « La majeur ».** Correctif : `NOT_ENOUGH_NOTES`.
- **Changement de tempo 100 → 130 lu à 65 BPM.** Correctif : tempo local et choix d’octave sur la courbe.

## Mission 02 : backend, stockage audio et pipeline de traitement — terminée

Parcours réel vérifié de bout en bout (Docker Compose + navigateur) :

1. import d’un fichier ;
2. envoi au backend ;
3. stockage (MinIO + PostgreSQL) ;
4. création du projet ;
5. job asynchrone (Celery) ;
6. progression en direct (SSE) ;
7. état relu depuis l’API ;
8. rapport avec les données techniques réelles ;
9. lecture depuis le backend ;
10. suppression.

| Élément | Statut | Notes |
| --- | --- | --- |
| API FastAPI (`/health`, `/health/ready`, projets, audio, jobs, SSE, OpenAPI) | ✅ | voir `API_CONTRACTS.md` |
| PostgreSQL + migration Alembic `0001` | ✅ | `upgrade` → `downgrade` → `upgrade` et `alembic check` sans écart |
| Stockage MinIO (clés générées par le serveur, en flux, suppression en cascade) | ✅ | abstrait derrière `ObjectStorage` |
| Vérification réelle des formats (signature binaire + ffprobe), taille, durée | ✅ | MP3, WAV, FLAC |
| Pipeline technique : ingest, probe, measure, loudness, prepare | ✅ | aucune donnée musicale produite |
| Échec, reprise automatique, relance, annulation, pas de double traitement | ✅ | testés |
| SSE : snapshot, événements, fin, reprise `Last-Event-ID` / `?after=` | ✅ | testé (Pytest) ; reconnexion côté navigateur via `EventSource` |
| Frontend : mode d’import (Paramètres), envoi avec progression, erreurs explicites | ✅ | backend arrêté → message clair, aucun projet créé |
| Frontend : écran de traitement (« Traitement serveur réel », badges « Serveur », état de connexion) | ✅ | |
| Frontend : rapport (« Données techniques (serveur) », KPI musicaux « Non disponible ») | ✅ | |
| Mode démo et projets de démo | ✅ | inchangés, 12/12 e2e |
| Docker Compose (6 services, volumes persistants, healthchecks) | ✅ | ports liés à 127.0.0.1 |

## Vérifications (dernière exécution : 2026-12-07, V1 des sets DJ)

| Vérification | Résultat |
| --- | --- |
| `pytest` backend | ✅ 163/163 |
| `ruff check`, `mypy app` | ✅ |
| `npm run check` | ✅ (43 tests unitaires) |
| `npm run test:e2e` (démo) | ✅ 12/12 |
| `npm run test:e2e:api` | ✅ 11/11, dont le parcours sets (3 morceaux → analyse, ordre, fiches, XML) |

### Fin de la phase 1a DJ

| Vérification | Résultat |
| --- | --- |
| `pytest` backend (SQLite + moto) | ✅ 130/130 (dont 10 min stéréo : mesure 0,08 s, structure 0,03 s, descripteurs 3,3 s, pic 771 Mo) |
| `ruff check`, `mypy app` (backend) | ✅ (`ruff format --check` signale `beats.py`, écart antérieur non modifié) |
| `cd benchmark && pytest && ruff check .` | ✅ 12/12 |
| `npm run check` | ✅ (36 tests unitaires) |
| `npm run test:e2e` (démo) | ✅ 12/12 |
| `npm run test:e2e:api` | ✅ 10/10 (stack locale : PostgreSQL, Redis, moto, uvicorn, Celery) |

### Fin de mission 03 bis

| Vérification | Résultat |
| --- | --- |
| `pytest` backend (SQLite + moto) | ✅ 98/98 (95 + 3 tests du moteur 1.1) |
| `ruff check`, `mypy app` (backend) | ✅ |
| `cd benchmark && pytest && ruff check .` | ✅ 5/5 |
| `python -m sonar_bench run --label v1.1.0 --jobs 4` | ✅ 59 extraits en ≈ 12 s |
| `npm run check` | ✅ (36 tests unitaires) |
| `npm run test:e2e` (démo) | ✅ 12/12 |
| `npm run test:e2e:api` | ✅ 10/10 (stack locale ; avec moto comme S3, `AWS_REQUEST_CHECKSUM_CALCULATION=when_required` et `AWS_RESPONSE_CHECKSUM_VALIDATION=when_required` sont nécessaires) |

### Fin de mission 03

| Vérification | Résultat |
| --- | --- |
| `pytest` (SQLite en mémoire + moto) | ✅ 95/95 (47 existants + 48 moteur musical) |
| `pytest` sur PostgreSQL 16 (`SONAR_TEST_DATABASE_URL`, schéma par migrations) | ✅ 95/95 |
| `ruff check`, `ruff format --check`, `mypy --strict app` | ✅ |
| `docker compose up` (image reconstruite) : migration `0002`, `/health/ready` | ✅ database, redis, storage, ffmpeg |
| `npm run typecheck`, `npm run lint` | ✅ 0 erreur, 0 avertissement |
| `npm test` | ✅ 35/35 (29 existants + 6 : conversion du rapport, indéterminé, noms de tonalité, navigation sur la grille, poids) |
| `npm run build` | ✅ |
| `npm run test:e2e` (mode démo, build de production) | ✅ 12/12 |
| `npm run test:e2e:api` (build de production + stack compose) | ✅ 10/10 |
| Performances (moteur et jobs complets, 30 s à 20 min) | ✅ mesurées, voir `MUSICAL_ANALYSIS.md` (20 min : moteur 4,2 s, job 12,5 s) |

Les scénarios `e2e/api.cjs` couvrent :

- le backend injoignable (erreur claire, aucun projet créé) ;
- le test de connexion depuis Paramètres ;
- l’import réel d’un WAV de 120 s, avec une progression intermédiaire observée (ex. `3 → 58 → 76 → 100 %`), étapes « Serveur » et aucune étape simulée ;
- la persistance côté API (projet, fichier, ffprobe, résultat, événements ; pour la sinusoïde de test : rapport musical `unavailable`, ni tempo ni tonalité) ;
- le rapport de la sinusoïde (données techniques, tempo « Indéterminé », tonalité « Indéterminée », aucun BPM) ;
- un morceau synthétique (batterie à 100 BPM, cadences en La mineur, `e2e/synth-song.cjs`) : étapes musicales, « ≈ 100 BPM » avec ambiguïté, « La mineur », niveaux de confiance sans pourcentage, grille de l’API et navigation « Temps suivant » dans le Studio ;
- la lecture depuis `/audio/{id}/stream` ;
- la suppression côté serveur (404 ensuite) ;
- le mode démo toujours disponible ;
- l’absence d’erreur JavaScript.

Bugs trouvés et corrigés pendant la validation :

- **Course API/worker.** La tâche était publiée avant que le statut `queued` soit validé en base ; un worker rapide l’ignorait et le job restait bloqué en `queued`. Le statut est désormais validé avant la publication (test de régression ajouté).
- **Erreurs 500 sans en-têtes CORS.** Le navigateur ne voyait qu’une « erreur CORS ». Un middleware interne renvoie désormais un 500 JSON avec CORS (test ajouté).
- **`tmpfs` `/tmp/sonar` appartenant à root.** Les uploads échouaient dans les conteneurs non root ; le montage précise maintenant `uid`, `gid` et `mode`.
- **Lecture du pipe ffmpeg par blocs partiels.** Des octets étaient perdus dans les mesures ; ils sont maintenant reportés d’un bloc au suivant.

## Problèmes connus et limites

- **Analyse musicale partielle** :
  - pour un import traité par le backend, le tempo, la grille rythmique, la tonalité et, depuis 1.2.0, la mesure, les phrases et les sections sont calculés ; ce sont des estimations. Mesure, phrases et sections ne sont visibles que par l’API pour l’instant ;
  - premiers temps peu fiables sur données réelles hors niveau « élevé » ; phrases et sections non évaluées sur morceaux réels ;
  - genre, signature, structure, accords, paroles, instruments, stems et interprétations restent « Non disponible » ou des données de démonstration signalées ;
  - c’est le cas des sections, événements, panneau « Accords » du Studio, rubriques `/analysis` et assistant ;
  - le mode démo n’a pas changé.
- **Fiabilité mesurée sur un petit corpus réel** (59 extraits : guitare, boucles, piano ; pas de morceau mixé avec voix) : tempo juste à ±4 % environ 7 fois sur 10, tonalité exacte environ 1 fois sur 2. Points faibles : rubato classique, jazz rapide (octave), grattage en contretemps (phase), tonalité du funk et des solos. Voir `MUSICAL_BENCHMARK.md`.
- **Projets importés avant la mission 03** : pas de rapport musical (le job ne l’a pas produit). Aucun recalcul à la demande dans l’UI pour l’instant ; un nouveau job le produit.
- **Stems indisponibles** pour tout fichier importé (aucun moteur de séparation).
- **Sécurité** : pas d’authentification, un seul espace de travail, limitation de débit en mémoire. **Ne pas exposer publiquement** (voir `BACKEND.md` › Sécurité).
- **Projets backend** : « Tout effacer » (Paramètres) ne supprime que le miroir local. Les projets serveur sont resynchronisés en mode `api`, et se suppriment un par un.
- **Relance et annulation depuis l’UI** : testées côté API (Pytest), pas encore couvertes par un scénario e2e navigateur.
- **Build Docker en réseau filtré** : `pip` peut exiger le proxy et son certificat (voir `LOCAL_DEVELOPMENT.md`). Dans l’environnement de développement de cette mission, l’image a été construite depuis une copie locale du contexte avec ces réglages ; le `Dockerfile` commité n’en dépend pas.
- **Image MinIO** : `minio/minio` n’est plus sur Docker Hub ; l’image `bitnamilegacy/minio` est figée, à surveiller.
- Lighthouse et axe non exécutés sur les nouveaux écrans. Vérification manuelle : rôles `alert`/`status`/`progressbar`, pas de défilement horizontal à 390 px sur l’écran d’erreur d’envoi.

## Comment reprendre

```bash
# Backend
cd sonar/infra && cp .env.example .env    # adapter les mots de passe
docker compose up -d --build && curl localhost:8000/health/ready
cd ../backend && python3 -m venv .venv && . .venv/bin/activate && pip install -r requirements-dev.txt
pytest && ruff check . && mypy app

# Frontend
cd sonar && npm install && npm run check
npm start &                                # après build ; ne pas lancer build pendant dev
npm run test:e2e && npm run test:e2e:api
```

Benchmark :

```bash
cd sonar/benchmark && pip install -r requirements.txt
python -m sonar_bench fetch && python -m sonar_bench run --label essai --jobs 4
python -m sonar_bench compare results/v1.1.0.json results/essai.json --split test
```

Prochaine action recommandée : **écrire le plan de la phase 1b** du constructeur de sets (import en lot du dossier de musique, ordre du set, fiches de transition, interface), à partir de la spec `docs/superpowers/specs/2026-12-07-sonar-dj-set-builder-design.md`. Les premiers temps n’y seront exploités qu’au niveau « élevé » ; sinon, transitions simples et repères « à vérifier ». Tout changement du moteur se règle sur le split dev et se juge sur test avec `sonar_bench compare`. Avant toute mise en ligne, traiter d’abord le lot 2 bis (authentification).
