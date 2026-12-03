/**
 * Inspection d'un fichier importé : validation, signature binaire, métadonnées
 * d'en-tête, décodage pour la durée réelle et l'enveloppe de prévisualisation.
 */
import { uploadConfig } from '@/config/app';
import { parseAudioHeader, sniffFormat, titleFromFileName, validateAudioFile } from '@/lib/audio-file';
import { computePeaks } from '@/lib/signal';
import type { AudioMetadata } from '@/types';
import { channelsOf, decodeBlob, PEAK_BUCKETS } from './decode';

export class AudioInspectionError extends Error {
  constructor(
    message: string,
    public readonly code: 'format' | 'size' | 'empty' | 'signature' | 'decode' | 'duration',
  ) {
    super(message);
    this.name = 'AudioInspectionError';
  }
}

export interface InspectedAudio {
  metadata: AudioMetadata;
  peaks: number[];
  suggestedTitle: string;
}

export async function inspectAudioFile(file: File): Promise<InspectedAudio> {
  const v = validateAudioFile(file, uploadConfig.maxFileSizeBytes);
  if (!v.ok) throw new AudioInspectionError(v.message, v.code);

  const head = new Uint8Array(await file.slice(0, 256 * 1024).arrayBuffer());
  const sniffed = sniffFormat(head);
  if (!sniffed) {
    throw new AudioInspectionError(`« ${file.name} » ne contient pas de données ${v.format.toUpperCase()} valides.`, 'signature');
  }
  const header = parseAudioHeader(head, sniffed);

  let buffer: AudioBuffer;
  try {
    buffer = await decodeBlob(file);
  } catch (e) {
    throw new AudioInspectionError(e instanceof Error ? e.message : 'Décodage impossible.', 'decode');
  }
  const duration = buffer.duration;
  if (duration < uploadConfig.minDurationSeconds) {
    throw new AudioInspectionError(`Le fichier est trop court (${duration.toFixed(1)} s). Minimum : ${uploadConfig.minDurationSeconds} s.`, 'duration');
  }
  if (duration > uploadConfig.maxDurationSeconds) {
    throw new AudioInspectionError(`Le fichier est trop long. Maximum : ${uploadConfig.maxDurationSeconds / 60} min.`, 'duration');
  }

  const metadata: AudioMetadata = {
    fileName: file.name,
    fileSize: file.size,
    mimeType: file.type || `audio/${sniffed}`,
    format: sniffed,
    duration,
    sampleRate: header.sampleRate ?? buffer.sampleRate,
    bitDepth: header.bitDepth,
    bitrateKbps: header.bitrateKbps ?? Math.round((file.size * 8) / duration / 1000),
    channels: header.channels ?? buffer.numberOfChannels,
    codec: header.codec,
    title: header.title || undefined,
    artist: header.artist || undefined,
    album: header.album || undefined,
    year: header.year || undefined,
    genreTag: header.genreTag || undefined,
  };
  return {
    metadata,
    peaks: computePeaks(channelsOf(buffer), PEAK_BUCKETS),
    suggestedTitle: header.title || titleFromFileName(file.name),
  };
}
