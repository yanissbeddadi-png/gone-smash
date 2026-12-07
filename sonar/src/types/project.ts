import type { AnalysisModuleKind } from './analysis';
import type { LocalAudioMeasurements, Track } from './audio';
import type { ISODate } from './common';

export type ProjectStatus = 'queued' | 'processing' | 'completed' | 'failed';

export type TrackType = 'full_track' | 'instrumental' | 'a_cappella' | 'beat';
export type AnalysisDepth = 'complete' | 'standard' | 'quick';

export type AdvancedOptionKey =
  | 'sourceSeparation'
  | 'detailedTiming'
  | 'vocalAnalysis'
  | 'lyricsAnalysis'
  | 'acousticAnalysis'
  | 'productionAnalysis';

export interface AnalysisConfig {
  trackType: TrackType;
  /** `auto` = détection automatique, sinon identifiant de genre imposé. */
  genre: string;
  depth: AnalysisDepth;
  options: Record<AdvancedOptionKey, boolean>;
  /** Démo uniquement : force l'échec d'un module pour tester l'interface d'erreur. */
  simulateFailure: boolean;
}

/** Lien vers les ressources du backend (projets importés en mode API). */
export interface BackendLink {
  /** URL de base de l'API au moment de la création (ex. http://localhost:8000/api/v1). */
  apiUrl: string;
  projectId: string;
  audioId: string;
  jobId: string;
  /** Dernière séquence d'événement reçue (reprise SSE). */
  lastEventSeq?: number;
  /** Données techniques réellement extraites par le backend (ffprobe, EBU R128, empreinte). */
  technical?: BackendTechnicalInfo;
  /** Rapport du moteur musical du backend (tempo, grille, tonalité), s'il existe. */
  musical?: MusicalReport;
}

export type MusicalStatus = 'completed' | 'partial' | 'unavailable' | 'failed';
/** Niveau d'un indice de confiance heuristique (non calibré : jamais affiché comme une probabilité). */
export type MusicalConfidence = 'high' | 'medium' | 'low' | 'insufficient';

/** Rapport musical réel calculé par le backend (moteur `sonar-musical`). */
export interface MusicalReport {
  analysisId: string;
  status: MusicalStatus;
  engine: string;
  computedAt: ISODate;
  tempo: {
    status: MusicalStatus;
    message?: string;
    bpm?: number;
    confidence?: MusicalConfidence;
    ambiguous: boolean;
    alternatives: { bpm: number; relation: string }[];
    stability?: 'stable' | 'variable' | 'irregular' | 'undetermined';
    segments: { start: number; end: number; bpm: number }[];
  };
  beats: {
    status: MusicalStatus;
    message?: string;
    /** Positions des temps, en secondes. */
    times: number[];
    /** Force de l'attaque à chaque temps (0–1). */
    strengths: number[];
    medianInterval?: number;
    regularity?: number;
  };
  key: {
    status: MusicalStatus;
    message?: string;
    tonic?: number;
    mode?: 'major' | 'minor';
    confidence?: MusicalConfidence;
    alternatives: { tonic: number; mode: 'major' | 'minor'; relation?: string | null }[];
    /** Distribution des 12 classes de hauteur (Do → Si), somme = 1. */
    chroma: number[];
    agreement?: number | null;
    segments: { start: number; end: number; tonic: number; mode: 'major' | 'minor' }[];
  };
}

export interface BackendTechnicalInfo {
  codec?: string | null;
  formatName?: string | null;
  sampleRate?: number | null;
  channels?: number | null;
  bitrate?: number | null;
  bitsPerSample?: number | null;
  fileSize?: number;
  sha256?: string | null;
  integratedLufs?: number | null;
  loudnessRangeLu?: number | null;
  truePeakDbtp?: number | null;
  analysisAudio?: { sampleRate: number; channels: number; size: number } | null;
  futureEngines?: { id: string; label: string; status: string }[];
  engine?: string;
}

export interface Project {
  id: string;
  name: string;
  track: Track;
  status: ProjectStatus;
  config: AnalysisConfig;
  jobId: string;
  createdAt: ISODate;
  updatedAt: ISODate;
  /** Projet fourni avec l'application (données de démonstration). */
  isDemoSeed: boolean;
  favorite: boolean;
  tags: string[];
  /** Mesures réelles (navigateur en mode démo, serveur en mode API). */
  local?: LocalAudioMeasurements;
  /** Présent si le projet vit sur le backend SONAR (import en mode API). */
  backend?: BackendLink;
}

/* ------------------------------------------------------------------ */
/* Jobs d'analyse                                                     */
/* ------------------------------------------------------------------ */

export type JobStatus = 'queued' | 'running' | 'completed' | 'failed' | 'cancelled';
export type StageStatus = 'pending' | 'running' | 'completed' | 'failed' | 'skipped';

export type StageId =
  | 'ingest'
  | 'decode'
  | 'separation'
  | 'rhythm'
  | 'harmony'
  | 'structure'
  | 'vocals'
  | 'lyrics'
  | 'production'
  | 'mix'
  | 'acoustics'
  | 'synthesis'
  // Étapes du pipeline technique du backend (mission 02) — réellement exécutées par le worker.
  | 'probe'
  | 'measure'
  | 'loudness'
  | 'prepare'
  // Moteur musical du backend (mission 03).
  | 'musical_features'
  | 'tempo_detection'
  | 'beat_grid'
  // Moteur musical 1.2.0 (assistant DJ, phase 1a).
  | 'meter_detection'
  | 'structure_analysis'
  | 'key_detection'
  | 'persist_analysis';

export interface JobStage {
  id: StageId;
  label: string;
  description: string;
  module?: AnalysisModuleKind;
  status: StageStatus;
  progress: number;
  startedAt?: ISODate;
  finishedAt?: ISODate;
  /** true si l'étape est réellement exécutée dans le navigateur. */
  executedLocally: boolean;
  /** Où l'étape s'exécute réellement : navigateur, serveur SONAR, ou simulation (démo). */
  executedBy?: 'browser' | 'server' | 'simulated';
  message?: string;
}

export interface JobInsight {
  id: string;
  at: ISODate;
  stageId: StageId;
  label: string;
  value: string;
  /** `local` = mesure réelle (navigateur) ; `backend` = mesure réelle (serveur) ; `demo` = valeur de démonstration. */
  origin: 'local' | 'demo' | 'backend';
}

export interface JobError {
  /** null quand l'erreur ne concerne pas une étape (ex. file d'attente indisponible). */
  stageId: StageId | null;
  code: string;
  message: string;
  recoverable: boolean;
}

export interface AnalysisJob {
  id: string;
  projectId: string;
  status: JobStatus;
  progress: number;
  stages: JobStage[];
  insights: JobInsight[];
  errors: JobError[];
  createdAt: ISODate;
  startedAt?: ISODate;
  finishedAt?: ISODate;
  /** `demo-simulator` dans ce lot ; `backend` quand les événements viendront du serveur. */
  runner: 'demo-simulator' | 'backend';
}

/** Événements de job — même forme que le futur flux SSE/WebSocket du backend. */
export type JobEvent =
  | { type: 'job_started'; at: ISODate }
  | { type: 'stage_started'; stageId: StageId; at: ISODate }
  | { type: 'stage_progress'; stageId: StageId; progress: number }
  | { type: 'stage_completed'; stageId: StageId; at: ISODate; message?: string }
  | { type: 'stage_skipped'; stageId: StageId; reason: string }
  | { type: 'stage_failed'; stageId: StageId; at: ISODate; error: JobError }
  | { type: 'insight'; insight: JobInsight }
  | { type: 'local_measurements'; measurements: LocalAudioMeasurements }
  | { type: 'job_completed'; at: ISODate }
  | { type: 'job_failed'; at: ISODate; error: JobError }
  // Événements propres au backend (flux SSE) :
  | { type: 'job_snapshot'; job: Pick<AnalysisJob, 'status' | 'progress' | 'stages' | 'errors' | 'startedAt' | 'finishedAt'> }
  | { type: 'job_queued'; at: ISODate }
  | { type: 'job_cancelled'; at: ISODate }
  | { type: 'job_requeued'; at: ISODate; reason: string };
