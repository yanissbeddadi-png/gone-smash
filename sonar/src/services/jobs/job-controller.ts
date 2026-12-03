'use client';

/**
 * Orchestration des jobs : relie un JobRunner (démo aujourd'hui) au store.
 * Un seul runner actif par job ; reprise automatique après rechargement de page.
 */
import { useProjectsStore } from '@/store/projects-store';
import { toast } from '@/store/toast-store';
import type { JobEvent, ProjectStatus } from '@/types';
import { applyJobEvent, resetForRetry } from './apply-event';
import { demoJobRunner } from './demo-job-runner';
import type { JobRunner } from './job-runner';

const runner: JobRunner = demoJobRunner;
const active = new Map<string, () => void>();

function setProjectStatus(projectId: string, status: ProjectStatus) {
  useProjectsStore.getState().updateProject(projectId, { status });
}

export function startJob(projectId: string): void {
  const state = useProjectsStore.getState();
  const project = state.projects.find((p) => p.id === projectId);
  const job = state.jobs.find((j) => j.projectId === projectId);
  if (!project || !job || active.has(job.id)) return;
  if (job.status === 'completed' || job.status === 'failed' || job.status === 'cancelled') return;

  setProjectStatus(projectId, 'processing');
  const emit = (event: JobEvent) => {
    const store = useProjectsStore.getState();
    store.updateJob(job.id, (j) => applyJobEvent(j, event));
    if (event.type === 'local_measurements') store.updateProject(projectId, { local: event.measurements, track: { ...project.track, duration: event.measurements.duration } });
    if (event.type === 'job_completed') {
      active.delete(job.id);
      setProjectStatus(projectId, 'completed');
      toast({ tone: 'success', title: 'Analyse de démonstration terminée', description: project.name, action: { label: 'Voir le rapport', href: `/projects/${projectId}/report` } });
    }
    if (event.type === 'job_failed') {
      active.delete(job.id);
      setProjectStatus(projectId, 'failed');
      toast({ tone: 'error', title: 'Le traitement a échoué', description: event.error.message, action: { label: 'Détails', href: `/projects/${projectId}/processing` } });
    }
  };
  active.set(job.id, runner.run(project, job, emit));
}

export function retryJob(projectId: string, opts: { disableSimulatedFailure?: boolean } = {}): void {
  const store = useProjectsStore.getState();
  const job = store.jobs.find((j) => j.projectId === projectId);
  if (!job) return;
  active.get(job.id)?.();
  active.delete(job.id);
  if (opts.disableSimulatedFailure) {
    store.updateProject(projectId, (p) => ({ config: { ...p.config, simulateFailure: false } }));
  }
  store.updateJob(job.id, resetForRetry);
  startJob(projectId);
}

export function cancelJob(projectId: string): void {
  const store = useProjectsStore.getState();
  const job = store.jobs.find((j) => j.projectId === projectId);
  if (!job) return;
  active.get(job.id)?.();
  active.delete(job.id);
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
