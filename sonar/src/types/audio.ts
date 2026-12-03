import type { DataOrigin, Seconds, StemKind } from './common';

export type AudioFormat = 'mp3' | 'wav' | 'flac';

/** Métadonnées extraites localement du fichier (en-têtes + balises). */
export interface AudioMetadata {
  fileName: string;
  fileSize: number;
  mimeType: string;
  format: AudioFormat;
  duration: Seconds;
  sampleRate?: number;
  bitDepth?: number;
  bitrateKbps?: number;
  channels?: number;
  codec?: string;
  title?: string;
  artist?: string;
  album?: string;
  year?: string;
  genreTag?: string;
}

/**
 * Provenance du fichier audio d'un morceau.
 * - upload : fichier importé, conservé dans IndexedDB sous `storageKey`.
 * - demo-synth : audio de démonstration synthétisé dans le navigateur.
 * - remote : fichier stocké par le backend SONAR, lu via `GET /audio/{id}/stream` (`url`).
 */
export type AudioSourceKind = 'upload' | 'demo-synth' | 'remote';

export interface AudioSource {
  kind: AudioSourceKind;
  /** Clé IndexedDB (upload), identifiant de profil (demo-synth) ou identifiant audio backend (remote). */
  storageKey: string;
  /** URL de lecture (remote uniquement). */
  url?: string;
}

export interface Track {
  id: string;
  title: string;
  artist: string;
  album?: string;
  duration: Seconds;
  metadata: AudioMetadata;
  source: AudioSource;
  /** Teinte utilisée pour la pochette générée (0-360). */
  artworkHue: number;
}

export type StemStatus = 'available' | 'simulated' | 'unavailable';

/** Piste séparée (stem). `peaks` = enveloppe normalisée pour l'affichage. */
export interface AudioStem {
  id: string;
  kind: StemKind;
  label: string;
  status: StemStatus;
  origin: DataOrigin;
  /** Audio réel du stem quand il existe (démo synthétisée ou futur backend). */
  source?: AudioSource;
  peaks: number[];
}

/**
 * Mesures objectives calculées sur le vrai signal : dans le navigateur (`local`)
 * ou par le worker du backend (`backend`, même définition — voir backend/app/audio.py).
 */
export interface LocalAudioMeasurements {
  origin: 'local' | 'backend';
  decodedSampleRate: number;
  channels: number;
  duration: Seconds;
  peakDbfs: number;
  rmsDbfs: number;
  crestDb: number;
  /** Écart entre le 95e et le 10e centile de RMS court terme (dB). */
  dynamicSpreadDb: number;
  /** Corrélation G/D (-1..1), null si mono. */
  stereoCorrelation: number | null;
  clippedRatio: number;
  /** Enveloppe normalisée (0..1) pour la waveform. */
  peaks: number[];
  /** RMS court terme en dBFS, échantillonné régulièrement. */
  energyCurve: { t: Seconds; db: number }[];
  /** Loudness EBU R128 (backend uniquement). */
  integratedLufs?: number | null;
  loudnessRangeLu?: number | null;
  truePeakDbtp?: number | null;
}
