'use client';

import { usePlayer, usePlayerState } from '@/components/audio/player-context';
import { sectionColor } from '@/config/modules';
import { cn } from '@/lib/cn';
import { formatTime } from '@/lib/format';
import type { MusicalEvent, MusicalSection } from '@/types';

/** Frise des sections (proportionnelle), cliquable, avec tête de lecture et marqueurs d'événements. */
export function SectionTimeline({
  sections,
  duration,
  events,
  selectedEventId,
  onSelectEvent,
  className,
}: {
  sections: MusicalSection[];
  duration: number;
  events?: MusicalEvent[];
  selectedEventId?: string | null;
  onSelectEvent?: (e: MusicalEvent) => void;
  className?: string;
}) {
  const engine = usePlayer();
  const time = usePlayerState((s) => s.currentTime);
  const pct = (t: number) => `${(Math.min(duration, Math.max(0, t)) / duration) * 100}%`;
  return (
    <div className={cn('relative', className)}>
      {events && events.length > 0 && (
        <div className="relative mb-1 h-4" aria-label="Événements">
          {events.map((e) => (
            <button
              key={e.id}
              type="button"
              onClick={() => onSelectEvent?.(e)}
              title={`${formatTime(e.start)} — ${e.title}`}
              aria-label={`${e.title} à ${formatTime(e.start)}`}
              className={cn(
                'absolute top-0.5 h-3 w-3 -translate-x-1/2 rotate-45 rounded-[2px] border transition-transform hover:scale-125',
                selectedEventId === e.id ? 'border-white bg-violet' : 'border-violet/60 bg-violet/40',
              )}
              style={{ left: pct(e.start) }}
            />
          ))}
        </div>
      )}
      <div className="relative flex h-12 gap-px overflow-hidden rounded-lg" role="list" aria-label="Structure du morceau">
        {sections.map((s) => {
          const active = time >= s.start && time < s.end;
          return (
            <button
              key={s.id}
              role="listitem"
              type="button"
              onClick={() => engine?.seek(s.start)}
              title={`${s.label} · ${formatTime(s.start)}–${formatTime(s.end)}`}
              className={cn('group relative min-w-0 px-2 text-left transition-[filter] hover:brightness-125 focus-visible:z-10', active && 'brightness-125')}
              style={{ width: pct(s.end - s.start), background: sectionColor[s.kind] }}
            >
              <span className="block truncate text-2xs font-medium text-white/90">{s.label}</span>
              <span className="block truncate font-mono text-[10px] text-white/55">{formatTime(s.start)}</span>
              <span className="absolute inset-x-0 bottom-0 bg-white/25" style={{ height: `${s.energy * 30}%` }} aria-hidden />
            </button>
          );
        })}
        <div className="pointer-events-none absolute inset-y-0 w-0.5 bg-white shadow-[0_0_8px_rgba(255,255,255,0.6)]" style={{ left: pct(time) }} aria-hidden />
      </div>
    </div>
  );
}
