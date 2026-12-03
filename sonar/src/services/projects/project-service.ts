'use client';

import { createStages } from '@/services/jobs/stages';
import { indexedDbAudioStore } from '@/services/audio/audio-storage';
import { ApiError } from '@/services/api/client';
import { jobFromApi, jobStateFromApi, measurementsFromApi, metadataFromApi, technicalFromApi } from '@/services/api/mappers';
import { sonarApi } from '@/services/api/sonar-api';
import { startJob, stopAllJobs, stopJob } from '@/services/jobs/job-controller';
import { createId, hashString } from '@/lib/random';
import { currentApiUrl, currentImportMode } from '@/store/connection-store';
import { useProjectsStore } from '@/store/projects-store';
import type { UploadDraft } from '@/store/draft-store';
import type { AnalysisConfig, AnalysisJob, Project } from '@/types';
import type { ApiAudioAsset, ApiJob, ApiProject } from '@/types/api';
import { defaultConfig } from '@/data/mock/seed-projects';

/**
 * Service projets.
 * - Mode démo : implémentation locale (localStorage + IndexedDB) — `createProjectFromDraft`.
 * - Mode API : le projet, le fichier et le job vivent sur le backend — `createBackendProjectFromDraft`.
 *   Le store local garde un miroir (lien `project.backend`) pour l'interface existante.
 */
export function createProjectFromDraft(draft: UploadDraft, config: AnalysisConfig): Project {
  const now = new Date().toISOString();
  const id = createId('prj');
  const jobId = createId('job');
  const project: Project = {
    id,
    name: draft.title,
    track: {
      id: createId('trk'),
      title: draft.title,
      artist: draft.artist || 'Artiste inconnu',
      album: draft.metadata.album,
      duration: draft.metadata.duration,
      metadata: draft.metadata,
      source: { kind: 'upload', storageKey: draft.storageKey },
      artworkHue: hashString(draft.title) % 360,
    },
    status: 'queued',
    config,
    jobId,
    createdAt: now,
    updatedAt: now,
    isDemoSeed: false,
    favorite: false,
    tags: [draft.metadata.format.toUpperCase()],
  };
  const job: AnalysisJob = {
    id: jobId,
    projectId: id,
    status: 'queued',
    progress: 0,
    stages: createStages(config),
    insights: [],
    errors: [],
    createdAt: now,
    runner: 'demo-simulator',
  };
  useProjectsStore.getState().addProject(project, job);
  startJob(id);
  return project;
}

export async function deleteProject(id: string): Promise<void> {
  const store = useProjectsStore.getState();
  const project = store.projects.find((p) => p.id === id);
  if (!project) return;
  if (project.backend) {
    // Suppression côté serveur d'abord (fichiers + jobs). En cas d'échec, rien n'est supprimé localement.
    try {
      await sonarApi.deleteProject(project.backend.apiUrl, project.backend.projectId);
    } catch (e) {
      if (!(e instanceof ApiError && e.status === 404)) throw e;
    }
    stopJob(id);
  }
  store.removeProject(id);
  if (project.track.source.kind === 'upload') {
    const stillUsed = store.projects.some((p) => p.id !== id && p.track.source.storageKey === project.track.source.storageKey);
    if (!stillUsed) await indexedDbAudioStore.delete(project.track.source.storageKey).catch(() => undefined);
  }
}

export function renameProject(id: string, name: string): void {
  const trimmed = name.trim();
  if (!trimmed) return;
  useProjectsStore.getState().updateProject(id, (p) => ({ name: trimmed, track: { ...p.track, title: trimmed } }));
}

export function toggleFavorite(id: string): void {
  useProjectsStore.getState().updateProject(id, (p) => ({ favorite: !p.favorite }));
}

export async function clearAllLocalData(): Promise<void> {
  stopAllJobs();
  const store = useProjectsStore.getState();
  const keys = store.projects.filter((p) => p.track.source.kind === 'upload').map((p) => p.track.source.storageKey);
  store.clearAll();
  await Promise.all(keys.map((k) => indexedDbAudioStore.delete(k).catch(() => undefined)));
}

// ---------------------------------------------------------------------------
// Mode API (backend SONAR)
// ---------------------------------------------------------------------------

export function shouldUseBackend(): boolean {
  return currentImportMode() === 'api';
}

export type LaunchPhase = 'project' | 'upload' | 'job';

function buildRemoteProject(
  apiUrl: string,
  remote: ApiProject,
  audio: ApiAudioAsset,
  job: ApiJob,
  extras: { title?: string; artist?: string; config: AnalysisConfig; local?: Partial<UploadDraft['metadata']>; createdAt?: string },
): { project: Project; job: AnalysisJob } {
  const metadata = metadataFromApi(audio, extras.local);
  const title = extras.title || remote.name;
  const project: Project = {
    id: remote.id,
    name: remote.name,
    track: {
      id: audio.id,
      title,
      artist: extras.artist || metadata.artist || 'Artiste inconnu',
      album: metadata.album,
      duration: metadata.duration,
      metadata,
      source: { kind: 'remote', storageKey: audio.id, url: audio.streamUrl },
      artworkHue: hashString(title) % 360,
    },
    status: job.status === 'completed' ? 'completed' : job.status === 'failed' || job.status === 'cancelled' ? 'failed' : 'processing',
    config: extras.config,
    jobId: job.id,
    createdAt: extras.createdAt ?? remote.createdAt,
    updatedAt: new Date().toISOString(),
    isDemoSeed: false,
    favorite: false,
    tags: [audio.fileExtension.toUpperCase(), 'Backend'],
    local: measurementsFromApi(job.result),
    backend: {
      apiUrl,
      projectId: remote.id,
      audioId: audio.id,
      jobId: job.id,
      lastEventSeq: job.lastEventSeq ?? undefined,
      technical: job.status === 'completed' ? technicalFromApi(audio, job.result) : undefined,
    },
  };
  return { project, job: jobFromApi(job) };
}

/**
 * Import réel : crée le projet sur le backend, envoie le fichier (progression), lance le job.
 * Toute erreur est remontée telle quelle (aucune simulation de réussite). Si l'envoi échoue,
 * le projet distant vide est supprimé pour ne pas laisser d'orphelin.
 */
export async function createBackendProjectFromDraft(
  draft: UploadDraft,
  config: AnalysisConfig,
  opts: { onPhase?: (phase: LaunchPhase) => void; onUploadProgress?: (ratio: number) => void; signal?: AbortSignal } = {},
): Promise<Project> {
  const apiUrl = currentApiUrl();
  const blob = await indexedDbAudioStore.get(draft.storageKey);
  if (!blob) throw new Error('Le fichier importé est introuvable dans ce navigateur : importez-le à nouveau.');

  opts.onPhase?.('project');
  const remote = await sonarApi.createProject(apiUrl, { name: draft.title });
  let audio: ApiAudioAsset;
  try {
    opts.onPhase?.('upload');
    audio = await sonarApi.uploadAudio(apiUrl, remote.id, blob, draft.metadata.fileName, { onProgress: opts.onUploadProgress, signal: opts.signal });
  } catch (e) {
    await sonarApi.deleteProject(apiUrl, remote.id).catch(() => undefined);
    throw e;
  }
  opts.onPhase?.('job');
  let job: ApiJob;
  try {
    job = await sonarApi.startJob(apiUrl, remote.id, audio.id);
  } catch (e) {
    // File indisponible : le job existe en échec (relançable) ; on le récupère pour l'afficher.
    const jobId = e instanceof ApiError ? (e.details.jobId as string | undefined) : undefined;
    if (!jobId) {
      await sonarApi.deleteProject(apiUrl, remote.id).catch(() => undefined);
      throw e;
    }
    job = await sonarApi.getJob(apiUrl, jobId);
  }
  const built = buildRemoteProject(apiUrl, remote, audio, job, { title: draft.title, artist: draft.artist, config, local: draft.metadata });
  useProjectsStore.getState().addProject(built.project, built.job);
  // Le fichier vit désormais sur le backend : la copie locale du brouillon est libérée.
  await indexedDbAudioStore.delete(draft.storageKey).catch(() => undefined);
  startJob(built.project.id);
  return built.project;
}

let syncing: Promise<void> | null = null;

/**
 * Synchronise le miroir local avec le backend (mode API) : ajoute les projets créés ailleurs,
 * met à jour l'état des jobs. Silencieux si le backend est injoignable (l'interface le signale ailleurs).
 */
export function syncBackendProjects(): Promise<void> {
  if (syncing) return syncing;
  const store = useProjectsStore.getState();
  const hasBackendProjects = store.projects.some((p) => p.backend);
  if (!shouldUseBackend() && !hasBackendProjects) return Promise.resolve();
  const apiUrl = currentApiUrl();
  syncing = sonarApi
    .listProjects(apiUrl)
    .then((page) => {
      const s = useProjectsStore.getState();
      for (const remote of page.items) {
        const audio = remote.audio[remote.audio.length - 1];
        const job = remote.latestJob;
        if (!audio || !job) continue;
        const existing = s.projects.find((p) => p.id === remote.id);
        if (!existing) {
          const built = buildRemoteProject(apiUrl, remote, audio, job, { config: defaultConfig });
          s.addProject(built.project, built.job);
          if (built.job.status === 'queued' || built.job.status === 'running') startJob(built.project.id);
          continue;
        }
        const localJob = s.jobs.find((j) => j.projectId === remote.id);
        if (localJob && localJob.id === job.id && localJob.status !== mapStatus(job)) {
          s.updateJob(localJob.id, (j) => ({ ...j, ...jobStateFromApi(job) }));
          const status = job.status === 'completed' ? 'completed' : job.status === 'failed' || job.status === 'cancelled' ? 'failed' : 'processing';
          s.updateProject(remote.id, (p) => ({
            status,
            local: measurementsFromApi(job.result) ?? p.local,
            backend: p.backend ? { ...p.backend, technical: job.status === 'completed' ? technicalFromApi(audio, job.result) : p.backend.technical } : p.backend,
          }));
          if (status === 'processing') startJob(remote.id);
        }
      }
    })
    .catch(() => undefined)
    .finally(() => {
      syncing = null;
    });
  return syncing;
}

function mapStatus(job: ApiJob): AnalysisJob['status'] {
  return jobStateFromApi(job).status;
}
