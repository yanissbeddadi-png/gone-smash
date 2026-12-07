'use client';

import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import { appConfig } from '@/config/app';
import type { BuiltSet, SetOptions } from '@/types/sets';

/**
 * Set DJ en cours de préparation (persisté localement). Le serveur ne garde pas de set :
 * il reçoit la liste des fichiers audio et renvoie l'ordre et les transitions.
 */
interface SetsState {
  projectId: string | null;
  audioIds: string[];
  /** nom + taille de chaque fichier envoyé, pour ne pas renvoyer deux fois le même. */
  fingerprints: Record<string, string>;
  options: SetOptions;
  built: BuiltSet | null;
  order: string[] | null;
  musicFolder: string;
  setName: string;
  setProjectId: (id: string | null) => void;
  addTrack: (audioId: string, fingerprint: string) => void;
  removeTrack: (audioId: string) => void;
  setOptions: (o: Partial<SetOptions>) => void;
  setBuilt: (b: BuiltSet | null) => void;
  setOrder: (o: string[] | null) => void;
  setMusicFolder: (v: string) => void;
  setSetName: (v: string) => void;
  reset: () => void;
}

const initial = {
  projectId: null,
  audioIds: [],
  fingerprints: {},
  options: { shape: 'rise', openerId: null, closerId: null } as SetOptions,
  built: null,
  order: null,
  musicFolder: 'C:/Users/VOUS/Music',
  setName: 'Set SONAR',
};

export const useSetsStore = create<SetsState>()(
  persist(
    (set) => ({
      ...initial,
      setProjectId: (projectId) => set({ projectId }),
      addTrack: (id, fp) =>
        set((s) => ({ audioIds: [...s.audioIds, id], fingerprints: { ...s.fingerprints, [fp]: id }, built: null, order: null })),
      removeTrack: (id) =>
        set((s) => ({
          audioIds: s.audioIds.filter((x) => x !== id),
          fingerprints: Object.fromEntries(Object.entries(s.fingerprints).filter(([, v]) => v !== id)),
          options: {
            ...s.options,
            openerId: s.options.openerId === id ? null : s.options.openerId,
            closerId: s.options.closerId === id ? null : s.options.closerId,
          },
          built: null,
          order: null,
        })),
      setOptions: (o) => set((s) => ({ options: { ...s.options, ...o } })),
      setBuilt: (built) => set({ built }),
      setOrder: (order) => set({ order }),
      setMusicFolder: (musicFolder) => set({ musicFolder }),
      setSetName: (setName) => set({ setName }),
      reset: () => set((s) => ({ ...initial, projectId: s.projectId, musicFolder: s.musicFolder })),
    }),
    { name: `${appConfig.storageKey}.sets`, storage: createJSONStorage(() => localStorage), skipHydration: true },
  ),
);
