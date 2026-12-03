/**
 * Résolution des URL audio jouables pour un morceau ou ses stems.
 *
 * - upload : blob lu depuis IndexedDB → URL temporaire `blob:`.
 * - demo-synth : rendu par le synthétiseur de démo → WAV → URL `blob:`.
 * - remote (futur) : URL signée fournie par le backend.
 *
 * Les URL `blob:` sont comptées par référence et révoquées (URL.revokeObjectURL)
 * quand plus aucun composant ne les utilise.
 */
import { getProfile } from '@/data/mock/profiles';
import { computePeaks } from '@/lib/signal';
import { encodeWav } from '@/lib/wav';
import type { AudioSource, StemKind } from '@/types';
import { indexedDbAudioStore } from './audio-storage';
import { PEAK_BUCKETS } from './decode';
import { renderDemoTrack } from './demo-synth';

export interface ResolvedAudio {
  url: string;
  /** Enveloppe pré-calculée (évite un second décodage par la waveform). */
  peaks?: number[];
  duration?: number;
}

interface Entry {
  promise: Promise<ResolvedAudio>;
  refs: number;
  revokeTimer?: ReturnType<typeof setTimeout>;
}

const cache = new Map<string, Entry>();
const synthCache = new Map<string, Promise<Record<'mix' | StemKind, ResolvedAudio>>>();

function synthesize(profileId: string) {
  let p = synthCache.get(profileId);
  if (!p) {
    p = renderDemoTrack(getProfile(profileId)).then((r) => {
      const toAudio = (data: Float32Array): ResolvedAudio => ({
        url: URL.createObjectURL(new Blob([encodeWav([data], r.sampleRate)], { type: 'audio/wav' })),
        peaks: computePeaks([data], PEAK_BUCKETS),
        duration: data.length / r.sampleRate,
      });
      return {
        mix: toAudio(r.mix),
        vocals: toAudio(r.stems.vocals),
        drums: toAudio(r.stems.drums),
        bass: toAudio(r.stems.bass),
        other: toAudio(r.stems.other),
      };
    });
    p.catch(() => synthCache.delete(profileId));
    synthCache.set(profileId, p);
  }
  return p;
}

async function load(source: AudioSource, part: 'mix' | StemKind): Promise<ResolvedAudio> {
  if (source.kind === 'demo-synth') return (await synthesize(source.storageKey))[part];
  if (source.kind === 'upload') {
    const blob = await indexedDbAudioStore.get(source.storageKey);
    if (!blob) throw new Error('Fichier audio introuvable dans le stockage local de ce navigateur.');
    return { url: URL.createObjectURL(blob) };
  }
  if (source.url) return { url: source.url };
  throw new Error('Source audio distante non configurée (backend non connecté).');
}

function cacheKey(source: AudioSource, part: 'mix' | StemKind) {
  return `${source.kind}:${source.storageKey}:${part}`;
}

/** Acquiert une URL jouable. Appeler `release` quand elle n'est plus utilisée. */
export function acquireAudio(source: AudioSource, part: 'mix' | StemKind = 'mix'): { promise: Promise<ResolvedAudio>; release: () => void } {
  const key = cacheKey(source, part);
  let entry = cache.get(key);
  if (!entry) {
    entry = { promise: load(source, part), refs: 0 };
    entry.promise.catch(() => cache.delete(key));
    cache.set(key, entry);
  }
  const e = entry;
  e.refs += 1;
  if (e.revokeTimer) clearTimeout(e.revokeTimer);
  let released = false;
  return {
    promise: e.promise,
    release: () => {
      if (released) return;
      released = true;
      e.refs -= 1;
      if (e.refs > 0) return;
      // Délai : évite de redécoder lors d'une navigation entre deux écrans du même projet.
      e.revokeTimer = setTimeout(() => {
        if (e.refs > 0) return;
        cache.delete(key);
        // Les URL synthétisées restent en cache mémoire (réutilisées), les uploads sont libérées.
        if (source.kind === 'upload') e.promise.then((r) => URL.revokeObjectURL(r.url)).catch(() => undefined);
      }, 15_000);
    },
  };
}

/** Lit l'audio brut (pour mesures locales pendant le traitement). */
export async function readSourceBlob(source: AudioSource): Promise<Blob> {
  if (source.kind === 'upload') {
    const blob = await indexedDbAudioStore.get(source.storageKey);
    if (!blob) throw new Error('Fichier audio introuvable dans le stockage local.');
    return blob;
  }
  if (source.kind === 'demo-synth') {
    const mix = (await synthesize(source.storageKey)).mix;
    return fetch(mix.url).then((r) => r.blob());
  }
  if (source.url) {
    const res = await fetch(source.url).catch(() => null);
    if (!res || !res.ok) throw new Error('Fichier audio indisponible sur le backend SONAR (serveur arrêté ou fichier supprimé).');
    return res.blob();
  }
  throw new Error('Source distante sans URL.');
}
