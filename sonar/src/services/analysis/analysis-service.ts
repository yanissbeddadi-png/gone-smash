/**
 * Fournisseur de rapports d'analyse.
 * - DemoAnalysisProvider : construit le rapport à partir des fixtures (origin 'demo').
 * - (futur) ApiAnalysisProvider : GET /projects/{id}/analysis — voir docs/API_CONTRACTS.md.
 */
import { buildDemoAnalysis } from '@/data/mock/build-analysis';
import type { Project, ProjectAnalysis } from '@/types';

export interface AnalysisProvider {
  getAnalysis(project: Project): ProjectAnalysis;
}

const memo = new Map<string, { key: string; value: ProjectAnalysis }>();

export const demoAnalysisProvider: AnalysisProvider = {
  getAnalysis(project) {
    const key = `${project.updatedAt}|${project.local?.duration ?? ''}|${project.track.duration}`;
    const hit = memo.get(project.id);
    if (hit && hit.key === key) return hit.value;
    const value = buildDemoAnalysis(project);
    memo.set(project.id, { key, value });
    return value;
  },
};

export const analysisProvider: AnalysisProvider = demoAnalysisProvider;
