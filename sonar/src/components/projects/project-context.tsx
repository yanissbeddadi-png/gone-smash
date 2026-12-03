'use client';

import { createContext, useContext } from 'react';
import type { AnalysisJob, Project, ProjectAnalysis } from '@/types';

export interface ProjectContextValue {
  project: Project;
  job: AnalysisJob | undefined;
  analysis: ProjectAnalysis | null;
}

export const ProjectContext = createContext<ProjectContextValue | null>(null);

export function useProjectContext(): ProjectContextValue {
  const ctx = useContext(ProjectContext);
  if (!ctx) throw new Error('useProjectContext doit être utilisé dans un ProjectShell.');
  return ctx;
}
