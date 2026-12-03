/**
 * Conversion des réponses du backend vers le modèle du frontend (fonctions pures, testées).
 * Les événements SSE du backend ont déjà la forme des `JobEvent` : seuls quelques types sont adaptés.
 */
import type { AnalysisJob, AudioMetadata, BackendTechnicalInfo, JobError, JobEvent, JobInsight, JobStage, LocalAudioMeasurements, MusicalReport, StageId } from '@/types';
import type { ApiAudioAsset, ApiJob, ApiJobResult, ApiJobStatus, ApiJobStep, ApiMusicalAnalysis } from '@/types/api';

export function mapJobStatus(status: ApiJobStatus): AnalysisJob['status'] {
  switch (status) {
    case 'pending':
    case 'queued':
      return 'queued';
    case 'processing':
      return 'running';
    default:
      return status;
  }
}

export function mapStep(step: ApiJobStep): JobStage {
  return {
    id: step.id as StageId,
    label: step.label,
    description: step.description,
    status: step.status,
    progress: step.progress,
    startedAt: step.startedAt ?? undefined,
    finishedAt: step.finishedAt ?? undefined,
    message: step.message ?? undefined,
    executedLocally: false,
    executedBy: 'server',
  };
}

export function mapJobError(job: Pick<ApiJob, 'error'>): JobError[] {
  if (!job.error) return [];
  return [{ stageId: (job.error.stepId as StageId | null) ?? null, code: job.error.code, message: job.error.message, recoverable: job.error.recoverable }];
}

/** Partie de l'état du job fournie par l'API (snapshot). */
export function jobStateFromApi(job: ApiJob): Pick<AnalysisJob, 'status' | 'progress' | 'stages' | 'errors' | 'startedAt' | 'finishedAt'> {
  return {
    status: mapJobStatus(job.status),
    progress: job.progress,
    stages: job.steps.map(mapStep),
    errors: mapJobError(job),
    startedAt: job.startedAt ?? undefined,
    finishedAt: job.completedAt ?? undefined,
  };
}

export function jobFromApi(job: ApiJob): AnalysisJob {
  return {
    id: job.id,
    projectId: job.projectId,
    createdAt: job.createdAt,
    insights: [],
    runner: 'backend',
    ...jobStateFromApi(job),
  };
}

export function measurementsFromApi(result: ApiJobResult | null | undefined): LocalAudioMeasurements | undefined {
  const m = result?.measurements;
  if (!m) return undefined;
  return {
    origin: 'backend',
    ...m,
    integratedLufs: result?.loudness?.integratedLufs ?? null,
    loudnessRangeLu: result?.loudness?.loudnessRangeLu ?? null,
    truePeakDbtp: result?.loudness?.truePeakDbtp ?? null,
  };
}

export function technicalFromApi(audio: ApiAudioAsset, result: ApiJobResult | null | undefined): BackendTechnicalInfo {
  return {
    codec: result?.probe?.codec ?? audio.codec,
    formatName: result?.probe?.formatName ?? null,
    sampleRate: result?.probe?.sampleRate ?? audio.sampleRate,
    channels: result?.probe?.channels ?? audio.channels,
    bitrate: result?.probe?.bitrate ?? audio.bitrate,
    bitsPerSample: result?.probe?.bitsPerSample ?? audio.bitsPerSample,
    fileSize: audio.fileSize,
    sha256: result?.sha256 ?? audio.sha256,
    integratedLufs: result?.loudness?.integratedLufs ?? null,
    loudnessRangeLu: result?.loudness?.loudnessRangeLu ?? null,
    truePeakDbtp: result?.loudness?.truePeakDbtp ?? null,
    analysisAudio: result?.prepared
      ? { sampleRate: result.prepared.analysisAudio.sampleRate, channels: result.prepared.analysisAudio.channels, size: result.prepared.analysisAudio.size }
      : null,
    futureEngines: result?.prepared?.futureEngines,
    engine: result?.engine ? `${result.engine.name} ${result.engine.version}` : undefined,
  };
}

/**
 * Rapport musical du backend → modèle du frontend. Ne garde que ce qui est affiché (la grille complète
 * est conservée : elle sert à la navigation). Aucune valeur n'est complétée ni arrondie ici.
 */
export function musicalFromApi(a: ApiMusicalAnalysis): MusicalReport {
  const { tempo, beats, key } = a;
  return {
    analysisId: a.id,
    status: a.status,
    engine: `${a.engineName} ${a.engineVersion}`,
    computedAt: a.createdAt,
    tempo: {
      status: tempo.status,
      message: tempo.message ?? undefined,
      bpm: tempo.status === 'completed' ? (tempo.bpm ?? undefined) : undefined,
      confidence: tempo.confidence?.level,
      ambiguous: Boolean(tempo.ambiguous),
      alternatives: (tempo.alternatives ?? []).map((x) => ({ bpm: x.bpm, relation: x.relation })),
      stability: tempo.stability?.class,
      segments: tempo.segments ?? [],
    },
    beats: {
      status: beats.status,
      message: beats.message ?? undefined,
      times: beats.status === 'completed' ? (beats.times ?? []) : [],
      strengths: beats.status === 'completed' ? (beats.strengths ?? []) : [],
      medianInterval: beats.interval?.median,
      regularity: beats.regularity ?? undefined,
    },
    key: {
      status: key.status,
      message: key.message ?? undefined,
      tonic: key.status === 'completed' ? key.key?.tonic : undefined,
      mode: key.status === 'completed' ? key.key?.mode : undefined,
      confidence: key.confidence?.level,
      alternatives: (key.alternatives ?? []).map((x) => ({ tonic: x.tonic, mode: x.mode, relation: x.relation })),
      chroma: key.chroma ?? [],
      agreement: key.stability?.agreement,
      segments: (key.segments ?? []).map((g) => ({ start: g.start, end: g.end, tonic: g.tonic, mode: g.mode })),
    },
  };
}

/** Métadonnées affichées : valeurs du serveur (ffprobe) prioritaires sur l'inspection locale. */
export function metadataFromApi(audio: ApiAudioAsset, local?: Partial<AudioMetadata>): AudioMetadata {
  return {
    ...local,
    fileName: audio.originalFilename,
    fileSize: audio.fileSize,
    mimeType: audio.contentType,
    format: audio.fileExtension,
    duration: audio.duration ?? local?.duration ?? 0,
    sampleRate: audio.sampleRate ?? local?.sampleRate,
    channels: audio.channels ?? local?.channels,
    bitrateKbps: audio.bitrate ? Math.round(audio.bitrate / 1000) : local?.bitrateKbps,
    bitDepth: audio.bitsPerSample ?? local?.bitDepth,
    codec: audio.codec ?? local?.codec,
    title: audio.tags?.title ?? local?.title,
    artist: audio.tags?.artist ?? local?.artist,
    album: audio.tags?.album ?? local?.album,
    year: audio.tags?.date ?? local?.year,
    genreTag: audio.tags?.genre ?? local?.genreTag,
  };
}

type Data = Record<string, unknown>;

/**
 * Traduit un message SSE du backend en JobEvent. Retourne null pour les événements purement
 * informatifs (création du job). `measurements` devient `local_measurements` (origine backend).
 */
export function eventFromSse(name: string, data: Data): JobEvent | null {
  const at = typeof data.at === 'string' ? data.at : new Date().toISOString();
  switch (name) {
    case 'snapshot':
      return { type: 'job_snapshot', job: jobStateFromApi(data as unknown as ApiJob) };
    case 'job_created':
      return null;
    case 'job_queued':
      return { type: 'job_queued', at };
    case 'job_retried':
      return { type: 'job_requeued', at, reason: 'Relance demandée' };
    case 'job_requeued':
      return { type: 'job_requeued', at, reason: String(data.reason ?? 'Erreur transitoire') };
    case 'job_started':
      return { type: 'job_started', at };
    case 'stage_started':
      return { type: 'stage_started', stageId: data.stageId as StageId, at };
    case 'stage_progress':
      return { type: 'stage_progress', stageId: data.stageId as StageId, progress: Number(data.progress ?? 0) };
    case 'stage_completed':
      return { type: 'stage_completed', stageId: data.stageId as StageId, at, message: typeof data.message === 'string' ? data.message : undefined };
    case 'stage_failed':
      return { type: 'stage_failed', stageId: data.stageId as StageId, at, error: data.error as JobError };
    case 'insight':
      return { type: 'insight', insight: { ...(data.insight as JobInsight), origin: 'backend' } };
    case 'measurements':
      return { type: 'local_measurements', measurements: { ...(data.measurements as LocalAudioMeasurements), origin: 'backend' } };
    case 'job_completed':
      return { type: 'job_completed', at };
    case 'job_failed':
      return { type: 'job_failed', at, error: data.error as JobError };
    case 'job_cancelled':
      return { type: 'job_cancelled', at };
    default:
      return null;
  }
}
