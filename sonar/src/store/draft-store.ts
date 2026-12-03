'use client';

import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import { appConfig } from '@/config/app';
import type { AnalysisConfig, AudioMetadata } from '@/types';

/** Fichier importé en attente de configuration (blob dans IndexedDB sous `storageKey`). */
export interface UploadDraft {
  storageKey: string;
  title: string;
  artist: string;
  metadata: AudioMetadata;
  peaks: number[];
  createdAt: string;
}

interface DraftState {
  draft: UploadDraft | null;
  config: AnalysisConfig | null;
  setDraft: (d: UploadDraft | null) => void;
  updateDraft: (patch: Partial<UploadDraft>) => void;
  setConfig: (c: AnalysisConfig | null) => void;
}

export const useDraftStore = create<DraftState>()(
  persist(
    (set) => ({
      draft: null,
      config: null,
      setDraft: (draft) => set({ draft, config: null }),
      updateDraft: (patch) => set((s) => (s.draft ? { draft: { ...s.draft, ...patch } } : s)),
      setConfig: (config) => set({ config }),
    }),
    {
      name: `${appConfig.storageKey}.draft`,
      storage: createJSONStorage(() => sessionStorage),
      skipHydration: true,
    },
  ),
);
