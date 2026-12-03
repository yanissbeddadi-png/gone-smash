/**
 * Assemble un rapport complet de DÉMONSTRATION pour un projet.
 * `origin: 'demo'` partout, sauf `local` (mesures réelles du fichier importé).
 */
import { confidence } from '@/lib/confidence';
import { prettyNote } from '@/lib/format';
import type { LocalAudioMeasurements, Project, ProjectAnalysis } from '@/types';
import { buildModules } from './build-modules';
import { buildEvents, buildStems, buildStructure } from './build-structure';
import { getProfile } from './profiles';

export function profileIdForProject(project: Project): string {
  return project.track.source.kind === 'demo-synth' ? project.track.source.storageKey : 'generic';
}

function energyFromLocal(local: LocalAudioMeasurements) {
  return local.energyCurve.map((p) => ({ t: p.t, value: Math.round(Math.min(1, Math.max(0, (p.db + 42) / 40)) * 100) / 100 }));
}

export function buildDemoAnalysis(project: Project): ProjectAnalysis {
  const profile = getProfile(profileIdForProject(project));
  const local = project.local;
  const duration = local?.duration ?? project.track.duration;
  const structure = buildStructure(profile, duration);
  const events = buildEvents(profile, structure);
  const isSynth = project.track.source.kind === 'demo-synth';
  const stems = buildStems(profile, structure, isSynth);
  const modules = buildModules(profile, structure, local);
  const energyCurve = local
    ? energyFromLocal(local)
    : structure.sections.flatMap((s) => {
        const n = Math.max(2, Math.round((s.end - s.start) / 2));
        return Array.from({ length: n }, (_, i) => ({
          t: Math.round((s.start + ((s.end - s.start) * i) / n) * 10) / 10,
          value: Math.round(Math.min(1, s.energy + Math.sin(i * 1.3) * 0.04) * 100) / 100,
        }));
      });

  return {
    projectId: project.id,
    generatedAt: project.updatedAt,
    origin: 'demo',
    engine: 'sonar-demo-fixtures@0.1',
    overview: {
      genre: { primary: profile.genre, subgenres: profile.subgenres, confidence: confidence(isSynth ? 0.86 : 0.3) },
      bpm: { value: profile.bpm, confidence: confidence(isSynth ? 0.93 : 0.3) },
      key: { value: `${prettyNote(profile.tonic)} ${profile.mode}`, confidence: confidence(isSynth ? 0.81 : 0.3) },
      timeSignature: { value: '4/4', confidence: confidence(0.95) },
      duration,
      moods: profile.moods,
      artisticSummary: profile.artisticSummary,
      technicalSummary: profile.technicalSummary,
      highlights: profile.highlights,
    },
    structure,
    events,
    stems,
    modules,
    energyCurve,
    local,
  };
}
