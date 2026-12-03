import type { AnalysisConfig, JobStage, StageId } from '@/types';

interface StageDef {
  id: StageId;
  label: string;
  description: string;
  module?: JobStage['module'];
  /** Durée simulée (ms) en mode démo, pour une analyse complète. */
  demoDurationMs: number;
  executedLocally: boolean;
  requires?: keyof AnalysisConfig['options'];
}

export const STAGE_DEFS: StageDef[] = [
  { id: 'ingest', label: 'Réception du fichier', description: 'Vérification et préparation du fichier source.', demoDurationMs: 600, executedLocally: true },
  { id: 'decode', label: 'Décodage & mesures', description: 'Décodage PCM, crête, RMS, dynamique, corrélation stéréo.', demoDurationMs: 900, executedLocally: true },
  { id: 'separation', label: 'Séparation des sources', description: 'Isolation voix, batterie, basse, autres.', demoDurationMs: 2600, executedLocally: false, requires: 'sourceSeparation' },
  { id: 'rhythm', label: 'Rythme & tempo', description: 'Détection des temps, BPM, signature rythmique.', demoDurationMs: 1300, executedLocally: false, requires: 'detailedTiming' },
  { id: 'harmony', label: 'Harmonie & tonalité', description: 'Chromagramme, tonalité, suite d’accords.', module: 'composition', demoDurationMs: 1500, executedLocally: false },
  { id: 'structure', label: 'Structure', description: 'Segmentation en sections et événements.', module: 'arrangement', demoDurationMs: 1200, executedLocally: false },
  { id: 'vocals', label: 'Analyse vocale', description: 'Tessiture, flow, techniques.', module: 'vocals', demoDurationMs: 1400, executedLocally: false, requires: 'vocalAnalysis' },
  { id: 'lyrics', label: 'Paroles', description: 'Transcription, rimes, thèmes.', module: 'lyrics', demoDurationMs: 1600, executedLocally: false, requires: 'lyricsAnalysis' },
  { id: 'production', label: 'Production', description: 'Instruments, traitements, densité.', module: 'production', demoDurationMs: 1300, executedLocally: false, requires: 'productionAnalysis' },
  { id: 'mix', label: 'Mixage & mastering', description: 'Loudness, balance spectrale, image stéréo.', module: 'mix', demoDurationMs: 1100, executedLocally: false },
  { id: 'acoustics', label: 'Acoustique', description: 'Spectre et descripteurs acoustiques.', module: 'acoustics', demoDurationMs: 900, executedLocally: false, requires: 'acousticAnalysis' },
  { id: 'synthesis', label: 'Synthèse', description: 'Rapport global et interprétations.', module: 'identity', demoDurationMs: 1200, executedLocally: false },
];

const depthFactor = { complete: 1, standard: 0.7, quick: 0.45 } as const;

export function stageDuration(id: StageId, config: AnalysisConfig): number {
  const def = STAGE_DEFS.find((s) => s.id === id);
  return Math.round((def?.demoDurationMs ?? 1000) * depthFactor[config.depth]);
}

export function createStages(config: AnalysisConfig): JobStage[] {
  return STAGE_DEFS.map((d) => {
    const enabled = !d.requires || config.options[d.requires];
    return {
      id: d.id,
      label: d.label,
      description: d.description,
      module: d.module,
      status: enabled ? 'pending' : 'skipped',
      progress: enabled ? 0 : 1,
      executedLocally: d.executedLocally,
      message: enabled ? undefined : 'Désactivé dans la configuration',
    };
  });
}
