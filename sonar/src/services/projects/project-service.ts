'use client';

import { createStages } from '@/services/jobs/stages';
import { indexedDbAudioStore } from '@/services/audio/audio-storage';
import { startJob, stopAllJobs } from '@/services/jobs/job-controller';
import { createId, hashString } from '@/lib/random';
import { useProjectsStore } from '@/store/projects-store';
import type { UploadDraft } from '@/store/draft-store';
import type { AnalysisConfig, AnalysisJob, Project } from '@/types';

/**
 * Service projets — implémentation locale (localStorage + IndexedDB).
 * Équivalents backend prévus : POST /projects, DELETE /projects/{id}, PATCH /projects/{id}.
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
