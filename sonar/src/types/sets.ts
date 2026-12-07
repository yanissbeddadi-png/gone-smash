/** Constructeur de sets DJ : types des réponses de /api/v1/sets (voir docs/API_CONTRACTS.md). */

export type SetShape = 'rise' | 'wave' | 'free';
export type Technique = 'blend' | 'loop' | 'echo' | 'cut';

export interface SetTrackState {
  id: string;
  name?: string;
  analysisStatus: 'completed' | 'partial' | 'unavailable' | 'failed' | 'pending' | 'none' | 'missing';
  jobStatus?: string | null;
  bpm?: number | null;
  camelot?: string | null;
  keyName?: string | null;
  meterLevel?: string | null;
  gridOk?: boolean;
  duration?: number;
  engineVersion?: string;
}

export interface SetCue {
  bar: number | null;
  beat: number | null;
  time: number;
  label: string;
}

export interface SetTransition {
  fromId: string;
  toId: string;
  technique: Technique;
  techniqueLabel: string;
  difficulty: 'facile' | 'intermédiaire' | 'avancé';
  lengthBars: number;
  outCue: SetCue;
  inCue: SetCue;
  pitch: { factor: number; pitchPercent: number; targetBpm: number; label: string } | null;
  keyRelation: string;
  keyLabel: string;
  reasons: string[];
  warnings: string[];
  needsCheck: boolean;
  checkReasons: string[];
  steps: string[];
  loopBeats?: number;
  playUntilA: number;
}

export interface BuiltSetTrack {
  id: string;
  name: string;
  position: number;
  bpm: number;
  camelot: string | null;
  keyName: string | null;
  meterLevel: string | null;
  gridOk: boolean;
  playFrom: number;
  playUntil: number;
  cues: { name: string; time: number; hot?: number; end?: number; loop?: boolean }[];
}

export interface BuiltSet {
  tracks: BuiltSetTrack[];
  transitions: SetTransition[];
  excluded: { id: string; name: string; reason: string }[];
  durationSeconds: number;
  needsCheckCount: number;
}

export interface SetOptions {
  shape: SetShape;
  openerId: string | null;
  closerId: string | null;
}
