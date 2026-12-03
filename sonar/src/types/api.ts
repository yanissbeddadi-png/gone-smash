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
  engine?: { name: string; version: string; kind: string };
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
