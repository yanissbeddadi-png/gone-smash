/**
 * Types des réponses du backend SONAR (JSON camelCase) — miroir de backend/app/schemas.py.
 * Documentés dans docs/API_CONTRACTS.md.
 */

export type ApiJobStatus = 'pending' | 'queued' | 'processing' | 'completed' | 'failed' | 'cancelled';

export interface ApiErrorBody {
  error: { code: string; message: string; details?: Record<string, unknown>; requestId?: string | null };
}

export interface ApiAudioAsset {
  id: string;
  projectId: string;
  originalFilename: string;
  contentType: string;
  fileExtension: 'mp3' | 'wav' | 'flac';
  fileSize: number;
  duration: number | null;
  sampleRate: number | null;
  channels: number | null;
  bitrate: number | null;
  codec: string | null;
  bitsPerSample: number | null;
  sha256: string | null;
  tags: Record<string, string> | null;
  createdAt: string;
  streamUrl: string;
}

export interface ApiJobStep {
  id: string;
  label: string;
  description: string;
  status: 'pending' | 'running' | 'completed' | 'failed' | 'skipped';
  progress: number;
  startedAt?: string | null;
  finishedAt?: string | null;
  message?: string | null;
}

export interface ApiMeasurements {
  decodedSampleRate: number;
  channels: number;
  duration: number;
  peakDbfs: number;
  rmsDbfs: number;
  crestDb: number;
  dynamicSpreadDb: number;
  stereoCorrelation: number | null;
  clippedRatio: number;
  peaks: number[];
  energyCurve: { t: number; db: number }[];
}

export interface ApiJobResult {
  sha256?: string;
  probe?: {
    formatName: string;
    codec: string | null;
    duration: number | null;
    sampleRate: number | null;
    channels: number | null;
    bitrate: number | null;
    bitsPerSample: number | null;
    tags: Record<string, string>;
  };
  measurements?: ApiMeasurements;
  loudness?: { integratedLufs: number | null; loudnessRangeLu: number | null; truePeakDbtp: number | null };
  prepared?: {
    analysisAudio: { storageKey: string; sampleRate: number; channels: number; size: number };
    futureEngines: { id: string; label: string; status: string }[];
    note: string;
  };
  engine?: { name: string; version: string; kind: string; musical?: { name: string; version: string } };
  /** Résumé du rapport musical (mission 03) ; le rapport complet est servi par /jobs/{id}/analysis. */
  analysis?: ApiAnalysisSummary;
}

/* ------------------------------------------------------------------ */
/* Moteur musical — miroir de backend/app/analysis/schemas.py (v1)    */
/* ------------------------------------------------------------------ */

export type ApiAnalysisStatus = 'completed' | 'partial' | 'unavailable' | 'failed';
export type ApiConfidenceLevel = 'high' | 'medium' | 'low' | 'insufficient';
/** `score` : indice heuristique non calibré (pas une probabilité). Afficher `level`. */
export interface ApiConfidence {
  score: number;
  level: ApiConfidenceLevel;
}

interface ApiAnalysisBase {
  status: ApiAnalysisStatus;
  reason?: string | null;
  message?: string | null;
}

export interface ApiTempoResult extends ApiAnalysisBase {
  bpm?: number | null;
  bpmEstimate?: number | null;
  bpmSource?: string | null;
  confidence?: ApiConfidence | null;
  ambiguous?: boolean | null;
  alternatives?: { bpm: number; relation: string; strength?: number | null }[];
  localTempo?: { t: number; bpm: number; clarity: number }[];
  segments?: { start: number; end: number; bpm: number }[];
  stability?: { class: 'stable' | 'variable' | 'irregular' | 'undetermined'; jitter?: number | null; drift?: number | null; regularity?: number | null } | null;
}

export interface ApiBeatsResult extends ApiAnalysisBase {
  count?: number | null;
  times?: number[];
  strengths?: number[];
  interval?: { mean: number; median: number; std: number; min: number; max: number } | null;
  regularity?: number | null;
}

export interface ApiKeyName {
  tonic: number;
  tonicName: string;
  mode: 'major' | 'minor';
  correlation: number;
}

export interface ApiKeyResult extends ApiAnalysisBase {
  key?: ApiKeyName | null;
  alternatives?: (ApiKeyName & { relation?: 'relative' | 'parallel' | 'fifth' | null })[];
  chroma?: number[];
  chromaLabels?: string[];
  confidence?: ApiConfidence | null;
  stability?: { agreement: number | null; windowsAnalyzed: number; windowsTotal: number } | null;
  segments?: { start: number; end: number; tonic: number; tonicName: string; mode: 'major' | 'minor' }[];
}

export interface ApiMusicalAnalysis {
  id: string;
  jobId: string | null;
  audioAssetId: string;
  projectId: string;
  engineName: string;
  engineVersion: string;
  schemaVersion: number;
  status: ApiAnalysisStatus;
  createdAt: string;
  durationMs: number | null;
  tempo: ApiTempoResult;
  beats: ApiBeatsResult;
  key: ApiKeyResult;
  extra: Record<string, unknown>;
}

export interface ApiAnalysisSummary {
  id: string;
  status: ApiAnalysisStatus;
  engine: { name: string; version: string };
  schemaVersion: number;
}

export interface ApiJob {
  id: string;
  projectId: string;
  audioAssetId: string;
  status: ApiJobStatus;
  progress: number;
  currentStep: string | null;
  error: { code: string; message: string; recoverable: boolean; stepId: string | null } | null;
  attempt: number;
  steps: ApiJobStep[];
  result: ApiJobResult | null;
  createdAt: string;
  startedAt: string | null;
  completedAt: string | null;
  updatedAt: string;
  lastEventSeq: number | null;
}

export interface ApiProject {
  id: string;
  name: string;
  description: string | null;
  createdAt: string;
  updatedAt: string;
  audio: ApiAudioAsset[];
  latestJob: ApiJob | null;
}

export interface ApiProjectPage {
  items: ApiProject[];
  total: number;
  limit: number;
  offset: number;
}

export interface ApiReadiness {
  status: 'ready' | 'degraded';
  checks: Record<string, { ok: boolean; detail: string | null; latencyMs: number | null }>;
}
