import type { AudioFormat } from '@/types';

/**
 * Mode d'import par défaut (modifiable à l'exécution dans Paramètres) :
 * - `demo` : tout reste dans le navigateur (IndexedDB + simulateur de traitement), aucune requête réseau ;
 * - `api`  : les fichiers importés sont envoyés au backend SONAR (FastAPI) et traités par le worker.
 * Les projets de démonstration fournis restent disponibles dans les deux modes.
 */
export type DataMode = 'demo' | 'api';

const rawMode = process.env.NEXT_PUBLIC_SONAR_DATA_MODE;

export const appConfig = {
  name: 'SONAR',
  version: '0.2.0',
  dataMode: (rawMode === 'api' ? 'api' : 'demo') as DataMode,
  /** URL de base de l'API (préfixe /api/v1 inclus). Aucune clé ni secret côté client. */
  apiUrl: (process.env.NEXT_PUBLIC_SONAR_API_URL ?? 'http://localhost:8000/api/v1').replace(/\/$/, ''),
  storageKey: 'sonar.v1',
} as const;

export const uploadConfig = {
  maxFileSizeBytes: 200 * 1024 * 1024,
  minDurationSeconds: 5,
  maxDurationSeconds: 20 * 60,
  formats: ['mp3', 'wav', 'flac'] as AudioFormat[],
  accept: '.mp3,.wav,.flac,audio/mpeg,audio/wav,audio/x-wav,audio/wave,audio/flac,audio/x-flac',
} as const;
