import type { AudioStem, LocalAudioMeasurements } from './audio';
import type {
  AnalysisEvidence,
  ConfidenceScore,
  DataOrigin,
  ISODate,
  LaneKind,
  Provenance,
  Seconds,
  TimeRef,
} from './common';

/* ------------------------------------------------------------------ */
/* Structure                                                          */
/* ------------------------------------------------------------------ */

export type SectionKind =
  | 'intro'
  | 'verse'
  | 'pre_chorus'
  | 'chorus'
  | 'bridge'
  | 'drop'
  | 'breakdown'
  | 'outro';

export interface MusicalSection {
  id: string;
  kind: SectionKind;
  label: string;
  start: Seconds;
  end: Seconds;
  bars: number;
  /** Énergie relative 0..1. */
  energy: number;
  confidence: ConfidenceScore;
  description: string;
  instruments: string[];
}

export interface MusicalStructure {
  form: string;
  sections: MusicalSection[];
  origin: DataOrigin;
}

/* ------------------------------------------------------------------ */
/* Événements                                                         */
/* ------------------------------------------------------------------ */

export type MusicalEventType =
  | 'drop'
  | 'transition'
  | 'vocal_entry'
  | 'instrument_entry'
  | 'instrument_exit'
  | 'effect'
  | 'harmonic'
  | 'rhythmic'
  | 'peak'
  | 'lyric';

export interface ExcerptRef {
  start: Seconds;
  end: Seconds;
  lane: LaneKind;
}

export interface MusicalEvent {
  id: string;
  type: MusicalEventType;
  start: Seconds;
  end?: Seconds;
  title: string;
  description: string;
  /** Module ou moteur ayant produit la détection. */
  detectedBy: string;
  provenance: Provenance;
  confidence: ConfidenceScore;
  excerpt: ExcerptRef;
  technical?: Record<string, string | number>;
  origin: DataOrigin;
}

/* ------------------------------------------------------------------ */
/* Modules                                                            */
/* ------------------------------------------------------------------ */

export type AnalysisModuleKind =
  | 'production'
  | 'composition'
  | 'vocals'
  | 'lyrics'
  | 'arrangement'
  | 'mix'
  | 'identity'
  | 'acoustics';

export interface Measure {
  id: string;
  label: string;
  value: number | string;
  unit?: string;
  provenance: Provenance;
  origin: DataOrigin;
  hint?: string;
}

export interface Observation {
  id: string;
  title: string;
  body: string;
  provenance: Provenance;
  confidence: ConfidenceScore;
  timestamps: TimeRef[];
  evidence: AnalysisEvidence[];
}

export interface Recommendation {
  id: string;
  title: string;
  body: string;
  provenance: 'creative_recommendation';
  timestamps: TimeRef[];
}

interface ModuleBase<K extends AnalysisModuleKind, D> {
  kind: K;
  title: string;
  summary: string;
  /** Explication accessible, sans jargon. */
  plain: string;
  /** Interprétation avancée, vocabulaire technique. */
  advanced: string;
  confidence: ConfidenceScore;
  measures: Measure[];
  observations: Observation[];
  recommendations: Recommendation[];
  origin: DataOrigin;
  details: D;
}

export interface ChordSegment {
  sectionId: string;
  chords: string[];
  roman: string[];
}

export interface CompositionDetails {
  tonic: string;
  mode: 'majeur' | 'mineur';
  scale: string[];
  progressions: ChordSegment[];
  melodicRange: { low: string; high: string };
  harmonicRhythm: string;
}

export interface InstrumentPresence {
  name: string;
  family: 'percussions' | 'basses' | 'claviers' | 'synthés' | 'cordes' | 'voix' | 'fx';
  role: string;
  /** Présence par section (0..1), même ordre que `structure.sections`. */
  presence: number[];
}

export interface ProductionDetails {
  instruments: InstrumentPresence[];
  effects: { name: string; target: string; timestamps: TimeRef[] }[];
  sampleUsage: string;
}

export interface VocalDetails {
  rangeLow: string;
  rangeHigh: string;
  techniques: string[];
  layers: { name: string; description: string }[];
  /** Densité de flow par section vocale (syllabes / seconde). */
  flow: { sectionId: string; label: string; syllablesPerSecond: number; onBeatRatio: number }[];
}

export interface LyricLine {
  start: Seconds;
  text: string;
  /** Groupe de rime (A, B, C…) ou null. */
  rhyme: string | null;
  sectionId: string;
}

export interface LyricsDetails {
  language: string;
  themes: string[];
  rhymeScheme: string;
  lines: LyricLine[];
  /** Mention explicite : paroles de démonstration écrites pour SONAR. */
  disclaimer: string;
}

export interface ArrangementDetails {
  /** Nombre de couches actives par section. */
  density: { sectionId: string; label: string; layers: number }[];
  techniques: string[];
}

export interface MixDetails {
  spectralBalance: { band: string; value: number; reference: number }[];
  stereoWidth: { band: string; width: number }[];
  loudness: { integratedLufs: number; truePeakDbtp: number; lra: number };
}

export interface IdentityDetails {
  moods: { axis: string; value: number }[];
  references: string[];
  signature: string[];
}

export interface AcousticsDetails {
  spectralCentroid: { t: Seconds; hz: number }[];
  bands: { band: string; energy: number }[];
}

export type CompositionAnalysis = ModuleBase<'composition', CompositionDetails>;
export type ProductionAnalysis = ModuleBase<'production', ProductionDetails>;
export type VocalAnalysis = ModuleBase<'vocals', VocalDetails>;
export type LyricsAnalysis = ModuleBase<'lyrics', LyricsDetails>;
export type ArrangementAnalysis = ModuleBase<'arrangement', ArrangementDetails>;
export type MixAnalysis = ModuleBase<'mix', MixDetails>;
export type IdentityAnalysis = ModuleBase<'identity', IdentityDetails>;
export type AcousticsAnalysis = ModuleBase<'acoustics', AcousticsDetails>;

export type AnalysisModule =
  | CompositionAnalysis
  | ProductionAnalysis
  | VocalAnalysis
  | LyricsAnalysis
  | ArrangementAnalysis
  | MixAnalysis
  | IdentityAnalysis
  | AcousticsAnalysis;

export interface AnalysisModules {
  production: ProductionAnalysis;
  composition: CompositionAnalysis;
  vocals: VocalAnalysis;
  lyrics: LyricsAnalysis;
  arrangement: ArrangementAnalysis;
  mix: MixAnalysis;
  identity: IdentityAnalysis;
  acoustics: AcousticsAnalysis;
}

/* ------------------------------------------------------------------ */
/* Rapport global                                                     */
/* ------------------------------------------------------------------ */

export interface ValueWithConfidence<T> {
  value: T;
  confidence: ConfidenceScore;
}

export interface AnalysisOverview {
  genre: { primary: string; subgenres: string[]; confidence: ConfidenceScore };
  bpm: ValueWithConfidence<number>;
  key: ValueWithConfidence<string>;
  timeSignature: ValueWithConfidence<string>;
  duration: Seconds;
  moods: string[];
  artisticSummary: string;
  technicalSummary: string;
  highlights: string[];
}

export interface ProjectAnalysis {
  projectId: string;
  generatedAt: ISODate;
  /** `demo` dans ce lot : les résultats viennent des fixtures, pas d'un moteur. */
  origin: DataOrigin;
  engine: string;
  overview: AnalysisOverview;
  structure: MusicalStructure;
  events: MusicalEvent[];
  stems: AudioStem[];
  modules: AnalysisModules;
  energyCurve: { t: Seconds; value: number }[];
  /** Mesures réellement calculées sur le fichier, si disponibles. */
  local?: LocalAudioMeasurements;
}
