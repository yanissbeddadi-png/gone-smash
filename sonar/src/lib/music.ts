/**
 * Mise en forme des résultats du moteur musical (noms de tonalité en français, niveaux de confiance).
 * Les indices de confiance du backend sont heuristiques et non calibrés : on n'affiche que leur niveau,
 * jamais un pourcentage.
 */
import type { MusicalConfidence, MusicalReport } from '@/types';

const NOTES_MAJOR = ['Do', 'Ré♭', 'Ré', 'Mi♭', 'Mi', 'Fa', 'Fa♯', 'Sol', 'La♭', 'La', 'Si♭', 'Si'];
const NOTES_MINOR = ['Do', 'Do♯', 'Ré', 'Mi♭', 'Mi', 'Fa', 'Fa♯', 'Sol', 'Sol♯', 'La', 'Si♭', 'Si'];
/** Libellés des 12 classes de hauteur du chromagramme (Do → Si). */
export const PITCH_CLASSES = ['Do', 'Do♯', 'Ré', 'Ré♯', 'Mi', 'Fa', 'Fa♯', 'Sol', 'Sol♯', 'La', 'La♯', 'Si'];

export function keyNameFr(tonic: number, mode: 'major' | 'minor'): string {
  const notes = mode === 'major' ? NOTES_MAJOR : NOTES_MINOR;
  return `${notes[((tonic % 12) + 12) % 12]} ${mode === 'major' ? 'majeur' : 'mineur'}`;
}

export const confidenceWord: Record<MusicalConfidence, string> = {
  high: 'élevée',
  medium: 'moyenne',
  low: 'faible',
  insufficient: 'insuffisante',
};

/**
 * Tempo : le niveau renvoyé par le backend mesure la CLARTÉ de la pulsation, pas la justesse du BPM.
 * Mesuré sur 59 enregistrements réels (docs/MUSICAL_BENCHMARK.md) : BPM juste dans 75 % des cas au niveau
 * « élevé », 82 % au niveau « moyen », 70 % au niveau « faible ». On ne l'affiche donc pas comme une confiance.
 */
export const pulseWord: Record<MusicalConfidence, string> = {
  high: 'nette',
  medium: 'moyenne',
  low: 'faible',
  insufficient: 'insuffisante',
};

/** Libellé court du niveau, selon l'analyse (tempo : clarté de la pulsation ; tonalité : indice heuristique). */
export function levelLabel(kind: 'tempo' | 'key', level: MusicalConfidence): string {
  return kind === 'tempo' ? `Pulsation ${pulseWord[level]}` : `Indice ${keyIndexWord[level]}`;
}

/** Tonalité : indice heuristique. Sur le corpus réel, 60 % de tonalités exactes au niveau « élevé », 25 % au « faible ». */
export const keyIndexWord: Record<MusicalConfidence, string> = {
  high: 'élevé',
  medium: 'moyen',
  low: 'faible',
  insufficient: 'insuffisant',
};

export const stabilityWord: Record<NonNullable<MusicalReport['tempo']['stability']>, string> = {
  stable: 'stable',
  variable: 'variable',
  irregular: 'irrégulière',
  undetermined: 'indéterminée',
};

export const relationWord: Record<string, string> = {
  half: 'moitié',
  double: 'double',
  relative: 'relative',
  parallel: 'homonyme',
  fifth: 'quinte',
};

/** Nombre à la française, sans décimale inutile (100 ; 99,5). */
export function formatBpm(bpm: number): string {
  const r = Math.round(bpm * 10) / 10;
  return (Number.isInteger(r) ? String(r) : r.toFixed(1)).replace('.', ',');
}

/** Tempo affichable : « ≈ » rappelle qu'il s'agit d'une estimation ; null si indéterminé. */
export function tempoLabel(m: MusicalReport | undefined): string | null {
  if (!m || m.tempo.status !== 'completed' || m.tempo.bpm == null) return null;
  return `≈ ${formatBpm(m.tempo.bpm)} BPM`;
}

/** Tonalité affichable, seulement si le moteur l'a retenue (confiance au moins faible). */
export function keyLabel(m: MusicalReport | undefined): string | null {
  if (!m || m.key.status !== 'completed' || m.key.tonic == null || !m.key.mode) return null;
  return keyNameFr(m.key.tonic, m.key.mode);
}

/** Indice (dichotomie) du temps le plus proche de t, ou du suivant / précédent strict. */
export function beatIndex(times: number[], t: number, dir: 'nearest' | 'next' | 'prev' = 'nearest'): number {
  if (times.length === 0) return -1;
  let lo = 0;
  let hi = times.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (times[mid]! < t) lo = mid + 1;
    else hi = mid;
  }
  // lo = premier temps >= t
  const eps = 1e-3;
  if (dir === 'next') {
    let i = lo;
    while (i < times.length && times[i]! <= t + eps) i++;
    return i < times.length ? i : -1;
  }
  if (dir === 'prev') {
    let i = lo - 1;
    while (i >= 0 && times[i]! >= t - eps) i--;
    return i;
  }
  if (lo === 0) return 0;
  if (lo === times.length) return times.length - 1;
  return t - times[lo - 1]! <= times[lo]! - t ? lo - 1 : lo;
}
