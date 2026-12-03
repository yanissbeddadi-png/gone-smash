/**
 * Client HTTP du backend SONAR : délais, erreurs structurées, envoi de fichier avec progression.
 * Aucune clé ni secret : l'API locale n'a pas d'authentification (voir docs/BACKEND.md).
 * Testé dans tests/api.test.ts (fonctions pures).
 */
import type { ApiErrorBody } from '@/types/api';

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details: Record<string, unknown>;
  readonly requestId: string | null;

  constructor(status: number, code: string, message: string, details: Record<string, unknown> = {}, requestId: string | null = null) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
    this.requestId = requestId;
  }

  /** Le backend n'a pas répondu (arrêté, URL erronée, réseau, CORS). */
  get unreachable(): boolean {
    return this.status === 0;
  }
}

export const UNREACHABLE_MESSAGE =
  'Impossible de joindre le backend SONAR. Vérifiez qu’il est démarré (docs/LOCAL_DEVELOPMENT.md) et que l’URL de l’API est correcte dans Paramètres.';

export function unreachableError(baseUrl: string, cause?: unknown): ApiError {
  const detail = cause instanceof Error ? cause.message : undefined;
  return new ApiError(0, 'BACKEND_UNREACHABLE', UNREACHABLE_MESSAGE, { apiUrl: baseUrl, ...(detail ? { cause: detail } : {}) });
}

/** Construit une ApiError à partir d'une réponse non-2xx (corps JSON du backend ou texte brut). */
export function errorFromResponse(status: number, body: unknown): ApiError {
  const b = body as Partial<ApiErrorBody> | null;
  if (b && typeof b === 'object' && b.error && typeof b.error.code === 'string') {
    return new ApiError(status, b.error.code, b.error.message || `Erreur ${status}`, b.error.details ?? {}, b.error.requestId ?? null);
  }
  const fallback: Record<number, string> = {
    404: 'Ressource introuvable sur le backend.',
    413: 'Fichier trop volumineux pour le backend.',
    429: 'Trop de requêtes, réessayez dans un instant.',
    502: 'Le backend ne répond pas correctement (passerelle).',
    503: 'Le backend est momentanément indisponible.',
  };
  return new ApiError(status, `HTTP_${status}`, fallback[status] ?? `Erreur inattendue du backend (${status}).`);
}

export function joinUrl(baseUrl: string, path: string): string {
  return `${baseUrl.replace(/\/$/, '')}/${path.replace(/^\//, '')}`;
}

async function parseBody(res: Response): Promise<unknown> {
  const text = await res.text();
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

export async function apiRequest<T>(
  baseUrl: string,
  path: string,
  init: { method?: string; json?: unknown; signal?: AbortSignal; timeoutMs?: number } = {},
): Promise<T> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(new DOMException('timeout', 'TimeoutError')), init.timeoutMs ?? 15_000);
  const onAbort = () => controller.abort(init.signal?.reason);
  init.signal?.addEventListener('abort', onAbort);
  let res: Response;
  try {
    res = await fetch(joinUrl(baseUrl, path), {
      method: init.method ?? 'GET',
      headers: init.json !== undefined ? { 'Content-Type': 'application/json' } : undefined,
      body: init.json !== undefined ? JSON.stringify(init.json) : undefined,
      signal: controller.signal,
    });
  } catch (e) {
    if (init.signal?.aborted) throw e;
    throw unreachableError(baseUrl, e);
  } finally {
    clearTimeout(timeout);
    init.signal?.removeEventListener('abort', onAbort);
  }
  const body = await parseBody(res);
  if (!res.ok) throw errorFromResponse(res.status, body);
  return body as T;
}

/** Envoi multipart avec progression (XMLHttpRequest : fetch n'expose pas la progression d'upload). */
export function uploadWithProgress<T>(
  baseUrl: string,
  path: string,
  file: Blob,
  fileName: string,
  opts: { onProgress?: (ratio: number) => void; signal?: AbortSignal } = {},
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', joinUrl(baseUrl, path));
    xhr.responseType = 'text';
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) opts.onProgress?.(e.loaded / e.total);
    };
    xhr.onload = () => {
      let body: unknown = null;
      try {
        body = xhr.responseText ? JSON.parse(xhr.responseText) : null;
      } catch {
        body = xhr.responseText;
      }
      if (xhr.status >= 200 && xhr.status < 300) resolve(body as T);
      else reject(errorFromResponse(xhr.status, body));
    };
    xhr.onerror = () => reject(unreachableError(baseUrl));
    xhr.onabort = () => reject(new DOMException('Envoi annulé', 'AbortError'));
    opts.signal?.addEventListener('abort', () => xhr.abort());
    const form = new FormData();
    form.append('file', file, fileName);
    xhr.send(form);
  });
}

/** Message lisible pour l'utilisateur, quelle que soit l'erreur. */
export function describeError(e: unknown): string {
  if (e instanceof ApiError) return e.message;
  if (e instanceof Error) return e.message;
  return 'Erreur inconnue.';
}
