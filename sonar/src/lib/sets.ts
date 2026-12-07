/** Fonctions pures du constructeur de sets (testées dans tests/sets.test.ts). */
import type { SetTrackState } from '@/types/sets';

export const AUDIO_EXTENSIONS = ['mp3', 'wav', 'flac'];

export function isAudioFile(name: string): boolean {
  const ext = name.split('.').pop()?.toLowerCase() ?? '';
  return AUDIO_EXTENSIONS.includes(ext);
}

/** mm:ss (ou h:mm:ss) pour des durées de set. */
export function formatClock(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${r}` : `${m}:${r}`;
}

export type TrackPhase = 'ready' | 'analyzing' | 'failed' | 'missing';

export function trackPhase(t: SetTrackState | undefined): TrackPhase {
  if (!t || t.analysisStatus === 'pending') return 'analyzing';
  if (t.analysisStatus === 'missing') return 'missing';
  if (t.analysisStatus === 'none' || t.analysisStatus === 'failed' || !t.bpm) return 'failed';
  return 'ready';
}

export function downbeatLabel(level: string | null | undefined): { text: string; tone: 'success' | 'warning' | 'neutral' } {
  if (level === 'high') return { text: 'Fiable', tone: 'success' };
  if (level) return { text: 'À vérifier', tone: 'warning' };
  return { text: 'Indéterminé', tone: 'neutral' };
}

/** Déplace l'élément d'index i de `delta` positions (borné). */
export function move<T>(list: T[], i: number, delta: number): T[] {
  const j = Math.min(list.length - 1, Math.max(0, i + delta));
  if (i === j || i < 0 || i >= list.length) return list;
  const out = [...list];
  const [x] = out.splice(i, 1);
  out.splice(j, 0, x as T);
  return out;
}

/** Nom de fichier XML sûr. */
export function xmlFileName(name: string): string {
  return `${name.replace(/[^\p{L}\p{N}._-]+/gu, '_').replace(/^_+|_+$/g, '') || 'set'}.xml`;
}

/** Délai d'attente conseillé après un 429 (détails de l'erreur ou 5 s). */
export function retryDelayMs(details: Record<string, unknown> | undefined): number {
  const s = Number(details?.retryAfterSeconds);
  return Number.isFinite(s) && s > 0 ? Math.min(60, s) * 1000 : 5000;
}
