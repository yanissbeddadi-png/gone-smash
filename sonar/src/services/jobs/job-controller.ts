'use client';

/**
 * Orchestration des jobs : relie un JobRunner au store.
 * - job.runner === 'demo-simulator' : simulateur local (projets de démo, imports en mode démo) ;
 * - job.runner === 'backend' : job réel du backend, suivi en SSE ; relance/annulation via l'API.
 * Un seul runner actif par job ; reprise automatique après rechargement de page.
 */
import { create } from 'zustand';
import { describeError } from '@/services/api/client';
import { jobStateFromApi, measurementsFromApi, musicalFromApi, technicalFromApi } from '@/services/api/mappers';
import { sonarApi } from '@/services/api/sonar-api';
import { useProjectsStore } from '@/store/projects-store';
import { toast } from '@/store/toast-store';
import type { AnalysisJob, JobEvent, ProjectStatus } from '@/types';
import type { ApiJob } from '@/types/api';
import { applyJobEvent, resetForRetry } from './apply-event';
import { createApiJobRunner, type StreamState } from './api-job-runner';
import { demoJobRunner } from './demo-job-runner';
import type { JobRunner } from './job-runner';

/** État de la connexion SSE par job (affiché sur l'écran de traitement). */
export const useStreamStateStore = create<{ states: Record<string, StreamState>; set: (jobId: string, s: StreamState) => void }>()((set) => ({
  states: {},
  set: (jobId, s) => set((st) => ({ states: { ...st.states, [jobId]: s } })),
}));

let seqTimer: ReturnType<typeof setTimeout> | null = null;
const pendingSeq = new Map<string, number>();

function persistSequences() {
  seqTimer = null;
  const store = useProjectsStore.getState();
  pendingSeq.forEach((seq, projectId) => {
    store.updateProject(projectId, (p) => (p.backend ? { backend: { ...p.backend, lastEventSeq: seq } } : {}));
  });
  pendingSeq.clear();
}

/** Enregistre le résultat technique réel (mesures, loudness, ffprobe) quand le job backend est terminé. */
function applyBackendResult(projectId: string, job: ApiJob) {
  if (job.status !== 'completed' || !job.result) return;
  const store = useProjectsStore.getState();
  const project = store.projects.find((p) => p.id === projectId);
  if (!project?.backend) return;
  const measurements = measurementsFromApi(job.result);
  void sonarApi
    .getAudio(project.backend.apiUrl, project.backend.audioId)
    .then((audio) => {
      useProjectsStore.getState().updateProject(projectId, (p) => ({
        backend: p.backend ? { ...p.backend, technical: technicalFromApi(audio, job.result) } : p.backend,
      }));
    })
    .catch(() => undefined);
  if (measurements) {
    store.updateProject(projectId, (p) => ({ local: measurements, track: { ...p.track, duration: measurements.duration } }));
  }
  // Rapport musical réel : relu seulement si le job en a produit un (jamais de valeur par défaut).
  const summary = job.result.analysis;
  if (summary && project.backend.musical?.analysisId !== summary.id) {
    void sonarApi
      .getJobAnalysis(project.backend.apiUrl, job.id)
      .then((analysis) => {
        useProjectsStore.getState().updateProject(projectId, (p) => ({
          backend: p.backend ? { ...p.backend, musical: musicalFromApi(analysis) } : p.backend,
        }));
      })
      .catch(() => undefined);
  }
}

const apiRunner = createApiJobRunner({
  onSequence: (projectId, seq) => {
    pendingSeq.set(projectId, seq);
    if (!seqTimer) seqTimer = setTimeout(persistSequences, 1000);
  },
  onStreamState: (jobId, state) => useStreamStateStore.getState().set(jobId, state),
  onSnapshot: applyBackendResult,
});

function runnerFor(job: AnalysisJob): JobRunner {
  return job.runner === 'backend' ? apiRunner : demoJobRunner;
}

const active = new Map<string, () => void>();

function setProjectStatus(projectId: string, status: ProjectStatus) {
  useProjectsStore.getState().updateProject(projectId, { status });
}

function finish(jobId: string) {
  active.get(jobId)?.();
  active.delete(jobId);
}

export function startJob(projectId: string): void {
  const state = useProjectsStore.getState();
  const project = state.projects.find((p) => p.id === projectId);
  const job = state.jobs.find((j) => j.projectId === projectId);
  if (!project || !job || active.has(job.id)) return;
  if (job.status === 'completed' || job.status === 'failed' || job.status === 'cancelled') return;

  const backend = job.runner === 'backend';
  setProjectStatus(projectId, 'processing');
  let ended = false;
  const emit = (event: JobEvent) => {
    const store = useProjectsStore.getState();
    store.updateJob(job.id, (j) => applyJobEvent(j, event));
    if (event.type === 'local_measurements') store.updateProject(projectId, (p) => ({ local: event.measurements, track: { ...p.track, duration: event.measurements.duration } }));
    if (ended) return;
    if (event.type === 'job_completed') {
      ended = true;
      setTimeout(() => finish(job.id), 0);
      setProjectStatus(projectId, 'completed');
      if (backend && project.backend) {
        const link = project.backend;
        // Le flux ne transporte pas le résultat complet : on le relit (source de vérité).
        void sonarApi.getJob(link.apiUrl, link.jobId).then((j) => applyBackendResult(projectId, j)).catch(() => undefined);
      }
      toast({
        tone: 'success',
        title: backend ? 'Traitement terminé' : 'Analyse de démonstration terminée',
        description: project.name,
        action: { label: 'Voir le rapport', href: `/projects/${projectId}/report` },
      });
    }
    if (event.type === 'job_failed') {
      ended = true;
      setTimeout(() => finish(job.id), 0);
      setProjectStatus(projectId, 'failed');
      toast({ tone: 'error', title: 'Le traitement a échoué', description: event.error.message, action: { label: 'Détails', href: `/projects/${projectId}/processing` } });
    }
    if (event.type === 'job_cancelled') {
      ended = true;
      setTimeout(() => finish(job.id), 0);
      setProjectStatus(projectId, 'failed');
    }
  };
  active.set(job.id, runnerFor(job).run(project, job, emit));
}

export async function retryJob(projectId: string, opts: { disableSimulatedFailure?: boolean } = {}): Promise<void> {
  const store = useProjectsStore.getState();
  const job = store.jobs.find((j) => j.projectId === projectId);
  const project = store.projects.find((p) => p.id === projectId);
  if (!job || !project) return;
  finish(job.id);
  if (job.runner === 'backend' && project.backend) {
    try {
      const fresh = await sonarApi.retryJob(project.backend.apiUrl, project.backend.jobId);
      store.updateJob(job.id, (j) => ({ ...j, ...jobStateFromApi(fresh), insights: [] }));
      store.updateProject(projectId, (p) => ({ backend: p.backend ? { ...p.backend, lastEventSeq: fresh.lastEventSeq ?? p.backend.lastEventSeq } : p.backend }));
    } catch (e) {
      toast({ tone: 'error', title: 'Relance impossible', description: describeError(e) });
      return;
    }
  } else {
    if (opts.disableSimulatedFailure) {
      store.updateProject(projectId, (p) => ({ config: { ...p.config, simulateFailure: false } }));
    }
    store.updateJob(job.id, resetForRetry);
  }
  startJob(projectId);
}

export async function cancelJob(projectId: string): Promise<void> {
  const store = useProjectsStore.getState();
  const job = store.jobs.find((j) => j.projectId === projectId);
  const project = store.projects.find((p) => p.id === projectId);
  if (!job || !project) return;
  if (job.runner === 'backend' && project.backend) {
    try {
      const fresh = await sonarApi.cancelJob(project.backend.apiUrl, project.backend.jobId);
      finish(job.id);
      store.updateJob(job.id, (j) => ({ ...j, ...jobStateFromApi(fresh) }));
      setProjectStatus(projectId, 'failed');
    } catch (e) {
      toast({ tone: 'error', title: 'Annulation impossible', description: describeError(e) });
    }
    return;
  }
  finish(job.id);
  const at = new Date().toISOString();
  store.updateJob(job.id, (j) => ({
    ...j,
    status: 'cancelled',
    finishedAt: at,
    stages: j.stages.map((s) => (s.status === 'running' ? { ...s, status: 'pending', progress: 0 } : s)),
  }));
  setProjectStatus(projectId, 'failed');
}

/** Reprend les jobs en file / en cours (appelé une fois après hydratation). */
export function resumePendingJobs(): void {
  const { jobs } = useProjectsStore.getState();
  jobs.filter((j) => j.status === 'queued' || j.status === 'running').forEach((j) => startJob(j.projectId));
}

export function stopAllJobs(): void {
  active.forEach((cancel) => cancel());
  active.clear();
}

/** Arrête le suivi d'un job (ex. avant suppression du projet). */
export function stopJob(projectId: string): void {
  const job = useProjectsStore.getState().jobs.find((j) => j.projectId === projectId);
  if (job) finish(job.id);
}
