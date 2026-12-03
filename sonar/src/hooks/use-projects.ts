'use client';

import { useMemo } from 'react';
import { analysisProvider } from '@/services/analysis/analysis-service';
import { selectJobForProject, selectProject, useProjectsStore } from '@/store/projects-store';
import type { Project, ProjectAnalysis } from '@/types';

export function useHydrated(): boolean {
  return useProjectsStore((s) => s.hydrated);
}

export function useProject(id: string) {
  return useProjectsStore(selectProject(id));
}

export function useJob(projectId: string) {
  return useProjectsStore(selectJobForProject(projectId));
}

/** Rapport d'analyse (démo) d'un projet terminé ; null sinon. */
export function useAnalysis(project: Project | undefined): ProjectAnalysis | null {
  return useMemo(() => (project && project.status === 'completed' ? analysisProvider.getAnalysis(project) : null), [project]);
}

export function useSortedProjects() {
  const projects = useProjectsStore((s) => s.projects);
  return useMemo(() => [...projects].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)), [projects]);
}
