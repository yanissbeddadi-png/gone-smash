# Contrats d’API — backend SONAR (proposition)

> **Statut : proposition, rien n’est implémenté.** Le frontend actuel n’appelle aucune de ces routes ; il utilise les implémentations de démo listées dans `ARCHITECTURE.md` (« Points d’extension »). Ce document fixe la forme des échanges pour que le backend (FastAPI envisagé) puisse se brancher sans réécrire l’UI. Les types cités sont ceux de `src/types/`, qui font foi. Le backend devra produire du JSON compatible ou fournir un schéma OpenAPI d’où l’on régénérera ces types.

## Conventions

- Base : `NEXT_PUBLIC_SONAR_API_URL` (ex. `https://api.sonar.example/v1`). Aucune clé ni aucun secret côté client.
- Authentification : session par cookie `HttpOnly` ou jeton porteur obtenu par un flux OAuth. Le mécanisme reste **à décider** et ne fait pas partie de ce lot.
- JSON en `camelCase`, dates ISO 8601 UTC, durées en **secondes** (nombre décimal), identifiants opaques (chaînes).
- Toute donnée d’analyse porte `origin: "backend"` ; chaque mesure, observation ou recommandation porte une `provenance` et, si pertinent, une `confidence` (`ConfidenceScore`).
- Pagination : `?cursor=…&limit=…`, réponse `{ items: T[], nextCursor: string | null }`.

### Format d’erreur

```json
{
  "error": {
    "code": "UNSUPPORTED_FORMAT",
    "message": "Le fichier n’est pas un MP3, WAV ou FLAC valide.",
    "details": { "detected": "ogg" },
    "requestId": "req_…"
  }
}
```

| HTTP | Codes |
| --- | --- |
| 400 | `VALIDATION_ERROR`, `UNSUPPORTED_FORMAT`, `FILE_TOO_LARGE`, `DURATION_OUT_OF_RANGE` |
| 401 / 403 | `UNAUTHENTICATED`, `FORBIDDEN` |
| 404 | `PROJECT_NOT_FOUND`, `JOB_NOT_FOUND` |
| 409 | `JOB_ALREADY_RUNNING`, `UPLOAD_NOT_COMPLETED` |
| 413 | `FILE_TOO_LARGE` |
| 429 | `RATE_LIMITED` (en-tête `Retry-After`) |
| 5xx | `INTERNAL`, `ENGINE_UNAVAILABLE` |

Les limites (`200 Mo`, `5 s – 20 min`, MP3/WAV/FLAC) sont les mêmes que `uploadConfig` (`src/config/app.ts`). Le serveur les revérifie toujours.

## Projets et upload

### `POST /projects`

Crée le projet et prépare l’upload direct vers le stockage objet (S3 ou compatible).

```jsonc
// requête
{
  "name": "Mon morceau",
  "file": { "name": "mix.wav", "size": 48211234, "mimeType": "audio/wav", "format": "wav" },
  "metadata": { /* AudioMetadata partiel extrait côté client, indicatif */ },
  "config": { /* AnalysisConfig sans simulateFailure */ }
}
// 201
{
  "project": { /* Project, status "queued" */ },
  "upload": {
    "method": "PUT",
    "url": "https://bucket…/signed",
    "headers": { "Content-Type": "audio/wav" },
    "expiresAt": "2026-12-03T12:00:00Z"
  }
}
```

Pour les fichiers de plus de 100 Mo, la réponse peut proposer un upload multipart (`upload.parts[]` avec une URL signée par partie, puis `POST /projects/{id}/upload/complete` avec les ETags).

### `POST /projects/{id}/upload/complete`

Le serveur vérifie la présence de l’objet, sa signature binaire, puis crée le job. Réponse `202` : `{ "job": AnalysisJob }` avec `runner: "backend"`.

### Lecture

- `GET /projects` → liste paginée de `Project`.
- `GET /projects/{id}` → `Project` (avec `local` si des mesures serveur équivalentes existent).
- `PATCH /projects/{id}` → `{ name?, favorite?, tags? }`.
- `DELETE /projects/{id}` → `204` : supprime le projet, l’audio, les stems et l’analyse.
- `GET /projects/{id}/audio?part=original|vocals|drums|bass|other` → `{ url, expiresAt }`, une URL signée en lecture compatible `Range`, consommée par `AudioEngine`.

## Jobs

- `GET /jobs/{id}` → `AnalysisJob` (instantané, pour la reprise après rechargement).
- `POST /jobs/{id}/retry` → `202` : relance les étapes en échec (`recoverable: true`).
- `POST /jobs/{id}/cancel` → `202`.

### `GET /jobs/{id}/events` (Server-Sent Events)

Chaque message SSE contient un `JobEvent`, **exactement** le type déjà consommé par `applyJobEvent` :

```
event: job
id: 42
data: {"type":"stage_progress","stageId":"separation","progress":0.37}
```

Types : `job_started`, `stage_started`, `stage_progress`, `stage_completed`, `stage_skipped`, `stage_failed`, `insight`, `local_measurements`, `job_completed` et `job_failed`. Les identifiants d’étapes sont ceux de `StageId` : `ingest`, `decode`, `separation`, `rhythm`, `harmony`, `structure`, `vocals`, `lyrics`, `production`, `mix`, `acoustics` et `synthesis`.

- À la reconnexion, le client envoie `Last-Event-ID` ; le serveur rejoue les événements manquants ou envoie d’abord un instantané (`event: snapshot`, `data: AnalysisJob`).
- Un `keep-alive` (commentaire `:`) est envoyé toutes les 15 s.
- Le flux se ferme après `job_completed`, `job_failed` ou une annulation.

Côté client, il suffit d’ajouter un `ApiJobRunner` qui ouvre un `EventSource` et appelle `emit(event)`.

## Analyse

### `GET /projects/{id}/analysis`

- `200` → `ProjectAnalysis` (`origin: "backend"`, `engine` = nom et version du moteur).
- `409` `ANALYSIS_NOT_READY` tant que le job n’est pas `completed`.

Exigences de contenu :

- `structure.sections` couvre `[0, duration]` sans trou ;
- les `MusicalEvent` ont `start`, éventuellement `end`, un `excerpt` (`ExcerptRef` : début, fin et piste à écouter), une `provenance`, une `confidence` et `detectedBy` ;
- chaque module contient `summary`, `plain`, `advanced`, `measures[]`, `observations[]` (avec `timestamps[]` et `evidence[]`), `recommendations[]` et `confidence` ;
- les mesures objectives sont en `provenance: "measurement"`, les détections en `algorithmic`, les textes générés en `ai_interpretation`, les suggestions en `creative_recommendation`.

Option : `GET /projects/{id}/analysis/modules/{kind}` pour charger un module à la demande si le rapport complet devient lourd.

### Pics de forme d’onde

`GET /projects/{id}/peaks?part=original&buckets=1600` → `{ part, buckets, peaks: number[] }`, des valeurs dans `[0, 1]`. Cela évite de décoder les stems dans le navigateur.

## Assistant

### `POST /assistant/messages` (réponse en streaming SSE)

```jsonc
// requête
{ "conversationId": "conv_… | null", "projectId": "proj_… | null", "content": "Où est le drop ?" }
```

Le flux émet :

- `event: conversation`, avec `{ "conversationId": "…" }` (premier message si la conversation est nouvelle) ;
- `event: block`, avec un `AssistantBlock` (paragraph, heading, list, metrics, timestamps, excerpt ou note) ;
- `event: done`, avec `{ "messageId": "…" }` ;
- `event: error`, avec le format d’erreur ci-dessus.

Le modèle de langage est appelé **uniquement côté serveur**, avec l’analyse du projet en contexte. Les références temporelles renvoyées doivent pointer vers des passages existants de `structure`. Le client implémente `AssistantProvider` en lisant ce flux ; l’annulation ferme la connexion (`AbortSignal`).

Routes associées : `GET /assistant/conversations?projectId=…`, `GET /assistant/conversations/{id}` et `DELETE /assistant/conversations/{id}`.

## Hors périmètre de ce document

Facturation, équipes et partage, quotas, webhooks : à spécifier dans un lot ultérieur.
