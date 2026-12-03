'use client';

import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import { appConfig, type DataMode } from '@/config/app';

/**
 * Préférences de connexion au backend, modifiables dans Paramètres (persistées localement).
 * Valeurs par défaut : variables NEXT_PUBLIC_SONAR_DATA_MODE / NEXT_PUBLIC_SONAR_API_URL.
 */
interface ConnectionState {
  importMode: DataMode;
  /** Surcharge de l'URL de l'API ; null = valeur de l'environnement. */
  apiUrlOverride: string | null;
  setImportMode: (mode: DataMode) => void;
  setApiUrlOverride: (url: string | null) => void;
}

export const useConnectionStore = create<ConnectionState>()(
  persist(
    (set) => ({
      importMode: appConfig.dataMode,
      apiUrlOverride: null,
      setImportMode: (importMode) => set({ importMode }),
      setApiUrlOverride: (url) => set({ apiUrlOverride: url ? url.trim().replace(/\/$/, '') : null }),
    }),
    { name: `${appConfig.storageKey}.connection`, storage: createJSONStorage(() => localStorage), skipHydration: true },
  ),
);

export function currentApiUrl(): string {
  return useConnectionStore.getState().apiUrlOverride ?? appConfig.apiUrl;
}

export function currentImportMode(): DataMode {
  return useConnectionStore.getState().importMode;
}
