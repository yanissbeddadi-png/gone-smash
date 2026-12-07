# Contrats d’API — backend SONAR (implémentés)

Ce document décrit l’API **réellement implémentée** (mission 02, `backend/`). La documentation OpenAPI générée est servie par le backend : <http://localhost:8000/docs> (Swagger) et `/openapi.json`.

> **Périmètre honnête.** Le backend stocke les fichiers, lance un traitement asynchrone (vérification, ffprobe, mesures du signal, loudness EBU R128, dérivé d’analyse) puis le **moteur musical** `sonar-musical` (tempo, grille rythmique, tonalité — mission 03, voir `MUSICAL_ANALYSIS.md`), et diffuse sa progression en direct. Ce sont des **estimations** avec un niveau de confiance heuristique ; quand le signal ne permet pas de conclure, le résultat est `unavailable`, jamais une valeur par défaut. Genre, signature rythmique, accords, structure, paroles, instruments et stems ne sont **pas** produits (`prepared.futureEngines[*].status = "not_available"`).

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
| `musical_features` | enveloppe d’onsets, chromagramme CQT, MFCC et énergie par bande, par blocs de 60 s (progression réelle) | 3 |
| `tempo_detection` | tempo, ambiguïtés moitié/double, tempo local | 0,5 |
| `beat_grid` | grille rythmique, stabilité, densité d’onsets | 0,5 |
| `meter_detection` | signature (4/4, 3/4) et premiers temps de mesure (moteur 1.2.0) | 0,3 |
| `structure_analysis` | limites et grille de phrases, énergie par mesure, rôles des sections (moteur 1.2.0) | 0,5 |
| `key_detection` | tonalité, alternatives, stabilité par fenêtres | 0,5 |
| `persist_analysis` | enregistrement du rapport dans `musical_analyses` | 0,3 |

Les étapes musicales ne font jamais échouer le job : une erreur ou un dépassement du budget (`MUSICAL_ANALYSIS_TIMEOUT_SECONDS`) devient le statut de l’analyse concernée, et l’étape se termine avec un `message`.

```ts
JobResult = {
  engine: { name: 'sonar-pipeline', version, kind: 'technical+musical', musical: { name: 'sonar-musical', version } },
  sha256, probe: {...}, measurements: {...}, loudness: { integratedLufs, loudnessRangeLu, truePeakDbtp },
  prepared: { analysisAudio: { storageKey, sampleRate, channels, size }, futureEngines: { id, label, status: 'not_available' }[], note },
  // Résumé ; le rapport complet est servi par GET /jobs/{id}/analysis.
  analysis: {
    id, status: AnalysisStatus, engine: { name, version }, schemaVersion: 1,
    tempo: { status, bpm: number | null, confidenceLevel, ambiguous, stability },
    beats: { status, count },
    meter: { status, signature: '4/4' | '3/4' | null, confidenceLevel },   // moteur 1.2.0
    key: { status, tonic: 0..11 | null, mode: 'major' | 'minor' | null, confidenceLevel }
  }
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

### Rapport musical (moteur `sonar-musical`, schéma v1)

| Route | Rôle |
| --- | --- |
| `GET /api/v1/jobs/{id}/analysis` | `MusicalAnalysis` produit par ce job (le plus récent s’il y en a plusieurs) ; `404 ANALYSIS_NOT_FOUND` sinon |
| `GET /api/v1/audio/{id}/analysis` | dernier `MusicalAnalysis` du fichier |
| `GET /api/v1/audio/{id}/analyses` | historique `{id, jobId, engineVersion, status, createdAt}[]`, plus récent en premier : un recalcul ne remplace rien |
| `GET /api/v1/analyses/{id}` | rapport complet |
| `GET /api/v1/analyses/{id}/beats` | `{analysisId, status, bpm, stability, beats}` : grille seule |
| `GET /api/v1/analyses/{id}/key` | `{analysisId, status, key}` : tonalité, alternatives, chroma, fenêtres |
| `GET /api/v1/analyses/{id}/structure` | `{analysisId, meter, structure}` (moteur 1.2.0) ; analyse plus ancienne : `meter` et `structure` `unavailable` (`NOT_IMPLEMENTED` / `NOT_COMPUTED`) ; `404 ANALYSIS_NOT_FOUND` sinon |

```ts
AnalysisStatus = 'completed' | 'partial' | 'unavailable' | 'failed'
// score : indice HEURISTIQUE NON CALIBRÉ (pas une probabilité) — afficher le niveau.
Confidence = { score: number /* 0..1 */, level: 'high' | 'medium' | 'low' | 'insufficient' }
Base = { status: AnalysisStatus, reason?: string, message?: string, method?: object }

MusicalAnalysis = {
  id, jobId: string | null, audioAssetId, projectId,
  engineName: 'sonar-musical', engineVersion: '1.2.1', schemaVersion: 1,
  status: AnalysisStatus, createdAt, durationMs,
  tempo: Base & {
    bpm?, bpmEstimate?, bpmSource?: 'autocorrelation' | 'local-tempo' | 'beat-regression',
    confidence?: Confidence, ambiguous?: boolean,
    alternatives: { bpm, relation: 'half' | 'double', strength }[],
    candidates: { bpm, strength, score }[],
    localTempo: { t, bpm, clarity }[],          // fenêtres de 8 s, pas de 2 s
    segments: { start, end, bpm }[],            // plages de tempo stable
    stability?: { class: 'stable' | 'variable' | 'irregular' | 'undetermined', jitter, drift, regularity }
  },
  beats: Base & {
    count?, times: number[] /* s, 0,1 ms */, strengths: number[] /* 0..1 */,
    firstBeat?, lastBeat?, interval?: { mean, median, std, min, max }, regularity?, meter: null
  },
  key: Base & {
    key?: { tonic: 0..11, tonicName: 'A', mode: 'major' | 'minor', correlation },
    alternatives: (KeyName & { relation: 'relative' | 'parallel' | 'fifth' | null })[],
    chroma: number[12] /* Do → Si, somme 1 */, chromaLabels, entropy, activePitchClasses,
    candidates: KeyName[], confidence?: Confidence,
    stability?: { agreement: number | null, windowsAnalyzed, windowsTotal },
    windows: { start, end, key: KeyName | null, confidence }[], segments: { start, end, tonic, tonicName, mode }[]
  },
  // KeyName (1.2.0) : { tonic, tonicName, mode, camelot: '1A'..'12B' }
  extra: { rhythmDensity, meter: Meter, structure?: Structure, input, engine: { libraries, parameters }, timings }
}

// Moteur 1.2.0 (avant : meter = unavailable / NOT_IMPLEMENTED, pas de structure)
Meter = Base & {
  beatsPerBar?: 4 | 3, signature?: '4/4' | '3/4', phase?, downbeats: number[] /* s */, barCount?,
  phaseChanges: number[] /* s */, confidence?: Confidence,
  alternative?: { beatsPerBar, phase, score } | null,
  stability?: { agreement: number | null, windowsAnalyzed, windowsTotal },
  uncertainZones: { start, end, reason: 'PHASE_DISAGREEMENT' }[],
  candidates?: { beatsPerBar, score }[]            // avec WEAK_ACCENTS
}
Structure = Base & {
  phrases?: Base & { boundaries: { bar, time, strength /* relative au morceau */ }[],
                     grid: { periodBars: 32 | 16 | 8 | 4, offsetBars, share } | null, barCount? },
  energy?: Base & { curve: { bar, start, energy /* 0..1, relative au morceau */ }[],
                    sections: { start, end, startBar, endBar, role: 'intro' | 'build' | 'main' | 'break' | 'outro', energy }[] }
}
```

Raisons `unavailable` / `failed` : `SILENT`, `NO_ONSETS`, `NO_PULSE`, `NO_CLEAR_PULSE`, `NO_TEMPO`, `TOO_FEW_BEATS`, `NO_HARMONIC_CONTENT`, `NOT_ENOUGH_NOTES`, `LOW_CONFIDENCE`, `UNSTABLE_KEY`, `NO_BEATS`, `NOT_ENOUGH_BARS`, `WEAK_ACCENTS`, `NO_DOWNBEATS`, `NOT_COMPUTED`, `ANALYSIS_AUDIO_TOO_SHORT`, `ANALYSIS_AUDIO_UNREADABLE`, `ANALYSIS_TIMEOUT`, `ANALYSIS_ERROR`. Les champs inconnus doivent être ignorés par les clients v1 ; un changement incompatible incrémente `schemaVersion`.

### Événements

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
- données : `insight` (valeur mesurée ou estimée : fichier, durée, format, débit, crête, RMS, LUFS, puis `Tempo`, `Temps détectés`, `Tonalité` — ou « Indéterminé(e) »), `measurements` (mesures complètes, une fois).

Leur forme suit le `JobEvent` du frontend (`src/types/project.ts`). La correspondance est faite dans `src/services/api/mappers.ts` : `measurements` → `local_measurements` avec `origin: 'backend'`, `job_retried` → `job_requeued`.

## Sets DJ (`/api/v1/sets`)

Sans état côté serveur : le navigateur garde la liste des fichiers du set et envoie leurs identifiants (1 à 150). Chaque morceau est lu depuis sa **dernière** analyse musicale. Les scores d’ordre sont heuristiques et ne sont jamais présentés comme des probabilités.

| Route | Corps | Réponse |
| --- | --- | --- |
| `POST /sets/tracks` | `{ audioIds }` | `{ items }` : par identifiant, `analysisStatus` (`completed`, `partial`, `pending`, `none`, `missing`…) et, si analysé, les faits utiles (bpm, `gridOk`, camelot, `keyName`, `meterLevel`, `downbeats`, sections, phrases) |
| `POST /sets/build` | `{ audioIds, shape: rise\|wave\|free, openerId?, closerId?, order? }` | `{ tracks, transitions, excluded, durationSeconds, needsCheckCount, options }` ; `order` impose l’ordre (seules les transitions sont calculées) |
| `POST /sets/rekordbox` | corps de `build` + `{ musicFolder, name }` | fichier `application/xml` (bibliothèque rekordbox : `COLLECTION` avec `TEMPO` et `POSITION_MARK`, une playlist ordonnée) |

Une fiche de transition (`transitions[]`) contient : `technique` (`blend`, `loop`, `echo`, `cut`), `lengthBars`, `outCue` / `inCue` (`bar`, `beat`, `time`, `label`), `pitch` (facteur, pourcentage, BPM cible), `keyRelation`, raisons, avertissements, `needsCheck` + `checkReasons` (vrai sauf premier temps de niveau « élevé » et grille stable) et `steps` (gestes sur DDJ-FLX4). Erreur : `409 NO_ANALYZED_TRACKS` si aucun morceau de la sélection n’est analysé.

## Écarts avec la proposition du lot 1

| Proposition (lot 1) | Implémenté (mission 02) | Raison |
| --- | --- | --- |
| Routes à la racine | Préfixe `/api/v1` | Versionnement |
| Upload par URL signée + `upload/complete` | `POST /projects/{id}/audio` en multipart, relayé par l’API | Contrôle du format côté serveur avant stockage ; pas d’exposition directe de MinIO au navigateur |
| `GET /jobs/{id}/events` en SSE | SSE sur `/jobs/{id}/stream` ; `/jobs/{id}/events` renvoie l’historique JSON paginé | Séparer historique et flux |
| Pagination par curseur | `limit` / `offset` | Suffisant pour un espace local |
| `GET /projects/{id}/analysis` | `GET /jobs/{id}/analysis`, `/audio/{id}/analysis(es)`, `/analyses/{id}` (mission 03) | Un rapport par calcul, rattaché au job et au fichier ; périmètre limité à tempo, grille et tonalité |
| `POST /assistant/messages` | **non implémenté** | Aucun LLM |

## Hors périmètre

Authentification, multi-utilisateur, quotas, URL signées, stems, accords, signature rythmique, structure, transcription, analyse du mix, assistant LLM. Voir `ROADMAP.md`.
