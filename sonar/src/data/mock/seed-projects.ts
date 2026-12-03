/**
 * Projets de DÉMONSTRATION injectés au premier lancement (et restaurables depuis
 * les paramètres). L'audio est synthétisé localement à partir du profil.
 */
import type { AnalysisConfig, AnalysisJob, Project, ProjectStatus } from '@/types';
import { profileDuration } from './build-structure';
import { demoProfiles } from './profiles';
import { createStages } from '@/services/jobs/stages';

export const defaultConfig: AnalysisConfig = {
  trackType: 'full_track',
  genre: 'auto',
  depth: 'complete',
  options: {
    sourceSeparation: true,
    detailedTiming: true,
    vocalAnalysis: true,
    lyricsAnalysis: true,
    acousticAnalysis: true,
    productionAnalysis: true,
  },
  simulateFailure: false,
};

const SEEDS: { profileId: string; status: ProjectStatus; daysAgo: number; favorite?: boolean; projectId: string }[] = [
  { projectId: 'demo-nuit-blanche', profileId: 'nuit-blanche', status: 'completed', daysAgo: 1, favorite: true },
  { projectId: 'demo-glass-horizon', profileId: 'glass-horizon', status: 'completed', daysAgo: 3 },
  { projectId: 'demo-velours', profileId: 'velours', status: 'completed', daysAgo: 6, favorite: true },
  { projectId: 'demo-lignes-de-fuite', profileId: 'lignes-de-fuite', status: 'queued', daysAgo: 0 },
];

export function buildSeedData(now: number = Date.now()): { projects: Project[]; jobs: AnalysisJob[] } {
  const projects: Project[] = [];
  const jobs: AnalysisJob[] = [];
  for (const seed of SEEDS) {
    const p = demoProfiles.find((x) => x.id === seed.profileId);
    if (!p) continue;
    const created = new Date(now - seed.daysAgo * 86400_000 - 3600_000).toISOString();
    const duration = Math.round(profileDuration(p) * 100) / 100;
    const jobId = `job-${seed.projectId}`;
    const done = seed.status === 'completed';
    projects.push({
      id: seed.projectId,
      name: p.title,
      track: {
        id: `trk-${seed.projectId}`,
        title: p.title,
        artist: p.artist,
        album: p.album,
        duration,
        artworkHue: p.hue,
        source: { kind: 'demo-synth', storageKey: p.id },
        metadata: {
          fileName: `${p.id}.wav`,
          fileSize: Math.round(duration * 22050 * 2),
          mimeType: 'audio/wav',
          format: 'wav',
          duration,
          sampleRate: 22050,
          bitDepth: 16,
          channels: 1,
          codec: 'PCM (synthèse locale)',
          title: p.title,
          artist: p.artist,
          album: p.album,
          year: p.year,
        },
      },
      status: seed.status,
      config: defaultConfig,
      jobId,
      createdAt: created,
      updatedAt: created,
      isDemoSeed: true,
      favorite: seed.favorite ?? false,
      tags: p.tags,
    });
    const stages = createStages(defaultConfig).map((s) =>
      done ? { ...s, status: 'completed' as const, progress: 1, startedAt: created, finishedAt: created } : s,
    );
    jobs.push({
      id: jobId,
      projectId: seed.projectId,
      status: done ? 'completed' : 'queued',
      progress: done ? 1 : 0,
      stages,
      insights: [],
      errors: [],
      createdAt: created,
      startedAt: done ? created : undefined,
      finishedAt: done ? created : undefined,
      runner: 'demo-simulator',
    });
  }
  return { projects, jobs };
}
