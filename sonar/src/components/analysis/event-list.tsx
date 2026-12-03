'use client';

import { ExternalLink } from 'lucide-react';
import Link from 'next/link';
import { useMemo, useState } from 'react';
import { usePlayer } from '@/components/audio/player-context';
import { ExcerptButton } from '@/components/timeline/time-ref';
import { ConfidenceMeter, OriginBadge, ProvenanceBadge } from '@/components/ui/data-badges';
import { eventTypeLabel } from '@/config/modules';
import { cn } from '@/lib/cn';
import { formatTime } from '@/lib/format';
import type { MusicalEvent, MusicalEventType } from '@/types';

export function EventList({
  events,
  projectId,
  selectedId,
  onSelect,
  compact = false,
  showStudioLink = true,
}: {
  events: MusicalEvent[];
  projectId: string;
  selectedId: string | null;
  onSelect: (e: MusicalEvent) => void;
  compact?: boolean;
  showStudioLink?: boolean;
}) {
  const engine = usePlayer();
  const [filter, setFilter] = useState<MusicalEventType | 'all'>('all');
  const types = useMemo(() => [...new Set(events.map((e) => e.type))], [events]);
  const visible = filter === 'all' ? events : events.filter((e) => e.type === filter);

  return (
    <div>
      <div className="mb-3 flex flex-wrap gap-1.5" role="group" aria-label="Filtrer les événements">
        {(['all', ...types] as const).map((t) => (
          <button
            key={t}
            type="button"
            aria-pressed={filter === t}
            onClick={() => setFilter(t)}
            className={cn('h-6 rounded-md border px-2 text-2xs transition-colors', filter === t ? 'border-accent/50 bg-accent-soft text-fg' : 'border-line text-fg-muted hover:text-fg')}
          >
            {t === 'all' ? `Tous (${events.length})` : eventTypeLabel[t]}
          </button>
        ))}
      </div>
      <ul className="space-y-1">
        {visible.map((e) => {
          const selected = e.id === selectedId;
          return (
            <li key={e.id} className={cn('rounded-lg border transition-colors', selected ? 'border-violet/40 bg-violet/[0.06]' : 'border-transparent hover:bg-white/[0.03]')}>
              <button
                type="button"
                aria-expanded={selected}
                onClick={() => {
                  onSelect(e);
                  engine?.seek(e.start);
                }}
                className="flex w-full items-start gap-3 px-3 py-2 text-left"
              >
                <span className="mt-0.5 w-10 shrink-0 font-mono text-2xs text-accent">{formatTime(e.start)}</span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm text-fg">{e.title}</span>
                  {!compact && <span className="block text-2xs text-fg-faint">{eventTypeLabel[e.type]} · {e.detectedBy}</span>}
                </span>
                <ConfidenceMeter confidence={e.confidence} />
              </button>
              {selected && (
                <div className="animate-fade-in space-y-3 px-3 pb-3 pl-[64px]">
                  <p className="text-xs leading-relaxed text-fg-muted">{e.description}</p>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <ProvenanceBadge provenance={e.provenance} />
                    <OriginBadge origin={e.origin} />
                    <span className="text-2xs text-fg-faint">Source : {e.detectedBy}</span>
                  </div>
                  {e.technical && (
                    <dl className="grid grid-cols-2 gap-2 rounded-md border border-line-soft bg-bg-2/60 p-2">
                      {Object.entries(e.technical).map(([k, v]) => (
                        <div key={k}>
                          <dt className="text-[10px] uppercase tracking-wider text-fg-faint">{k}</dt>
                          <dd className="font-mono text-2xs text-fg">{v}</dd>
                        </div>
                      ))}
                    </dl>
                  )}
                  <div className="flex flex-wrap gap-2">
                    <ExcerptButton start={e.excerpt.start} end={e.excerpt.end} lane={e.excerpt.lane} />
                    {showStudioLink && (
                      <Link href={`/projects/${projectId}/studio?t=${e.start.toFixed(2)}&event=${e.id}`} className="inline-flex h-7 items-center gap-1.5 rounded-md border border-line px-2.5 text-2xs text-fg-muted hover:text-fg">
                        <ExternalLink size={12} /> Ouvrir dans le studio
                      </Link>
                    )}
                  </div>
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
