'use client';

import { Headphones, Play } from 'lucide-react';
import { usePlayer, usePlayerState } from '@/components/audio/player-context';
import { laneMeta } from '@/config/modules';
import { cn } from '@/lib/cn';
import { formatTime } from '@/lib/format';
import type { LaneKind, TimeRef } from '@/types';

/** Puce cliquable qui positionne la lecture sur un timestamp. */
export function TimeRefButton({ refData, className, autoplay = true }: { refData: TimeRef; className?: string; autoplay?: boolean }) {
  const engine = usePlayer();
  return (
    <button
      type="button"
      disabled={!engine}
      onClick={() => {
        if (!engine) return;
        engine.seek(refData.start);
        if (autoplay) void engine.play();
      }}
      title={`Aller à ${formatTime(refData.start)} — ${refData.label}`}
      className={cn(
        'inline-flex h-6 max-w-full items-center gap-1.5 rounded-md border border-line bg-bg-2 px-2 text-2xs text-fg-muted transition-colors hover:border-accent/50 hover:text-fg disabled:opacity-50',
        className,
      )}
    >
      <Play size={10} className="shrink-0 text-accent" />
      <span className="font-mono text-fg">{formatTime(refData.start)}</span>
      <span className="truncate">{refData.label}</span>
    </button>
  );
}

/** Lecture d'un extrait borné, éventuellement sur une piste séparée. */
export function ExcerptButton({ start, end, lane, label, className }: { start: number; end: number; lane: LaneKind; label?: string; className?: string }) {
  const engine = usePlayer();
  const active = usePlayerState((s) => s.excerpt !== null && s.excerpt.start === start && s.excerpt.end === end && s.playing);
  const stemsAvailable = usePlayerState((s) => s.stemsAvailable);
  const effectiveLane: LaneKind = stemsAvailable ? lane : 'original';
  return (
    <button
      type="button"
      disabled={!engine}
      aria-pressed={active}
      onClick={() => {
        if (!engine) return;
        if (active) engine.endExcerpt();
        else void engine.playExcerpt(start, end, effectiveLane);
      }}
      className={cn(
        'inline-flex h-7 items-center gap-1.5 rounded-md border px-2.5 text-2xs font-medium transition-colors disabled:opacity-50',
        active ? 'border-violet/50 bg-violet-soft text-violet' : 'border-line bg-bg-2 text-fg-muted hover:border-violet/40 hover:text-fg',
        className,
      )}
    >
      <Headphones size={12} />
      {label ?? 'Écouter l’extrait'}
      <span className="font-mono text-fg-faint">
        {formatTime(start)}–{formatTime(end)}
      </span>
      {effectiveLane !== 'original' && <span className={laneMeta[effectiveLane].textClass}>· {laneMeta[effectiveLane].label}</span>}
    </button>
  );
}
