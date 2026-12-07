# Architecture SONAR (frontend et liaison au backend)

Ce document explique **comment le code est organisé et pourquoi**. Les contrats serveur sont dans `API_CONTRACTS.md`, l’état d’avancement dans `PROGRESS.md`.

## Pile

Next.js 15 (App Router), React 19, TypeScript strict (`noUncheckedIndexedAccess`), Tailwind 3, Lucide, Wavesurfer.js 7 (lecteur d’import), Recharts 3, Zustand 5 (projets, conversations, brouillon d’import, toasts). Polices Inter et JetBrains Mono auto-hébergées (@fontsource). Aucun appel réseau sortant, aucun secret.

Toutes les pages applicatives sont des composants client : l’état vit dans le navigateur (localStorage et IndexedDB) tant qu’il n’y a pas de backend. Le layout `projects/[id]` est un composant serveur qui ne fait que transmettre l’`id`.

## Arborescence `src/`

```
app/                    routes (App Router) ; (app)/ = groupe avec AppShell
  (app)/dashboard, projects, analyze/{new,configure}, assistant, settings
  (app)/projects/[id]/{processing,report,studio,analysis}
types/                  modèle de domaine centralisé (aucune logique)
config/                 constantes d’app, limites d’upload, métadonnées de modules et couleurs
lib/                    fonctions pures : format, validation et parsing audio, mesures signal, WAV, RNG
data/mock/              TOUTES les données de démo : profils, constructeurs de structure, modules, seed
services/
  audio/                synthèse démo, décodage, stockage IndexedDB, acquisition d’URL, moteur de lecture
  jobs/                 étapes, réducteur d’événements, JobRunner (démo), contrôleur
  analysis/             AnalysisProvider (démo, mémoïsé)
  assistant/            AssistantProvider (démo), détection d’intention
  projects/             création, suppression, renommage, favoris, purge
store/                  stores Zustand (projets persistés, assistant persisté, brouillon en session, toasts)
hooks/                  useProject, useJob, useAnalysis, useHydrated, raccourcis
components/
  ui/                   primitives (Button, Card, Badge, Modal natif, Switch, Segmented, badges de provenance)
  layout/               AppShell (sidebar desktop, barre et navigation basse mobile), providers
  projects/ upload/ processing/ reports/ studio/ analysis/ assistant/ audio/ timeline/ charts/ settings/
```

**Règle :** les composants de présentation ne contiennent aucune donnée fictive. Ils reçoivent un `ProjectAnalysis`, un `AnalysisJob` ou un `Project` venant des services, et les données de démo ne vivent que dans `data/mock/`.

## Modèle de données (`types/`)

- `Track`, `AudioMetadata`, `AudioSource` (`upload` | `demo-synth` | `remote`), `AudioStem`, `LocalAudioMeasurements`.
- `Project`, `AnalysisConfig`, `AnalysisJob`, `JobStage`, `JobInsight`, `JobError`, `JobEvent`.
- `ProjectAnalysis` : `overview`, `structure` (`MusicalStructure` / `MusicalSection`), `events` (`MusicalEvent`), `stems`, `modules` (8 × `ModuleBase<Kind, Details>`), `energyCurve`, `local?`.
- `ChatConversation`, `ChatMessage`, `AssistantBlock` (paragraph, heading, list, metrics, timestamps, excerpt, note).
- Transverses : `ConfidenceScore`, `AnalysisEvidence`, `TimeRef`.

Deux axes séparent la nature des informations, et l’UI les affiche toujours :

- `Provenance` : `measurement` (mesure du signal), `algorithmic` (détection), `ai_interpretation` (interprétation) ou `creative_recommendation` (suggestion).
- `DataOrigin` : `local` (calculé dans le navigateur sur le vrai fichier), `demo` (fixture) ou `backend` (calculé par le serveur : mesures techniques, et depuis la mission 03 tempo, grille et tonalité). Depuis le moteur 1.2.0, le serveur produit aussi la mesure, les premiers temps, les phrases et les sections (`GET /analyses/{id}/structure`) ; l’interface ne les affiche pas encore (phase 1b du constructeur de sets).

## Flux principaux

### Import

`Dropzone` → `validateAudioFile` (extension, MIME, taille) → `inspectAudioFile` (signature binaire `sniffFormat`, en-têtes `parseAudioHeader`, puis décodage `decodeAudioData` pour la durée et les pics). Le `Blob` est rangé dans IndexedDB (`indexedDbAudioStore`) dès l’import, et le brouillon (`draft-store`, sessionStorage) ne garde que les métadonnées et la clé de stockage ; le projet créé à la configuration reprend cette clé. Les URL `blob:` sont créées par `acquireAudio` avec comptage de références, puis révoquées 15 s après la dernière libération ; l’URL de prévisualisation est révoquée au démontage.

### Traitement

`createProjectFromDraft` crée `Project` et `AnalysisJob` (`createStages` selon la configuration), puis `startJob`. Le contrôleur instancie un `JobRunner` ; l’implémentation `demoJobRunner` :

- exécute **réellement** `ingest` (lecture du blob) et `decode` (décodage et `measureSignal` : crête, RMS, crête/RMS, dynamique, corrélation, écrêtage, courbe d’énergie), puis émet `local_measurements` ;
- **simule** les autres étapes avec des durées fixes et des insights marqués `origin: 'demo'` ;
- peut simuler un échec sur l’étape « Paroles » (`config.simulateFailure`) pour tester l’interface d’erreur et la relance.

Chaque `JobEvent` passe par le réducteur pur `applyJobEvent`, testé unitairement. Brancher le backend revient à écrire un `JobRunner` qui lit le flux SSE et émet les mêmes événements, sans toucher à l’UI. Les jobs non terminés sont repris au chargement (`resumePendingJobs`).

### Rapport et analyses

`useAnalysis(project)` → `analysisProvider.getAnalysis(project)`. L’implémentation de démo choisit un profil (`profileIdForProject` : profil du seed, genre imposé, sinon profil générique) et construit structure, événements, stems et modules **à l’échelle de la durée réelle du fichier**. Pour un import, l’origine reste `demo` avec un avertissement explicite ; seules les mesures `local` (badge « Local ») viennent du fichier.

### Lecture audio

`AudioEngine` (`services/audio/audio-engine.ts`) :

- un `HTMLAudioElement` maître sert d’horloge (original) ;
- en mode stems, quatre éléments `<audio>` sont alignés sur le maître, avec correction de dérive au-delà de 60 ms ;
- gère mute/solo/volume par piste, la sélection et la boucle, les extraits (`playExcerpt` sur une piste donnée), la vitesse et le saut.

L’état est exposé via `useSyncExternalStore` (`PlayerProvider` / `usePlayerState`). Le rapport, le studio, les analyses et l’assistant partagent le même lecteur dans la coquille projet ; les boutons de timestamp (`TimeRefButton`) appellent `seek` puis `play`.

L’audio des projets de démo est **synthétisé** (`demo-synth.ts`, OfflineAudioContext, 22,05 kHz mono, rendu par blocs de 4 mesures via `suspend()`, environ 2–3 s). Comme les stems sont rendus séparément, ce qu’on entend correspond à la structure et aux stems affichés.

### Assistant

`AssistantProvider.respond(req, onBlock, signal)` émet des `AssistantBlock` au fil de l’eau. `demoAssistantProvider` détecte une intention par mots-clés (structure, tempo, harmonie, voix, mix, production, paroles, conseils…) et compose une réponse depuis le `ProjectAnalysis`. Chaque réponse se termine par une note « démo ». L’annulation passe par un `AbortSignal`. Un fournisseur LLM implémentera la même interface côté serveur (voir `API_CONTRACTS.md`).

## Persistance

| Clé | Contenu |
| --- | --- |
| `localStorage` `sonar.v1.projects` | projets et jobs (Zustand persist, `skipHydration` et réhydratation manuelle dans `AppProviders`) |
| `localStorage` `sonar.v1.assistant` | conversations |
| `localStorage` `sonar.v1.connection` | mode d’import et URL de l’API |
| `sessionStorage` `sonar.v1.draft` | brouillon d’import (métadonnées seulement) |
| IndexedDB `sonar-audio/files` | fichiers audio importés (`AudioBlobStore`) |

L’audio synthétisé des démos n’est pas persisté ; il est régénéré à la demande et mis en cache en mémoire.

## Liaison au backend (mission 02)

```
navigateur (Next.js)                       backend (infra/docker-compose.yml)
───────────────────                        ─────────────────────────────────
configure-view ──createBackendProjectFromDraft──► POST /projects ─► PostgreSQL
                 (XHR, progression d’envoi)      POST /projects/{id}/audio ─► contrôles + ffprobe ─► MinIO
                                                 POST /projects/{id}/jobs ─► Redis ─► worker Celery
job-controller ─► api-job-runner (EventSource) ◄─ GET /jobs/{id}/stream (SSE : snapshot + événements)
                                                  ▲ le worker écrit job + ProcessingEvent en base
report / studio ─► <audio src=streamUrl> ◄────── GET /audio/{id}/stream (Range)
```

| Élément | Fichier | Rôle |
| --- | --- | --- |
| Préférences de connexion | `store/connection-store.ts` | mode d’import (`demo` ou `api`) et URL de l’API (Paramètres), persistés dans `sonar.v1.connection` |
| Client HTTP | `services/api/client.ts` | délais, `ApiError` (code, détails, `requestId`, `unreachable`), envoi multipart avec progression |
| Endpoints typés | `services/api/sonar-api.ts`, `types/api.ts` | miroir de `backend/app/schemas.py` |
| Conversion | `services/api/mappers.ts` | fonctions pures (testées) : statuts, étapes `executedBy: 'server'`, mesures `origin: 'backend'`, événements SSE → `JobEvent` |
| Création | `services/projects/project-service.ts` | `createBackendProjectFromDraft` : projet → envoi → job. Si l’envoi échoue, le projet distant est supprimé. `deleteProject` supprime aussi côté serveur, `syncBackendProjects` synchronise le miroir local |
| Suivi | `services/jobs/api-job-runner.ts` | `JobRunner` « backend » : SSE, reprise `Last-Event-ID`, relecture `GET /jobs/{id}` après erreur HTTP, état de connexion affiché |
| Orchestration | `services/jobs/job-controller.ts` | choisit le runner selon `job.runner` ; relance et annulation passent par l’API pour les jobs backend |

Le store local reste la source d’affichage. Pour un projet backend, c’est un **miroir** (`project.backend` : `apiUrl`, `projectId`, `audioId`, `jobId`, `lastEventSeq`, `technical`, `musical`) ; l’API reste la source de vérité. L’audio d’un tel projet a une source `remote` (`url = streamUrl`).

**Transition démo → backend** : les données de démonstration (`data/mock/`) ne sont pas supprimées. Elles alimentent les projets de démo et le mode démo, et servent de gabarit au rapport. Pour un projet backend :

- les KPI tempo et tonalité et l’en-tête affichent la valeur **réelle** du rapport musical (`project.backend.musical`) seulement si elle existe. On écrit « ≈ 100 BPM » et « La mineur », avec le niveau de confiance en mots, jamais en pourcentage ; sinon « Indéterminé(e) » avec la raison du moteur. Genre et signature restent « Non disponible » ;
- la carte « Analyse musicale (serveur) » (`components/reports/musical-analysis-card.tsx`) montre les ambiguïtés, la stabilité, les segments, la grille cliquable, le chroma et les alternatives ;
- le Studio ajoute la rangée « Temps » et la grille sur la piste originale (`components/studio/beat-canvas.tsx`, canvas à l’échelle du zoom), ainsi que les boutons temps précédent / suivant (`lib/music.ts` › `beatIndex`) ;
- les mesures réelles portent `origin: 'backend'` (badge « Mesuré (serveur) ») ;
- la carte « Données techniques (serveur) » expose ffprobe, la loudness et le dérivé préparé ;
- les autres sections (structure, événements, synthèses, accords, rubriques) restent des démonstrations signalées.

Flux du rapport musical : `job_completed` → `GET /jobs/{id}` (résumé `result.analysis`) → `GET /jobs/{id}/analysis` → `musicalFromApi` (`services/api/mappers.ts`, testé) → `project.backend.musical`. Aucune valeur n’est complétée côté client : un tempo ou une tonalité `unavailable` n’est jamais affiché.

À chaque nouveau moteur backend, on remplace le module de démo correspondant par sa valeur `backend`.

## Points d’extension restants

| Interface | Fichier | Remplacement prévu |
| --- | --- | --- |
| `JobRunner` | `services/jobs/job-runner.ts` | ✅ `api-job-runner.ts` (SSE `GET /jobs/{id}/stream`) |
| `createProjectFromDraft` | `services/projects/project-service.ts` | ✅ `createBackendProjectFromDraft` (mode `api`) |
| Lecture audio d’un import | `services/audio/audio-source.ts` | ✅ source `remote` (`GET /audio/{id}/stream`) |
| `AnalysisProvider` | `services/analysis/analysis-service.ts` | partiel : le rapport musical réel (`GET /jobs/{id}/analysis`) complète le gabarit de démo ; le reste attend d’autres moteurs |
| `AssistantProvider` | `services/assistant/assistant-service.ts` | `POST /assistant/messages` en streaming (LLM côté serveur) |

## Choix notables

- **Studio en canvas maison** plutôt que Wavesurfer multipiste : un seul jeu de pics par piste, rendu rapide au zoom, sélection par glisser. Wavesurfer reste utilisé pour le lecteur d’import (lecture du `<audio>` réel).
- **Tests unitaires avec `node --test`** : l’installation de Vitest échouait dans l’environnement. Les modules testés n’importent que des types via l’alias `@/`.
- **Mobile** : navigation basse et barre de lecture collante. Le conteneur racine est `relative overflow-x-clip`, et les tables larges sont dans des conteneurs `relative overflow-x-auto` pour que les `sr-only` absolus ne s’échappent pas.
