# Backend SONAR

Service FastAPI + worker Celery : stockage des fichiers audio, traitement technique et **moteur musical** asynchrones, suivi en direct. Contrats détaillés : `API_CONTRACTS.md`. Démarrage : `LOCAL_DEVELOPMENT.md`.

> **Ce que le backend fait réellement** : il vérifie et stocke le fichier, lit ses métadonnées (ffprobe), mesure le signal (crête, RMS, dynamique, stéréo, écrêtage, courbe d’énergie, forme d’onde) et la loudness EBU R128 (ffmpeg), puis prépare un dérivé mono 22 050 Hz sur lequel le moteur `sonar-musical` **estime** le tempo, la grille rythmique et la tonalité (`MUSICAL_ANALYSIS.md`). Ces estimations portent un niveau de confiance heuristique ; si le signal ne permet pas de conclure, elles sont `unavailable`.
> **Ce qu’il ne fait pas** : genre, signature rythmique, accords, structure, paroles, instruments, stems. Rien de tel n’est calculé ni inventé ; le résultat le déclare (`futureEngines[*].status = "not_available"`).

## Services (Docker Compose, `infra/docker-compose.yml`)

| Service | Image | Rôle | Port (hôte, lié à 127.0.0.1) |
| --- | --- | --- | --- |
| `postgres` | `postgres:16-alpine` | base de données (volume `postgres-data`) | 5432 |
| `redis` | `redis:7-alpine` | broker Celery (AOF, volume `redis-data`) | 6379 |
| `minio` | `bitnamilegacy/minio:2025.4.22` (`MINIO_IMAGE`) | stockage objet S3 (volume `minio-data`), bucket créé au démarrage | 9000 (API), 9001 (console) |
| `migrate` | `sonar-backend:dev` | `alembic upgrade head`, puis s’arrête | — |
| `api` | `sonar-backend:dev` | FastAPI / uvicorn | 8000 |
| `worker` | `sonar-backend:dev` | Celery, file `sonar.processing` | — |

Image backend (`backend/Dockerfile`) :

- `python:3.12-slim` avec ffmpeg/ffprobe statiques copiés depuis `mwader/static-ffmpeg:7.1.1` (multi-stage : aucun `apt` nécessaire) ;
- utilisateur non root `sonar` (uid 10001) ;
- répertoire temporaire `/tmp/sonar` en `tmpfs` appartenant à cet utilisateur ;
- librosa/scipy/soundfile/numba ; les noyaux numba sont précompilés au build (`NUMBA_CACHE_DIR=/home/sonar/.cache/numba`, appel de `app.analysis.engine.warmup()`) — environ 3 s restent au premier job d’un worker au lieu d’environ 21 s.

## Organisation du code (`backend/app/`)

| Module | Rôle |
| --- | --- |
| `main.py` | `create_app()` : middlewares, gestionnaires d’erreurs, routeurs, création du bucket au démarrage |
| `config.py` | `Settings` (pydantic-settings, préfixe `SONAR_`) |
| `db.py`, `models.py` | SQLAlchemy 2 : `Project`, `AudioAsset`, `ProcessingJob`, `ProcessingEvent`, `MusicalAnalysis` (UUID v4, index, index unique partiel « un job actif par fichier ») |
| `alembic/versions/0001_initial_schema.py` | migration initiale (vérifiée : `upgrade` → `downgrade` → `upgrade`, `alembic check` sans écart) |
| `alembic/versions/0002_musical_analyses.py` | table `musical_analyses` (une ligne par calcul, jamais écrasée ; cascade sur fichier et projet ; `job_id` SET NULL) — vérifiée en `upgrade` / `downgrade` / `upgrade` sur SQLite et appliquée sur PostgreSQL |
| `analysis/` | moteur musical : `features`, `tempo`, `beats`, `key`, `engine`, `schemas` (voir `MUSICAL_ANALYSIS.md`) |
| `storage.py` | `ObjectStorage` (protocole) et `S3Storage` (boto3) : `put_file` en flux, `download_to`, `open_range`, `delete_prefix`… |
| `audio.py` | détection du format par signature binaire, assainissement du nom, ffprobe, mesures ffmpeg + numpy en flux, EBU R128, dérivé d’analyse |
| `uploads.py` | import d’un fichier : contrôles, fichier temporaire, envoi au stockage, compensation en cas d’échec |
| `jobs.py` | création, mise en file, relance, annulation, journal d’événements |
| `pipeline/steps.py` | déclaration des étapes et poids ; manifeste des moteurs futurs |
| `pipeline/runner.py` | exécution d’un job : réclamation atomique, étapes, progression, annulation, échecs, reprises automatiques |
| `worker.py` | application Celery et tâche `sonar.process_job` |
| `middleware.py` | `X-Request-ID` et journal d’accès JSON, erreurs 500 avec CORS, limite de taille du corps, limitation de débit |
| `api/*.py` | routes `health`, `projects`, `audio`, `jobs` (dont SSE), `analysis` (rapport musical) |

### Ajouter un moteur d’analyse

Procédure détaillée et exemple réel (tempo, grille, tonalité) : `MUSICAL_ANALYSIS.md` › « Ajouter un moteur ». En résumé :

1. Ajouter une étape dans `pipeline/steps.py` (`StepDef(id, label, description, poids)`).
2. Ajouter sa fonction dans `pipeline/runner.py` (`STEP_FUNCS`). Elle reçoit le `Context` (fichier local, dérivé 22 050 Hz, descripteurs partagés `ctx.features`, résultats précédents) et un `StepReporter` (`progress()`, `check()` pour l’annulation). Les erreurs d’un moteur d’analyse deviennent son statut (`_run_analysis`) au lieu de faire échouer le job.
3. Persister le résultat (table dédiée versionnée, ou clé de `result` pour un résumé) et retirer le moteur de `FUTURE_ENGINES`.
4. Côté frontend, remplacer la donnée de démo correspondante par la valeur `origin: 'backend'`.

Un moteur lourd (séparation de sources sur GPU, par exemple) devra probablement avoir sa propre file Celery et son propre worker.

## Garanties du pipeline

- **Réponse immédiate** : `POST /projects/{id}/jobs` valide le job à l’état `queued`, publie la tâche, puis répond `202`. Le statut est écrit avant la publication : un worker rapide peut donc réclamer le job (régression couverte par `test_worker_receiving_task_immediately_can_claim_job`).
- **Pas de double traitement** :
  - index unique partiel sur les jobs actifs ;
  - réclamation atomique `UPDATE … WHERE status = 'queued'` ;
  - `acks_late` et `prefetch=1` ;
  - écritures du worker conditionnées à `status = 'processing'`.
- **Annulation** : détectée à la prochaine écriture du worker (`JobCancelled`). Les fichiers temporaires sont supprimés.
- **Échecs** :
  - codes explicites (`INVALID_AUDIO`, `AUDIO_MISSING`, `STORAGE_UNAVAILABLE`, `INTERNAL_ERROR`…) avec le flag `recoverable` et l’étape concernée ;
  - jusqu’à `SONAR_JOB_AUTO_RETRIES` reprises automatiques sur erreur transitoire du stockage ;
  - relance manuelle via `/retry`.
- **Worker mort** : un job `processing` sans activité depuis `SONAR_JOB_STALE_AFTER_SECONDS` redevient réclamable.
- **Mémoire** : upload copié par blocs dans un fichier temporaire, téléchargement en flux, décodage ffmpeg lu par blocs. Le moteur musical charge le dérivé mono 22 050 Hz (≈ 106 Mo pour 20 min) et calcule ses descripteurs par blocs de 60 s : pic mesuré ≈ +430 Mo par job de 20 min.
- **Moteur musical** : jamais fatal pour le job ; budget `MUSICAL_ANALYSIS_TIMEOUT_SECONDS` ; le rapport est inséré dans la même transaction qu’une vérification « job toujours en cours ».

## Variables d’environnement (préfixe `SONAR_`)

| Variable | Défaut | Rôle |
| --- | --- | --- |
| `DATABASE_URL` | `postgresql+psycopg://sonar:sonar@localhost:5432/sonar` | base SQLAlchemy |
| `REDIS_URL` | `redis://localhost:6379/0` | broker Celery et vérification de disponibilité |
| `S3_ENDPOINT_URL`, `S3_ACCESS_KEY`, `S3_SECRET_KEY`, `S3_BUCKET`, `S3_REGION` | MinIO local | stockage objet |
| `MAX_UPLOAD_MB` | 200 | taille maximale d’un fichier |
| `MIN_DURATION_SECONDS` / `MAX_DURATION_SECONDS` | 5 / 1200 | bornes de durée |
| `CORS_ORIGINS` | `http://localhost:3000,http://127.0.0.1:3000` | origines autorisées (liste séparée par des virgules) |
| `RATE_LIMIT_PER_MINUTE` | 300 | POST/DELETE par IP et par minute |
| `JOB_AUTO_RETRIES` | 2 | reprises automatiques sur erreur transitoire |
| `JOB_STALE_AFTER_SECONDS` | 900 | délai avant de considérer un worker comme mort |
| `FFMPEG_TIMEOUT_SECONDS` | 600 | délai maximal d’une commande ffmpeg |
| `ANALYSIS_SAMPLE_RATE` | 22050 | fréquence du dérivé d’analyse |
| `MUSICAL_ANALYSIS_TIMEOUT_SECONDS` | 300 | budget du moteur musical ; au-delà, analyse `failed` / `ANALYSIS_TIMEOUT` (job conservé) |
| `SSE_POLL_INTERVAL` / `SSE_HEARTBEAT_SECONDS` | 0.5 / 15 | flux SSE |
| `TEMP_DIR` | répertoire temporaire système | fichiers de travail |
| `FFMPEG_PATH` / `FFPROBE_PATH` | `ffmpeg` / `ffprobe` | binaires |
| `LOG_LEVEL` / `LOG_JSON` | `INFO` / `true` | journaux structurés JSON (`request_id`, `job_id`) |

Compose (`infra/.env`, voir `infra/.env.example`) :

- `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB` ;
- `MINIO_ROOT_USER`, `MINIO_ROOT_PASSWORD`, `MINIO_IMAGE` ;
- `WORKER_CONCURRENCY`.

Les mots de passe sont **obligatoires** : compose refuse de démarrer sans eux. Aucun secret n’est commité : `infra/.env` et `backend/.env` sont ignorés par git.

## Sécurité : limites de la version locale

**Cette version n’est pas prête pour une exposition publique.**

- **Aucune authentification** ni autorisation : toute personne qui atteint l’API peut lister, lire et supprimer tous les projets. Un seul espace de travail (`workspace_id = "local"`).
- Ports liés à `127.0.0.1` dans compose. Ne pas les publier sur une interface réseau sans ajouter une authentification et un proxy TLS.
- **Limitation de débit en mémoire**, propre à chaque processus API : contournable avec plusieurs workers uvicorn ou plusieurs IP. Il faudra un limiteur partagé (Redis) et une limite par utilisateur.
- **Lecture audio** relayée par l’API sans contrôle d’accès : les identifiants sont non prédictibles (UUID v4), mais ce n’est pas une protection.
- **Fichiers malveillants** : signature et ffprobe filtrent les contenus non audio, mais ffmpeg reste exposé à des fichiers forgés. En production, il faudrait isoler les workers (sandbox, ressources limitées) et tenir ffmpeg à jour.
- **Pas d’antivirus, pas de quotas par utilisateur**, pas de purge automatique des projets.
- Identifiants MinIO et Postgres de développement : à remplacer, et utiliser un gestionnaire de secrets en production.
- `X-Forwarded-For` n’est pris en compte que derrière un proxy de confiance (`--proxy-headers` d’uvicorn) : à configurer explicitement en déploiement.

## Tests

`backend/tests/` (Pytest), 95 tests (dont 48 pour le moteur musical : `test_analysis.py`, `test_musical_pipeline.py`, signaux synthétiques de `synth.py`) :

- santé et disponibilité ;
- projets ;
- imports valides MP3/WAV/FLAC ;
- refus : format non pris en charge, faux fichier, format déguisé, fichier vide, trop gros, trop court ;
- métadonnées ;
- lecture avec `Range` ;
- création et unicité des jobs ;
- pipeline complet avec mesures vérifiées sur des signaux connus ;
- annulation, échec, reprise automatique, relance ;
- événements, flux SSE et reprise `Last-Event-ID` ;
- file indisponible ;
- CORS, y compris sur les erreurs 500 ;
- limitation de débit ;
- course worker/API ;
- moteur musical : tempo, grille, tonalité sur signaux de vérité terrain connue, cas indéterminés, isolation des échecs, intégration au pipeline, recalcul sans écrasement, annulation, budget dépassé, cascade.

Le stockage S3 est simulé par `moto`. La base est SQLite en mémoire par défaut, ou PostgreSQL via `SONAR_TEST_DATABASE_URL` : dans ce cas, le schéma est construit par les migrations Alembic.
