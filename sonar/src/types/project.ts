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
  /** Mesures locales réelles (calculées pendant le traitement). */
  local?: LocalAudioMeasurements;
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
  | 'synthesis';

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
  message?: string;
}

export interface JobInsight {
  id: string;
  at: ISODate;
  stageId: StageId;
  label: string;
  value: string;
  /** `local` = mesure réelle ; `demo` = valeur de démonstration. */
  origin: 'local' | 'demo';
}

export interface JobError {
  stageId: StageId;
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
  | { type: 'job_failed'; at: ISODate; error: JobError };
