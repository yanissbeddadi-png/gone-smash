import {
  AudioWaveform,
  Fingerprint,
  Layers,
  Mic2,
  Music4,
  ScrollText,
  SlidersHorizontal,
  Waves,
  type LucideIcon,
} from 'lucide-react';
import type { AnalysisModuleKind, LaneKind, MusicalEventType, Provenance, SectionKind } from '@/types';

export const moduleOrder: AnalysisModuleKind[] = [
  'production',
  'composition',
  'vocals',
  'lyrics',
  'arrangement',
  'mix',
  'identity',
  'acoustics',
];

export const moduleMeta: Record<AnalysisModuleKind, { label: string; icon: LucideIcon; description: string }> = {
  production: { label: 'Production', icon: AudioWaveform, description: 'Sons, instruments, traitements' },
  composition: { label: 'Composition', icon: Music4, description: 'Tonalité, harmonie, mélodie' },
  vocals: { label: 'Voix', icon: Mic2, description: 'Tessiture, flow, techniques' },
  lyrics: { label: 'Paroles', icon: ScrollText, description: 'Thèmes, rimes, hook' },
  arrangement: { label: 'Arrangement', icon: Layers, description: 'Structure, densité, couches' },
  mix: { label: 'Mixage', icon: SlidersHorizontal, description: 'Loudness, spectre, stéréo' },
  identity: { label: 'Identité artistique', icon: Fingerprint, description: 'Ambiance, signature, univers' },
  acoustics: { label: 'Acoustique', icon: Waves, description: 'Spectre, énergie, mesures' },
};

export const provenanceMeta: Record<Provenance, { label: string; short: string; className: string; description: string }> = {
  measurement: {
    label: 'Mesure objective',
    short: 'Mesure',
    className: 'text-success border-success/30 bg-success-soft',
    description: 'Valeur calculée directement sur le signal.',
  },
  algorithmic: {
    label: 'Détection algorithmique',
    short: 'Détection',
    className: 'text-accent border-accent/30 bg-accent-soft',
    description: 'Résultat d’un algorithme de traitement du signal.',
  },
  ai_interpretation: {
    label: 'Interprétation IA',
    short: 'Interprétation',
    className: 'text-violet border-violet/30 bg-violet-soft',
    description: 'Lecture produite par un modèle : subjective, à discuter.',
  },
  creative_recommendation: {
    label: 'Recommandation créative',
    short: 'Suggestion',
    className: 'text-warning border-warning/30 bg-warning-soft',
    description: 'Piste créative proposée à l’artiste.',
  },
};

export const laneMeta: Record<LaneKind, { label: string; color: string; textClass: string }> = {
  original: { label: 'Original', color: '#C9D1DD', textClass: 'text-stem-original' },
  vocals: { label: 'Voix', color: '#9274FF', textClass: 'text-stem-vocals' },
  drums: { label: 'Batterie', color: '#E8B04B', textClass: 'text-stem-drums' },
  bass: { label: 'Basse', color: '#3DBE8B', textClass: 'text-stem-bass' },
  other: { label: 'Autres instruments', color: '#5488FF', textClass: 'text-stem-other' },
};

export const sectionColor: Record<SectionKind, string> = {
  intro: '#3A4558',
  verse: '#2F4C8A',
  pre_chorus: '#4A4790',
  chorus: '#5B44A8',
  bridge: '#2D6A63',
  drop: '#6A3FB0',
  breakdown: '#33505E',
  outro: '#3A4558',
};

export const eventTypeLabel: Record<MusicalEventType, string> = {
  drop: 'Drop',
  transition: 'Transition',
  vocal_entry: 'Entrée vocale',
  instrument_entry: 'Entrée instrument',
  instrument_exit: 'Sortie instrument',
  effect: 'Effet',
  harmonic: 'Harmonie',
  rhythmic: 'Rythme',
  peak: 'Pic',
  lyric: 'Paroles',
};
