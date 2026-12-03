/**
 * SIMULATEUR de traitement — mode démonstration.
 *
 * Seules les étapes `ingest` et `decode` sont réellement exécutées (lecture du
 * fichier et mesures objectives dans le navigateur). Les autres étapes sont
 * temporisées et leurs « premières informations » sont des valeurs de démo.
 */
import { buildStructure } from '@/data/mock/build-structure';
import { profileIdForProject } from '@/data/mock/build-analysis';
import { getProfile } from '@/data/mock/profiles';
import { formatDb, formatTime, prettyNote } from '@/lib/format';
import { readSourceBlob } from '@/services/audio/audio-source';
import { decodeBlob, measureBuffer } from '@/services/audio/decode';
import type { AnalysisJob, JobEvent, JobInsight, Project, StageId } from '@/types';
import type { JobRunner } from './job-runner';
import { stageDuration } from './stages';

const now = () => new Date().toISOString();

function insight(stageId: StageId, label: string, value: string, origin: 'local' | 'demo'): JobInsight {
  return { id: `${stageId}-${label}`, at: now(), stageId, label, value, origin };
}

function demoInsights(project: Project, stageId: StageId): JobInsight[] {
  const profile = getProfile(profileIdForProject(project));
  const isGeneric = profile.id === 'generic';
  const suffix = isGeneric ? ' (exemple)' : '';
  switch (stageId) {
    case 'separation':
      return [insight(stageId, 'Stems', '4 pistes : voix, batterie, basse, autres', 'demo')];
    case 'rhythm':
      return [insight(stageId, 'Tempo', `${profile.bpm} BPM${suffix}`, 'demo'), insight(stageId, 'Signature', '4/4', 'demo')];
    case 'harmony':
      return [insight(stageId, 'Tonalité', `${prettyNote(profile.tonic)} ${profile.mode}${suffix}`, 'demo')];
    case 'structure': {
      const st = buildStructure(profile, project.local?.duration ?? project.track.duration);
      return [insight(stageId, 'Sections', `${st.sections.length} sections${suffix}`, 'demo')];
    }
    case 'vocals':
      return [insight(stageId, 'Tessiture', `${profile.vocal.rangeLow} – ${profile.vocal.rangeHigh}${suffix}`, 'demo')];
    case 'mix':
      return [insight(stageId, 'Loudness', `${profile.mix.integratedLufs} LUFS${suffix}`, 'demo')];
    case 'synthesis':
      return [insight(stageId, 'Genre', `${profile.genre}${isGeneric ? '' : ` · ${profile.subgenres[0]}`}`, 'demo')];
    default:
      return [];
  }
}

export const demoJobRunner: JobRunner = {
  kind: 'demo-simulator',
  run(project: Project, job: AnalysisJob, emit: (event: JobEvent) => void) {
    let cancelled = false;
    const timers = new Set<ReturnType<typeof setTimeout>>();
    const wait = (ms: number) =>
      new Promise<void>((resolve) => {
        const t = setTimeout(() => {
          timers.delete(t);
          resolve();
        }, ms);
        timers.add(t);
      });

    const runLocalStage = async (id: StageId) => {
      if (id === 'ingest') {
        await wait(300);
        const blob = await readSourceBlob(project.track.source);
        emit({ type: 'insight', insight: insight(id, 'Fichier', `${project.track.metadata.format.toUpperCase()} · ${(blob.size / 1048576).toFixed(1).replace('.', ',')} Mo`, 'local') });
        return;
      }
      const blob = await readSourceBlob(project.track.source);
      const buffer = await decodeBlob(blob);
      const measurements = measureBuffer(buffer);
      if (cancelled) return;
      emit({ type: 'local_measurements', measurements });
      emit({ type: 'insight', insight: insight(id, 'Durée', formatTime(measurements.duration), 'local') });
      emit({ type: 'insight', insight: insight(id, 'Crête', formatDb(measurements.peakDbfs) + 'FS', 'local') });
      emit({ type: 'insight', insight: insight(id, 'RMS', formatDb(measurements.rmsDbfs) + 'FS', 'local') });
    };

    const run = async () => {
      emit({ type: 'job_started', at: now() });
      for (const stage of job.stages) {
        if (cancelled) return;
        if (stage.status === 'completed' || stage.status === 'skipped') continue;
        emit({ type: 'stage_started', stageId: stage.id, at: now() });
        try {
          if (stage.executedLocally) {
            emit({ type: 'stage_progress', stageId: stage.id, progress: 0.4 });
            await runLocalStage(stage.id);
          } else {
            const total = stageDuration(stage.id, project.config);
            const ticks = 8;
            for (let i = 1; i <= ticks; i++) {
              await wait(total / ticks);
              if (cancelled) return;
              emit({ type: 'stage_progress', stageId: stage.id, progress: i / ticks });
              if (project.config.simulateFailure && stage.id === 'lyrics' && i === 5) {
                throw Object.assign(new Error('Échec simulé du module Paroles (option de démonstration activée).'), { code: 'DEMO_SIMULATED_FAILURE' });
              }
            }
            demoInsights(project, stage.id).forEach((ins) => emit({ type: 'insight', insight: ins }));
          }
          if (cancelled) return;
          emit({ type: 'stage_completed', stageId: stage.id, at: now() });
        } catch (e) {
          if (cancelled) return;
          const code = (e as { code?: string }).code ?? (stage.executedLocally ? 'LOCAL_DECODE_FAILED' : 'STAGE_FAILED');
          const error = { stageId: stage.id, code, message: e instanceof Error ? e.message : 'Erreur inconnue.', recoverable: true };
          emit({ type: 'stage_failed', stageId: stage.id, at: now(), error });
          emit({ type: 'job_failed', at: now(), error });
          return;
        }
      }
      if (!cancelled) emit({ type: 'job_completed', at: now() });
    };

    void run();
    return () => {
      cancelled = true;
      timers.forEach(clearTimeout);
      timers.clear();
    };
  },
};
