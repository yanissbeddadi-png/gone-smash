'use client';

import { AlertCircle, Loader2, Pause, Play, Repeat, RotateCcw, RotateCw, Volume2, VolumeX } from 'lucide-react';
import { useCallback, useRef } from 'react';
import { Button } from '@/components/ui/button';
import { Tooltip } from '@/components/ui/tooltip';
import { sectionAt } from '@/data/mock/build-structure';
import { useHotkeys } from '@/hooks/use-hotkeys';
import { cn } from '@/lib/cn';
import { formatTime } from '@/lib/format';
import type { MusicalSection } from '@/types';
import { PeaksSvg } from './peaks-svg';
import { usePlayer, usePlayerState } from './player-context';

export function usePlayerHotkeys(sections: MusicalSection[] | undefined, enabled = true) {
  const engine = usePlayer();
  const jumpSection = useCallback(
    (dir: 1 | -1) => {
      if (!engine || !sections?.length) return;
      const t = engine.getState().currentTime;
      const idx = sections.findIndex((s) => t >= s.start && t < s.end);
      const target = dir === 1 ? sections[idx + 1] : t - (sections[idx]?.start ?? 0) > 1.5 ? sections[idx] : sections[idx - 1];
      if (target) engine.seek(target.start);
    },
    [engine, sections],
  );
  useHotkeys(
    {
      space: () => engine?.toggle(),
      k: () => engine?.toggle(),
      arrowleft: () => engine?.skip(-5),
      arrowright: () => engine?.skip(5),
      'shift+arrowleft': () => jumpSection(-1),
      'shift+arrowright': () => jumpSection(1),
      m: () => engine?.toggleMute(),
      l: () => engine?.toggleLoop(),
      escape: () => engine?.setSelection(null),
    },
    enabled && !!engine,
  );
}

function Scrubber({ sections }: { sections?: MusicalSection[] }) {
  const engine = usePlayer();
  const time = usePlayerState((s) => s.currentTime);
  const duration = usePlayerState((s) => s.duration);
  const peaks = usePlayerState((s) => s.peaks);
  const ref = useRef<HTMLDivElement>(null);
  const progress = duration > 0 ? time / duration : 0;
  const seekFromEvent = (clientX: number) => {
    const rect = ref.current?.getBoundingClientRect();
    if (!rect || !engine) return;
    engine.seek(((clientX - rect.left) / rect.width) * duration);
  };
  return (
    <div
      ref={ref}
      role="slider"
      tabIndex={0}
      aria-label="Position de lecture"
      aria-valuemin={0}
      aria-valuemax={Math.round(duration)}
      aria-valuenow={Math.round(time)}
      aria-valuetext={`${formatTime(time)} sur ${formatTime(duration)}`}
      onPointerDown={(e) => {
        (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
        seekFromEvent(e.clientX);
      }}
      onPointerMove={(e) => e.buttons === 1 && seekFromEvent(e.clientX)}
      onKeyDown={(e) => {
        if (e.key === 'ArrowLeft') engine?.skip(-5);
        if (e.key === 'ArrowRight') engine?.skip(5);
      }}
      className="group relative h-9 min-w-0 flex-1 cursor-pointer touch-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70 rounded"
    >
      {sections && duration > 0 && (
        <div className="absolute inset-x-0 bottom-0 flex h-1 gap-px" aria-hidden>
          {sections.map((s) => (
            <div key={s.id} className="h-full rounded-sm bg-white/10" style={{ width: `${((s.end - s.start) / duration) * 100}%` }} title={s.label} />
          ))}
        </div>
      )}
      <div className="absolute inset-x-0 top-0 bottom-2">
        {peaks ? (
          <PeaksSvg peaks={peaks} progress={progress} bars={220} color="#2A3344" />
        ) : (
          <div className="flex h-full items-center">
            <div className="h-1 w-full rounded bg-white/10">
              <div className="h-full rounded bg-accent" style={{ width: `${progress * 100}%` }} />
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export function PlayerBar({ sections, className }: { sections?: MusicalSection[]; className?: string }) {
  const engine = usePlayer();
  const status = usePlayerState((s) => s.status);
  const error = usePlayerState((s) => s.error);
  const playing = usePlayerState((s) => s.playing);
  const time = usePlayerState((s) => s.currentTime);
  const duration = usePlayerState((s) => s.duration);
  const volume = usePlayerState((s) => s.volume);
  const muted = usePlayerState((s) => s.muted);
  const rate = usePlayerState((s) => s.rate);
  const loop = usePlayerState((s) => s.loop);
  const hasSelection = usePlayerState((s) => s.selection !== null);
  const excerpt = usePlayerState((s) => s.excerpt);
  const current = sections ? sectionAt(sections, time) : undefined;
  const loading = status === 'loading' || status === 'idle';

  return (
    <div className={cn('border-t border-line bg-bg-3/95 backdrop-blur', className)}>
      <div className="mx-auto flex max-w-[1400px] items-center gap-2 px-3 py-2 sm:gap-3 sm:px-6 lg:px-8">
        <div className="flex items-center gap-1">
          <Button variant="ghost" size="icon-sm" onClick={() => engine?.skip(-5)} aria-label="Reculer de 5 secondes" disabled={loading} className="max-sm:hidden">
            <RotateCcw size={15} />
          </Button>
          <Button variant="primary" size="icon" onClick={() => engine?.toggle()} disabled={status !== 'ready'} aria-label={playing ? 'Pause' : 'Lecture'}>
            {loading ? <Loader2 size={16} className="animate-spin" /> : playing ? <Pause size={16} /> : <Play size={16} className="translate-x-px" />}
          </Button>
          <Button variant="ghost" size="icon-sm" onClick={() => engine?.skip(5)} aria-label="Avancer de 5 secondes" disabled={loading} className="max-sm:hidden">
            <RotateCw size={15} />
          </Button>
        </div>
        <span className="w-[86px] shrink-0 text-center font-mono text-2xs tabular text-fg-muted">
          {formatTime(time)} / {formatTime(duration)}
        </span>
        {status === 'error' ? (
          <p className="flex min-w-0 flex-1 items-center gap-2 text-xs text-danger" role="alert">
            <AlertCircle size={14} className="shrink-0" />
            <span className="truncate">{error}</span>
          </p>
        ) : (
          <Scrubber sections={sections} />
        )}
        <div className="hidden w-28 shrink-0 truncate text-2xs text-fg-muted md:block" aria-live="polite">
          {excerpt ? <span className="text-violet">Extrait en lecture</span> : current?.label}
        </div>
        <Tooltip content={hasSelection ? (loop ? 'Désactiver la boucle (L)' : 'Boucler la sélection (L)') : 'Sélectionnez une zone dans le studio pour boucler'}>
          <Button variant="ghost" size="icon-sm" onClick={() => engine?.toggleLoop()} disabled={!hasSelection} aria-pressed={loop} aria-label="Boucler la sélection" className={cn('max-sm:hidden', loop && 'text-accent')}>
            <Repeat size={15} />
          </Button>
        </Tooltip>
        <label className="sr-only" htmlFor="rate">Vitesse de lecture</label>
        <select id="rate" value={rate} onChange={(e) => engine?.setRate(Number(e.target.value))} className="hidden h-7 rounded-md border border-line bg-bg-2 px-1 font-mono text-2xs text-fg-muted sm:block">
          {[0.5, 0.75, 1, 1.25, 1.5].map((r) => (
            <option key={r} value={r}>
              {r}×
            </option>
          ))}
        </select>
        <div className="flex items-center gap-1">
          <Button variant="ghost" size="icon-sm" onClick={() => engine?.toggleMute()} aria-label={muted ? 'Rétablir le son' : 'Couper le son'}>
            {muted || volume === 0 ? <VolumeX size={15} /> : <Volume2 size={15} />}
          </Button>
          <input type="range" min={0} max={1} step={0.01} value={muted ? 0 : volume} onChange={(e) => engine?.setVolume(Number(e.target.value))} aria-label="Volume" className="hidden h-1 w-20 accent-accent md:block" />
        </div>
      </div>
    </div>
  );
}
