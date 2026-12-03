import { computePeaks, measureSignal } from '@/lib/signal';
import type { LocalAudioMeasurements } from '@/types';

export const PEAK_BUCKETS = 1600;

let sharedCtx: AudioContext | null = null;
function decoderContext(): AudioContext {
  if (!sharedCtx) sharedCtx = new AudioContext();
  return sharedCtx;
}

/** Décode un blob audio (MP3, WAV, FLAC) avec le décodeur natif du navigateur. */
export async function decodeBlob(blob: Blob): Promise<AudioBuffer> {
  const data = await blob.arrayBuffer();
  try {
    return await decoderContext().decodeAudioData(data);
  } catch {
    throw new Error('Le navigateur n’a pas pu décoder ce fichier (fichier corrompu ou codec non pris en charge).');
  }
}

export function channelsOf(buffer: AudioBuffer): Float32Array[] {
  return Array.from({ length: Math.min(2, buffer.numberOfChannels) }, (_, i) => buffer.getChannelData(i));
}

/** Mesures objectives réelles sur le signal décodé. */
export function measureBuffer(buffer: AudioBuffer): LocalAudioMeasurements {
  const channels = channelsOf(buffer);
  const m = measureSignal(channels, buffer.sampleRate);
  return {
    origin: 'local',
    decodedSampleRate: buffer.sampleRate,
    channels: buffer.numberOfChannels,
    duration: buffer.duration,
    peaks: computePeaks(channels, PEAK_BUCKETS),
    ...m,
  };
}
