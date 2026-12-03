/**
 * Runner « backend » : suit un job du serveur via SSE (`GET /jobs/{id}/stream`).
 *
 * - Le premier message `snapshot` porte l'état complet (source de vérité) ; les suivants sont les
 *   événements persistés, déjà au format JobEvent (voir services/api/mappers.ts).
 * - Coupure réseau : EventSource se reconnecte seul en envoyant `Last-Event-ID` ; le serveur renvoie
 *   un snapshot puis les événements manqués.
 * - Erreur HTTP (404, 5xx…) : le flux est fermé, l'état est relu via `GET /jobs/{id}` puis on retente.
 */
import { sonarApi } from '@/services/api/sonar-api';
import { eventFromSse, mapJobError } from '@/services/api/mappers';
import { ApiError } from '@/services/api/client';
import type { AnalysisJob, JobEvent, Project } from '@/types';
import type { ApiJob } from '@/types/api';
import type { JobRunner } from './job-runner';

export type StreamState = 'connecting' | 'live' | 'reconnecting' | 'closed';

export interface ApiRunnerHooks {
  onSequence?: (projectId: string, seq: number) => void;
  onStreamState?: (jobId: string, state: StreamState) => void;
  /** Snapshot reçu : donne accès au résultat technique quand le job est terminé. */
  onSnapshot?: (projectId: string, job: ApiJob) => void;
}

const SSE_EVENTS = [
  'job_created', 'job_queued', 'job_retried', 'job_requeued', 'job_started', 'stage_started', 'stage_progress',
  'stage_completed', 'stage_failed', 'insight', 'measurements', 'job_completed', 'job_failed', 'job_cancelled',
] as const;

export function createApiJobRunner(hooks: ApiRunnerHooks = {}): JobRunner {
  return {
    kind: 'backend',
    run(project: Project, job: AnalysisJob, emit: (event: JobEvent) => void) {
      const link = project.backend;
      if (!link) {
        const error = { stageId: null, code: 'NO_BACKEND_LINK', message: 'Projet sans lien vers le backend.', recoverable: false };
        emit({ type: 'job_failed', at: new Date().toISOString(), error });
        return () => undefined;
      }
      let closed = false;
      let source: EventSource | null = null;
      let retryTimer: ReturnType<typeof setTimeout> | null = null;
      let lastSeq = link.lastEventSeq ?? 0;
      let attempts = 0;

      const setState = (s: StreamState) => hooks.onStreamState?.(job.id, s);
      const track = (e: MessageEvent) => {
        const seq = Number(e.lastEventId);
        if (Number.isFinite(seq) && seq > lastSeq) {
          lastSeq = seq;
          hooks.onSequence?.(project.id, seq);
        }
      };

      const open = () => {
        if (closed) return;
        setState(attempts === 0 ? 'connecting' : 'reconnecting');
        const es = new EventSource(sonarApi.jobStreamUrl(link.apiUrl, link.jobId, lastSeq));
        source = es;
        es.onopen = () => {
          attempts = 0;
          setState('live');
        };
        es.addEventListener('snapshot', (e) => {
          const data = JSON.parse((e as MessageEvent<string>).data) as ApiJob;
          hooks.onSnapshot?.(project.id, data);
          const ev = eventFromSse('snapshot', data as unknown as Record<string, unknown>);
          if (ev) emit(ev);
          // Job déjà terminé à la (re)connexion : on rejoue la fin pour le contrôleur.
          if (data.status === 'completed') emit({ type: 'job_completed', at: data.completedAt ?? new Date().toISOString() });
          if (data.status === 'cancelled') emit({ type: 'job_cancelled', at: data.completedAt ?? new Date().toISOString() });
          const [failure] = mapJobError(data);
          if (data.status === 'failed' && failure) emit({ type: 'job_failed', at: data.completedAt ?? new Date().toISOString(), error: failure });
        });
        for (const name of SSE_EVENTS) {
          es.addEventListener(name, (e) => {
            const msg = e as MessageEvent<string>;
            track(msg);
            const ev = eventFromSse(name, JSON.parse(msg.data) as Record<string, unknown>);
            if (ev) emit(ev);
          });
        }
        es.addEventListener('end', () => {
          es.close();
          closed = true;
          setState('closed');
        });
        es.addEventListener('error', (e) => {
          // Message `event: error` envoyé par le serveur (job supprimé…) : données JSON présentes.
          const msg = e as MessageEvent<string>;
          if (typeof msg.data === 'string' && msg.data) {
            const data = JSON.parse(msg.data) as { code?: string; message?: string };
            es.close();
            closed = true;
            setState('closed');
            emit({ type: 'job_failed', at: new Date().toISOString(), error: { stageId: null, code: data.code ?? 'STREAM_ERROR', message: data.message ?? 'Flux interrompu.', recoverable: false } });
            return;
          }
          if (es.readyState === EventSource.CONNECTING) {
            setState('reconnecting'); // reconnexion automatique du navigateur
            return;
          }
          // Fermé par le navigateur (réponse HTTP non-SSE) : on relit l'état puis on retente.
          es.close();
          if (closed) return;
          attempts += 1;
          setState('reconnecting');
          void sonarApi
            .getJob(link.apiUrl, link.jobId)
            .then((j) => {
              hooks.onSnapshot?.(project.id, j);
              const ev = eventFromSse('snapshot', j as unknown as Record<string, unknown>);
              if (ev) emit(ev);
              if (['completed', 'failed', 'cancelled'].includes(j.status)) {
                closed = true;
                setState('closed');
                if (j.status === 'completed') emit({ type: 'job_completed', at: j.completedAt ?? new Date().toISOString() });
                return;
              }
              retryTimer = setTimeout(open, Math.min(30_000, 1000 * 2 ** attempts));
            })
            .catch((err: unknown) => {
              if (err instanceof ApiError && err.status === 404) {
                closed = true;
                setState('closed');
                emit({ type: 'job_failed', at: new Date().toISOString(), error: { stageId: null, code: 'JOB_NOT_FOUND', message: 'Ce job n’existe plus sur le backend.', recoverable: false } });
                return;
              }
              retryTimer = setTimeout(open, Math.min(30_000, 1000 * 2 ** attempts));
            });
        });
      };

      open();
      return () => {
        closed = true;
        if (retryTimer) clearTimeout(retryTimer);
        source?.close();
        setState('closed');
      };
    },
  };
}
