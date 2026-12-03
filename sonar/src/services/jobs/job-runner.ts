import type { AnalysisJob, JobEvent, Project } from '@/types';

/**
 * Contrat d'exécution d'un job d'analyse. L'implémentation de démo simule les
 * étapes ; l'implémentation backend s'abonnera au flux SSE
 * `GET /jobs/{id}/events` (voir docs/API_CONTRACTS.md) et émettra les mêmes événements.
 */
export interface JobRunner {
  readonly kind: AnalysisJob['runner'];
  /** Démarre (ou reprend) le job. Retourne une fonction d'annulation. */
  run(project: Project, job: AnalysisJob, emit: (event: JobEvent) => void): () => void;
}
