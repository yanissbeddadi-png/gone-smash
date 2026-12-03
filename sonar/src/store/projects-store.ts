'use client';

import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import { appConfig } from '@/config/app';
import { buildSeedData } from '@/data/mock/seed-projects';
import type { AnalysisJob, Project } from '@/types';

interface ProjectsState {
  hydrated: boolean;
  seeded: boolean;
  projects: Project[];
  jobs: AnalysisJob[];
  setHydrated: () => void;
  seedIfNeeded: () => void;
  addProject: (project: Project, job: AnalysisJob) => void;
  updateProject: (id: string, patch: Partial<Project> | ((p: Project) => Partial<Project>)) => void;
  removeProject: (id: string) => void;
  updateJob: (id: string, fn: (job: AnalysisJob) => AnalysisJob) => void;
  restoreDemoProjects: () => void;
  clearAll: () => void;
}

export const useProjectsStore = create<ProjectsState>()(
  persist(
    (set, get) => ({
      hydrated: false,
      seeded: false,
      projects: [],
      jobs: [],
      setHydrated: () => set({ hydrated: true }),
      seedIfNeeded: () => {
        if (get().seeded) return;
        const seed = buildSeedData();
        set((s) => ({ seeded: true, projects: [...s.projects, ...seed.projects], jobs: [...s.jobs, ...seed.jobs] }));
      },
      addProject: (project, job) => set((s) => ({ projects: [project, ...s.projects], jobs: [job, ...s.jobs] })),
      updateProject: (id, patch) =>
        set((s) => ({
          projects: s.projects.map((p) =>
            p.id === id ? { ...p, ...(typeof patch === 'function' ? patch(p) : patch), updatedAt: new Date().toISOString() } : p,
          ),
        })),
      removeProject: (id) =>
        set((s) => ({ projects: s.projects.filter((p) => p.id !== id), jobs: s.jobs.filter((j) => j.projectId !== id) })),
      updateJob: (id, fn) => set((s) => ({ jobs: s.jobs.map((j) => (j.id === id ? fn(j) : j)) })),
      restoreDemoProjects: () => {
        const seed = buildSeedData();
        set((s) => ({
          seeded: true,
          projects: [...s.projects.filter((p) => !p.isDemoSeed), ...seed.projects],
          jobs: [...s.jobs.filter((j) => !seed.jobs.some((x) => x.id === j.id)), ...seed.jobs],
        }));
      },
      clearAll: () => set({ projects: [], jobs: [], seeded: true }),
    }),
    {
      name: `${appConfig.storageKey}.projects`,
      version: 1,
      storage: createJSONStorage(() => localStorage),
      skipHydration: true,
      partialize: (s) => ({ seeded: s.seeded, projects: s.projects, jobs: s.jobs }),
    },
  ),
);

export const selectProject = (id: string) => (s: ProjectsState) => s.projects.find((p) => p.id === id);
export const selectJobForProject = (id: string) => (s: ProjectsState) => s.jobs.find((j) => j.projectId === id);
