'use client';

import { createContext, useContext, useEffect, useState, useSyncExternalStore, type ReactNode } from 'react';
import { AudioEngine, initialEngineState, type EngineState } from '@/services/audio/audio-engine';
import type { Project } from '@/types';

const PlayerContext = createContext<AudioEngine | null>(null);
const fallback = initialEngineState();

/** Fournit un moteur de lecture par projet, partagé entre rapport, studio et analyses. */
export function PlayerProvider({ project, children }: { project: Project; children: ReactNode }) {
  const [engine, setEngine] = useState<AudioEngine | null>(null);
  const sourceKey = `${project.track.source.kind}:${project.track.source.storageKey}`;

  useEffect(() => {
    const e = new AudioEngine();
    e.load(project.track.source, { duration: project.track.duration, stemsAvailable: project.track.source.kind === 'demo-synth' });
    setEngine(e);
    return () => e.destroy();
    // Le moteur ne dépend que de la source audio du projet.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sourceKey]);

  return <PlayerContext.Provider value={engine}>{children}</PlayerContext.Provider>;
}

export function usePlayer(): AudioEngine | null {
  return useContext(PlayerContext);
}

/** Abonnement sélectif à l'état du lecteur. Le sélecteur doit renvoyer une valeur stable. */
export function usePlayerState<T>(selector: (s: EngineState) => T): T {
  const engine = useContext(PlayerContext);
  return useSyncExternalStore(
    engine?.subscribe ?? noopSubscribe,
    () => selector(engine ? engine.getState() : fallback),
    () => selector(fallback),
  );
}

const noopSubscribe = () => () => undefined;
