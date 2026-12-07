/**
 * Réducteur pur : applique un événement de job (simulateur aujourd'hui, flux backend
 * demain) à l'état d'un AnalysisJob. Testé dans tests/apply-event.test.ts.
 */
import type { AnalysisJob, JobEvent, JobStage } from '@/types';

/** Poids des étapes dans la progression globale (identiques à backend/app/pipeline/steps.py pour les étapes serveur). */
const WEIGHTS: Partial<Record<JobStage['id'], number>> = {
  separation: 2,
  measure: 2,
  loudness: 1.5,
  probe: 0.5,
  musical_features: 3,
  tempo_detection: 0.5,
  beat_grid: 0.5,
  meter_detection: 0.3,
  structure_analysis: 0.5,
  key_detection: 0.5,
  persist_analysis: 0.3,
};

function weight(stage: JobStage): number {
  return WEIGHTS[stage.id] ?? 1;
}

export function computeProgress(stages: JobStage[]): number {
  const total = stages.reduce((s, st) => s + weight(st), 0);
  if (total === 0) return 0;
  const done = stages.reduce((s, st) => s + weight(st) * (st.status === 'completed' || st.status === 'skipped' ? 1 : st.progress), 0);
  return Math.min(1, Math.round((done / total) * 1000) / 1000);
}

function mapStage(job: AnalysisJob, id: JobStage['id'], fn: (s: JobStage) => JobStage): AnalysisJob {
  const stages = job.stages.map((s) => (s.id === id ? fn(s) : s));
  return { ...job, stages, progress: computeProgress(stages) };
}

export function applyJobEvent(job: AnalysisJob, event: JobEvent): AnalysisJob {
  switch (event.type) {
    case 'job_started':
      return { ...job, status: 'running', startedAt: job.startedAt ?? event.at, errors: [] };
    case 'stage_started':
      return mapStage(job, event.stageId, (s) => ({ ...s, status: 'running', progress: 0, startedAt: event.at, message: undefined }));
    case 'stage_progress':
      return mapStage(job, event.stageId, (s) => ({ ...s, progress: Math.max(s.progress, Math.min(1, event.progress)) }));
    case 'stage_completed':
      return mapStage(job, event.stageId, (s) => ({ ...s, status: 'completed', progress: 1, finishedAt: event.at, message: event.message ?? s.message }));
    case 'stage_skipped':
      return mapStage(job, event.stageId, (s) => ({ ...s, status: 'skipped', progress: 1, message: event.reason }));
    case 'stage_failed':
      return {
        ...mapStage(job, event.stageId, (s) => ({ ...s, status: 'failed', finishedAt: event.at, message: event.error.message })),
        errors: [...job.errors, event.error],
      };
    case 'insight':
      return job.insights.some((i) => i.id === event.insight.id) ? job : { ...job, insights: [...job.insights, event.insight] };
    case 'local_measurements':
      return job;
    case 'job_completed':
      return { ...job, status: 'completed', progress: 1, finishedAt: event.at };
    case 'job_failed':
      return { ...job, status: 'failed', finishedAt: event.at, errors: job.errors.some((e) => e.code === event.error.code && e.stageId === event.error.stageId) ? job.errors : [...job.errors, event.error] };
    // --- Événements du backend ---
    case 'job_snapshot':
      // État complet renvoyé par l'API (source de vérité) : remplace l'état local, garde les insights reçus.
      return { ...job, ...event.job };
    case 'job_queued':
      return job.status === 'running' ? job : { ...job, status: 'queued' };
    case 'job_requeued':
      return { ...job, status: 'queued', stages: job.stages.map((s) => ({ ...s, status: 'pending' as const, progress: 0, message: undefined })), progress: 0 };
    case 'job_cancelled':
      return {
        ...job,
        status: 'cancelled',
        finishedAt: event.at,
        stages: job.stages.map((s) => (s.status === 'running' ? { ...s, status: 'pending' as const, progress: 0 } : s)),
      };
  }
}

/** Réinitialise les étapes non terminées pour une relance. */
export function resetForRetry(job: AnalysisJob): AnalysisJob {
  const stages = job.stages.map((s) =>
    s.status === 'failed' || s.status === 'running' ? { ...s, status: 'pending' as const, progress: 0, message: undefined, finishedAt: undefined } : s,
  );
  return { ...job, status: 'queued', stages, errors: [], finishedAt: undefined, progress: computeProgress(stages) };
}
