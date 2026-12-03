'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Toaster } from '@/components/ui/toaster';
import { useHotkeys } from '@/hooks/use-hotkeys';
import { resumePendingJobs } from '@/services/jobs/job-controller';
import { useAssistantStore } from '@/store/assistant-store';
import { useDraftStore } from '@/store/draft-store';
import { useProjectsStore } from '@/store/projects-store';
import { ShortcutsDialog } from './shortcuts-dialog';

/** Hydrate les stores persistés côté client, injecte les démos, reprend les jobs. */
export function AppProviders({ children }: { children: React.ReactNode }) {
  const [helpOpen, setHelpOpen] = useState(false);
  const router = useRouter();

  useEffect(() => {
    let cancelled = false;
    Promise.all([
      useProjectsStore.persist.rehydrate(),
      useAssistantStore.persist.rehydrate(),
      useDraftStore.persist.rehydrate(),
    ]).finally(() => {
      if (cancelled) return;
      const s = useProjectsStore.getState();
      s.seedIfNeeded();
      s.setHydrated();
      resumePendingJobs();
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
