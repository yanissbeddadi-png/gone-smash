/** Accès aux endpoints /api/v1/sets du backend SONAR (constructeur de sets DJ). */
import type { BuiltSet, SetOptions, SetTrackState } from '@/types/sets';
import { apiRequest } from './client';

export interface BuildBody extends SetOptions {
  audioIds: string[];
  order?: string[] | null;
}

export const setsApi = {
  tracks: (baseUrl: string, audioIds: string[]) =>
    apiRequest<{ items: SetTrackState[] }>(baseUrl, 'sets/tracks', { method: 'POST', json: { audioIds } }),
  build: (baseUrl: string, body: BuildBody) =>
    apiRequest<BuiltSet>(baseUrl, 'sets/build', { method: 'POST', json: body, timeoutMs: 60_000 }),
  /** Renvoie le texte XML (le client JSON rend le texte brut quand ce n'est pas du JSON). */
  rekordbox: (baseUrl: string, body: BuildBody & { musicFolder: string; name: string }) =>
    apiRequest<string>(baseUrl, 'sets/rekordbox', { method: 'POST', json: body, timeoutMs: 60_000 }),
};
