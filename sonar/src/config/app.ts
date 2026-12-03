import type { AudioFormat } from '@/types';

/**
 * Mode de données. Seul `demo` est implémenté dans ce lot : aucune requête réseau
 * n'est émise. `api` est réservé au futur backend FastAPI (voir docs/API_CONTRACTS.md).
 */
export type DataMode = 'demo' | 'api';

const rawMode = process.env.NEXT_PUBLIC_SONAR_DATA_MODE;

export const appConfig = {
  name: 'SONAR',
  version: '0.1.0',
  dataMode: (rawMode === 'api' ? 'api' : 'demo') as DataMode,
  /** URL du futur backend — affichée en paramètres, jamais appelée en mode démo. */
  apiUrl: process.env.NEXT_PUBLIC_SONAR_API_URL ?? 'http://localhost:8000/api/v1',
  storageKey: 'sonar.v1',
} as const;

export const uploadConfig = {
  maxFileSizeBytes: 200 * 1024 * 1024,
  minDurationSeconds: 5,
  maxDurationSeconds: 20 * 60,
  formats: ['mp3', 'wav', 'flac'] as AudioFormat[],
  accept: '.mp3,.wav,.flac,audio/mpeg,audio/wav,audio/x-wav,audio/wave,audio/flac,audio/x-flac',
} as const;
