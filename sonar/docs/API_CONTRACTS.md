# Contrats d’API — backend SONAR (implémentés)

Ce document décrit l’API **réellement implémentée** (mission 02, `backend/`). La documentation OpenAPI générée est servie par le backend : <http://localhost:8000/docs> (Swagger) et `/openapi.json`.

> **Périmètre honnête.** Le backend stocke les fichiers, lance un traitement **technique** asynchrone (vérification, ffprobe, mesures du signal, loudness EBU R128, préparation d’un dérivé pour de futurs moteurs) et diffuse sa progression en direct. Il ne produit **aucune** donnée musicale : ni BPM, ni tonalité, ni genre, ni paroles, ni instruments, ni stems. Le résultat d’un job l’indique (`prepared.futureEngines[*].status = "not_available"`).

## Conventions

- **Préfixe** : `/api/v1` pour l’API métier ; `/health` et `/health/ready` sont à la racine.
- **JSON en camelCase** (entrée et sortie). Dates ISO 8601 UTC.
- **Identifiants** : UUID v4 générés par le serveur (non prédictibles). Les clés de stockage sont aussi générées par le serveur (`projects/{projectId}/audio/{audioId}.{ext}`), jamais dérivées du nom envoyé.
- **Authentification** : aucune dans cette version locale ; un seul espace de travail (`workspace_id = "local"`). Voir `BACKEND.md` › Sécurité.
- **En-têtes** : `X-Request-ID` accepté (sinon généré) et renvoyé sur toutes les réponses ; il apparaît dans les journaux et dans les erreurs (`requestId`).
- **CORS** : origines autorisées via `SONAR_CORS_ORIGINS` (par défaut `http://localhost:3000`, `http://127.0.0.1:3000`). Les erreurs 500 portent aussi les en-têtes CORS.

### Format d’erreur

Toutes les erreurs, y compris validation (422), 404, 413, 429 et 500 :

```json
{ "error": { "code": "UNSUPPORTED_FORMAT", "message": "Message lisible en français.", "details": {}, "requestId": "a1b2c3d4e5f60718" } }
```

| Code HTTP | `code` | Cas |
| --- | --- | --- |
| 400 | `EMPTY_FILE` | fichier vide |
| 404 | `PROJECT_NOT_FOUND`, `AUDIO_NOT_FOUND`, `JOB_NOT_FOUND`, `NOT_FOUND` | ressource absente |
| 404 | `AUDIO_MISSING` | l’entrée existe en base mais l’objet a disparu du stockage (lecture) |
| 409 | `NO_AUDIO` | job demandé sur un projet sans fichier |
| 409 | `JOB_ALREADY_RUNNING` | un job actif existe déjà pour ce fichier (`details.jobId`) |
| 409 | `JOB_NOT_RETRYABLE`, `JOB_NOT_CANCELLABLE` | transition d’état impossible |
| 413 | `FILE_TOO_LARGE` | au-delà de `SONAR_MAX_UPLOAD_MB` (vérifié avant lecture du corps puis pendant l’écriture) |
| 415 | `UNSUPPORTED_FORMAT` | extension ou contenu hors MP3/WAV/FLAC |
| 415 | `FORMAT_MISMATCH` | contenu réel ≠ extension (ex. FLAC renommé `.mp3`) |
| 416 | `RANGE_NOT_SATISFIABLE` | plage `Range` invalide |
| 422 | `INVALID_AUDIO` | fichier illisible par ffprobe |
| 422 | `DURATION_OUT_OF_RANGE` | durée hors `[SONAR_MIN_DURATION_SECONDS, SONAR_MAX_DURATION_SECONDS]` |
| 422 | `VALIDATION_ERROR` | corps ou paramètres invalides (`details.errors`) |
| 429 | `RATE_LIMITED` | trop de POST/DELETE par minute et par IP (`Retry-After`) |
| 500 | `INTERNAL` | erreur inattendue (aucun détail interne exposé) |
| 503 | `STORAGE_UNAVAILABLE` | MinIO/S3 injoignable |
| 503 | `QUEUE_UNAVAILABLE` | Redis/Celery injoignable : le job est créé **en échec récupérable** (`details.jobId`), relançable via `/retry` |

## Santé

| Route | Réponse |
| --- | --- |
| `GET /health` | `200 {"status":"ok","service":"sonar-api","version":"0.2.0"}` : le processus répond |
| `GET /health/ready` | `200` ou `503` `{"status":"ready"|"degraded","checks":{"database"|"redis"|"storage"|"ffmpeg":{"ok":bool,"detail":str|null,"latencyMs":float|null}}}` |

## Projets

| Route | Rôle |
| --- | --- |
| `GET /api/v1/projects?limit=50&offset=0` | `{items: Project[], total, limit, offset}` (tri : plus récent d’abord, `limit` ≤ 200) |
| `POST /api/v1/projects` | corps `{name (1–200), description? (≤ 2000)}` → `201 Project` |
| `GET /api/v1/projects/{id}` | `Project` |
| `DELETE /api/v1/projects/{id}` | `204` ; annule les jobs actifs, supprime les objets (`projects/{id}/`) puis les lignes en base |

```ts
Project = { id, name, description: string | null, createdAt, updatedAt, audio: AudioAsset[], latestJob: Job | null }
```

## Fichiers audio

### `POST /api/v1/projects/{id}/audio`

`multipart/form-data`, champ `file`. Réponse `201 AudioAsset`.

Contrôles, dans l’ordre :

1. Extension autorisée (`mp3`, `wav`, `flac`).
2. Taille (en-tête `Content-Length`, puis comptage pendant la copie vers un fichier temporaire : le fichier n’est jamais chargé entièrement en mémoire).
3. Signature binaire réelle (RIFF/RF64 WAVE, `fLaC`, ID3/trame MPEG), qui doit correspondre à l’extension.
4. ffprobe : flux audio présent, codec cohérent avec le format, durée dans les bornes.
5. Envoi vers le stockage objet, puis insertion en base. Si l’insertion échoue, l’objet est supprimé.

Le nom d’origine est assaini (caractères de contrôle, chemins, longueur) et conservé pour l’affichage seulement.

```ts
AudioAsset = {
  id, projectId, originalFilename, contentType, fileExtension: 'mp3' | 'wav' | 'flac', fileSize,
  duration: number | null, sampleRate: number | null, channels: number | null, bitrate: number | null,
  codec: string | null, bitsPerSample: number | null, sha256: string | null, tags: Record<string, string> | null,
  createdAt, streamUrl   // URL absolue de /audio/{id}/stream
}
```

### Autres routes

| Route | Rôle |
| --- | --- |
| `GET /api/v1/audio/{id}` | `AudioAsset` |
| `GET /api/v1/audio/{id}/stream` | contenu audio relayé depuis le stockage ; `Range` pris en charge (`206`, `Content-Range`, `Accept-Ranges: bytes`), `416` si hors limites |
| `DELETE /api/v1/audio/{id}` | `204` ; annule les jobs actifs du fichier, supprime l’objet et les dérivés |

## Jobs

### Création et cycle de vie

`POST /api/v1/projects/{id}/jobs`, corps `{audioId?}` (par défaut le fichier le plus récent) → `202 Job`. La réponse revient **immédiatement** ; le traitement s’exécute dans un worker Celery.

```
pending → queued → processing → completed
                             ↘ failed      (erreur ; `error.recoverable` indique si /retry a un sens)
          queued/processing  → cancelled  (POST /cancel)
          failed/cancelled   → queued      (POST /retry, `attempt` + 1)
```

- **Pas de double traitement** : un index unique partiel garantit au plus un job actif (`pending`, `queued` ou `processing`) par fichier. Le worker « réclame » le job par une mise à jour atomique `queued → processing`. Une tâche reçue en double est ignorée. Toutes les écritures du worker sont conditionnées à `status = processing` : une annulation est donc détectée à la prochaine écriture.
- **Reprise sur incident** : une erreur transitoire du stockage provoque jusqu’à `SONAR_JOB_AUTO_RETRIES` nouvelles tentatives automatiques, avec un délai de 5 s × 2ⁿ (événement `job_requeued`). Un job `processing` sans mise à jour depuis `SONAR_JOB_STALE_AFTER_SECONDS` (worker mort) redevient réclamable.

```ts
Job = {
  id, projectId, audioAssetId, status: 'pending' | 'queued' | 'processing' | 'completed' | 'failed' | 'cancelled',
  progress: number,            // 0–1, pondéré par étape
  currentStep: string | null, attempt: number,
  error: { code, message, recoverable: boolean, stepId: string | null } | null,
  steps: { id, label, description, status: 'pending' | 'running' | 'completed' | 'failed' | 'skipped', progress, startedAt?, finishedAt?, message? }[],
  result: JobResult | null,    // présent quand status = completed
  createdAt, startedAt, completedAt, updatedAt,
  lastEventSeq: number | null  // dernier identifiant d’événement (reprise SSE)
}
```

### Étapes du traitement technique (poids dans la progression)

| `id` | Opération réelle | Poids |
| --- | --- | --- |
| `ingest` | présence et taille de l’objet, téléchargement en flux, SHA-256 | 1 |
| `probe` | ffprobe (format, codec, durée, fréquence, canaux, débit, résolution, tags) | 0,5 |
| `measure` | décodage ffmpeg en flux (PCM float) : crête, RMS, facteur de crête, dispersion dynamique, corrélation stéréo, écrêtage, courbe d’énergie, 1 600 pics de forme d’onde. Mêmes définitions que `src/lib/signal.ts` | 2 |
| `loudness` | filtre ffmpeg `ebur128` : loudness intégrée (LUFS), plage (LU), true peak (dBTP) | 1,5 |
| `prepare` | dérivé mono 22 050 Hz WAV stocké sous `projects/{p}/derived/{jobId}/analysis-22050-mono.wav`, plus le manifeste des moteurs futurs | 1 |

```ts
JobResult = {
  engine: { name: 'sonar-technical', version, kind: 'technical' },
  sha256, probe: {...}, measurements: {...}, loudness: { integratedLufs, loudnessRangeLu, truePeakDbtp },
  prepared: { analysisAudio: { storageKey, sampleRate, channels, size }, futureEngines: { id, label, status: 'not_available' }[], note }
}
```

### Actions et lecture

| Route | Rôle |
| --- | --- |
| `GET /api/v1/jobs/{id}` | `Job` : **source de vérité** |
| `GET /api/v1/jobs/{id}/events?after=0&limit=200` | `{items: Event[], nextAfter, jobStatus}` : historique persistant |
| `POST /api/v1/jobs/{id}/retry` | `202 Job` (seulement depuis `failed` ou `cancelled`) |
| `POST /api/v1/jobs/{id}/cancel` | `200 Job` (seulement depuis `pending`, `queued` ou `processing`) |
| `GET /api/v1/jobs/{id}/stream` | flux Server-Sent Events (voir ci-dessous) |

`Event = { seq, id, jobId, type, message, progress, payload, createdAt }` : `seq` est un entier croissant, `id` un UUID.

### `GET /api/v1/jobs/{id}/stream` (SSE)

1. `retry: 3000` puis `event: snapshot` : le `Job` complet, état courant.
2. Les événements persistés d’identifiant > `Last-Event-ID` (en-tête envoyé automatiquement par `EventSource` à la reconnexion), ou > `?after=`. Chaque message a la forme `id: <seq>`, `event: <type>`, `data: {"type", ...payload, "seq", "message"}`.
3. `: keep-alive` toutes les 15 s.
4. `event: end` après un événement terminal (`job_completed`, `job_failed`, `job_cancelled`), puis fermeture. Un job déjà terminé à la connexion reçoit snapshot, événements manquants, puis `end`.
5. Si le job disparaît pendant le flux : `event: error` avec `{code: "JOB_NOT_FOUND", message}`.

Types d’événements :

- cycle de vie : `job_created`, `job_queued`, `job_started`, `job_completed`, `job_failed`, `job_cancelled`, `job_retried`, `job_requeued` ;
- étapes : `stage_started`, `stage_progress` (au plus tous les 10 % ou toutes les secondes), `stage_completed`, `stage_failed` ;
- données : `insight` (valeur technique mesurée : fichier, durée, format, débit, crête, RMS, LUFS…), `measurements` (mesures complètes, une fois).

Leur forme suit le `JobEvent` du frontend (`src/types/project.ts`). La correspondance est faite dans `src/services/api/mappers.ts` : `measurements` → `local_measurements` avec `origin: 'backend'`, `job_retried` → `job_requeued`.

## Écarts avec la proposition du lot 1

| Proposition (lot 1) | Implémenté (mission 02) | Raison |
| --- | --- | --- |
| Routes à la racine | Préfixe `/api/v1` | Versionnement |
| Upload par URL signée + `upload/complete` | `POST /projects/{id}/audio` en multipart, relayé par l’API | Contrôle du format côté serveur avant stockage ; pas d’exposition directe de MinIO au navigateur |
| `GET /jobs/{id}/events` en SSE | SSE sur `/jobs/{id}/stream` ; `/jobs/{id}/events` renvoie l’historique JSON paginé | Séparer historique et flux |
| Pagination par curseur | `limit` / `offset` | Suffisant pour un espace local |
| `GET /projects/{id}/analysis`, `POST /assistant/messages` | **non implémentés** | Aucun moteur d’analyse musicale ni LLM dans cette mission |

## Hors périmètre

Authentification, multi-utilisateur, quotas, URL signées, analyse musicale (stems, tempo, harmonie, structure, transcription, mix), assistant LLM. Voir `ROADMAP.md`.
