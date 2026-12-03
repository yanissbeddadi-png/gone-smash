/**
 * Accès typé aux endpoints du backend SONAR (voir docs/API_CONTRACTS.md).
 * `baseUrl` = URL de l'API préfixe /api/v1 inclus (Paramètres ou NEXT_PUBLIC_SONAR_API_URL).
 */
import type { ApiAudioAsset, ApiJob, ApiMusicalAnalysis, ApiProject, ApiProjectPage, ApiReadiness } from '@/types/api';
import { apiRequest, ApiError, joinUrl, unreachableError, uploadWithProgress } from './client';

export const sonarApi = {
  listProjects: (baseUrl: string, signal?: AbortSignal) => apiRequest<ApiProjectPage>(baseUrl, 'projects?limit=200', { signal }),
  getProject: (baseUrl: string, id: string) => apiRequest<ApiProject>(baseUrl, `projects/${id}`),
  createProject: (baseUrl: string, body: { name: string; description?: string }) =>
    apiRequest<ApiProject>(baseUrl, 'projects', { method: 'POST', json: body }),
  deleteProject: (baseUrl: string, id: string) => apiRequest<null>(baseUrl, `projects/${id}`, { method: 'DELETE' }),
  uploadAudio: (baseUrl: string, projectId: string, file: Blob, fileName: string, opts?: { onProgress?: (r: number) => void; signal?: AbortSignal }) =>
    uploadWithProgress<ApiAudioAsset>(baseUrl, `projects/${projectId}/audio`, file, fileName, opts),
  getAudio: (baseUrl: string, id: string) => apiRequest<ApiAudioAsset>(baseUrl, `audio/${id}`),
  startJob: (baseUrl: string, projectId: string, audioId?: string) =>
    apiRequest<ApiJob>(baseUrl, `projects/${projectId}/jobs`, { method: 'POST', json: audioId ? { audioId } : {} }),
  getJob: (baseUrl: string, id: string) => apiRequest<ApiJob>(baseUrl, `jobs/${id}`),
  /** Rapport musical d'un job (404 ANALYSIS_NOT_FOUND s'il n'y en a pas). */
  getJobAnalysis: (baseUrl: string, jobId: string) => apiRequest<ApiMusicalAnalysis>(baseUrl, `jobs/${jobId}/analysis`),
  retryJob: (baseUrl: string, id: string) => apiRequest<ApiJob>(baseUrl, `jobs/${id}/retry`, { method: 'POST' }),
  cancelJob: (baseUrl: string, id: string) => apiRequest<ApiJob>(baseUrl, `jobs/${id}/cancel`, { method: 'POST' }),
  jobStreamUrl: (baseUrl: string, id: string, after?: number) => joinUrl(baseUrl, `jobs/${id}/stream${after ? `?after=${after}` : ''}`),
  /** /health et /health/ready sont à la racine du serveur, pas sous /api/v1. */
  ready: async (baseUrl: string): Promise<ApiReadiness> => {
    const root = baseUrl.replace(/\/api\/v\d+\/?$/, '');
    try {
      return await apiRequest<ApiReadiness>(root, 'health/ready', { timeoutMs: 6000 });
    } catch (e) {
      // 503 = backend joignable mais dépendances dégradées : le corps décrit les vérifications.
      if (e instanceof ApiError && e.status === 503) {
        const res = await fetch(joinUrl(root, 'health/ready')).catch((err: unknown) => {
          throw unreachableError(root, err);
        });
        return (await res.json()) as ApiReadiness;
      }
      throw e;
    }
  },
};
