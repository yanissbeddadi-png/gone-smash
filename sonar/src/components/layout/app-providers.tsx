'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Toaster } from '@/components/ui/toaster';
import { useHotkeys } from '@/hooks/use-hotkeys';
import { resumePendingJobs } from '@/services/jobs/job-controller';
import { syncBackendProjects } from '@/services/projects/project-service';
import { useAssistantStore } from '@/store/assistant-store';
import { useConnectionStore } from '@/store/connection-store';
import { useDraftStore } from '@/store/draft-store';
import { useProjectsStore } from '@/store/projects-store';
import { useSetsStore } from '@/store/sets-store';
import { ShortcutsDialog } from './shortcuts-dialog';

/** Hydrate les stores persistés côté client, injecte les démos, reprend les jobs, synchronise le backend. */
export function AppProviders({ children }: { children: React.ReactNode }) {
  const [helpOpen, setHelpOpen] = useState(false);
  const router = useRouter();

  useEffect(() => {
    let cancelled = false;
    Promise.all([
      useProjectsStore.persist.rehydrate(),
      useAssistantStore.persist.rehydrate(),
      useDraftStore.persist.rehydrate(),
      useConnectionStore.persist.rehydrate(),
      useSetsStore.persist.rehydrate(),
    ]).finally(() => {
      if (cancelled) return;
      const s = useProjectsStore.getState();
      s.seedIfNeeded();
      s.setHydrated();
      resumePendingJobs();
      // Mode API : récupère les projets du backend (état des jobs = source de vérité serveur).
      void syncBackendProjects();
    });
    return () => {
      cancelled = true;
    };
  }, []);

  useHotkeys({
    '?': () => setHelpOpen(true),
    n: () => router.push('/analyze/new'),
    g: () => router.push('/dashboard'),
    a: () => router.push('/assistant'),
  });

  return (
    <>
      {children}
      <Toaster />
      <ShortcutsDialog open={helpOpen} onClose={() => setHelpOpen(false)} />
    </>
  );
}
