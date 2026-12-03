'use client';

import { Info } from 'lucide-react';
import { ExcerptButton, TimeRefButton } from '@/components/timeline/time-ref';
import type { AssistantBlock } from '@/types';

export function MessageBlocks({ blocks }: { blocks: AssistantBlock[] }) {
  return (
    <div className="space-y-3 text-sm leading-relaxed text-fg">
      {blocks.map((b, i) => {
        switch (b.type) {
          case 'paragraph':
            return (
              <p key={i} className="animate-fade-in">
                {b.text}
              </p>
            );
          case 'heading':
            return (
              <h3 key={i} className="pt-1 text-2xs font-semibold uppercase tracking-wider text-fg-faint">
                {b.text}
              </h3>
            );
          case 'list':
            return (
              <ul key={i} className="animate-fade-in space-y-1 pl-4 text-fg-muted marker:text-fg-faint [list-style:disc]">
                {b.items.map((it) => (
                  <li key={it}>{it}</li>
                ))}
              </ul>
            );
          case 'metrics':
            return (
              <dl key={i} className="grid animate-fade-in grid-cols-2 gap-2 sm:grid-cols-4">
                {b.items.map((m) => (
                  <div key={m.label} className="rounded-lg border border-line bg-card px-3 py-2">
                    <dt className="text-[10px] uppercase tracking-wider text-fg-faint">{m.label}</dt>
                    <dd className="mt-0.5 truncate font-mono text-sm">{m.value}</dd>
                  </div>
                ))}
              </dl>
            );
          case 'timestamps':
            return (
              <div key={i} className="flex animate-fade-in flex-wrap gap-1.5" aria-label="Références temporelles">
                {b.refs.map((r) => (
                  <TimeRefButton key={`${r.start}-${r.label}`} refData={r} />
                ))}
              </div>
            );
          case 'excerpt':
            return (
              <div key={i} className="animate-fade-in">
                <ExcerptButton start={b.start} end={b.end} lane={b.lane} label={b.label} />
              </div>
            );
          case 'note':
            return (
              <p key={i} className="flex animate-fade-in items-start gap-2 text-2xs text-fg-faint">
                <Info size={12} className="mt-0.5 shrink-0" /> {b.text}
              </p>
            );
        }
      })}
    </div>
  );
}
