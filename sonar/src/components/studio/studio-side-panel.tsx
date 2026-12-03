'use client';

import { MessageSquareText } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { EventList } from '@/components/analysis/event-list';
import { usePlayerState } from '@/components/audio/player-context';
import { useProjectContext } from '@/components/projects/project-context';
import { ExcerptButton } from '@/components/timeline/time-ref';
import { OriginBadge } from '@/components/ui/data-badges';
import { Progress } from '@/components/ui/misc';
import { Segmented } from '@/components/ui/segmented';
import { sectionAt } from '@/data/mock/build-structure';
import { cn } from '@/lib/cn';
import { formatTime } from '@/lib/format';
import type { MusicalEvent, ProjectAnalysis } from '@/types';

type Tab = 'context' | 'events' | 'lyrics';

function ContextTab({ a }: { a: ProjectAnalysis }) {
  // Arrondi à 0,25 s : évite de re-rendre le panneau à chaque image.
  const t = usePlayerState((s) => Math.floor(s.currentTime * 4) / 4);
  const selection = usePlayerState((s) => s.selection);
  const section = sectionAt(a.structure.sections, t);
  const progression = section
    ? a.modules.composition.details.progressions.find((p) => a.structure.sections.find((s) => s.id === p.sectionId)?.kind === section.kind)
    : undefined;
  const line = [...a.modules.lyrics.details.lines].reverse().find((l) => l.start <= t && l.sectionId === section?.id);
  const flow = a.modules.vocals.details.flow.find((f) => a.structure.sections.find((s) => s.id === f.sectionId)?.kind === section?.kind);
  const bpm = a.overview.bpm.value;

  return (
    <div className="space-y-5">
      {section && (
        <section aria-label="Section courante">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold">{section.label}</h3>
            <span className="font-mono text-2xs text-fg-muted">
              {formatTime(section.start)}–{formatTime(section.end)} · {section.bars} mes.
            </span>
          </div>
          <p className="mt-1 text-xs leading-relaxed text-fg-muted">{section.description}</p>
          <div className="mt-3">
            <div className="mb-1 flex justify-between text-2xs text-fg-faint">
              <span>Énergie</span>
              <span className="font-mono">{Math.round(section.energy * 100)}</span>
            </div>
            <Progress value={section.energy} tone="violet" label="Énergie de la section" />
          </div>
        </section>
      )}
      {progression && (
        <section>
          <h4 className="mb-2 text-2xs font-semibold uppercase tracking-wider text-fg-faint">Accords</h4>
          <div className="grid grid-cols-4 gap-1.5">
            {progression.chords.map((c, i) => (
              <div key={i} className="rounded-md border border-line bg-bg-2 px-1.5 py-1.5 text-center">
                <div className="font-mono text-xs text-fg">{c}</div>
                <div className="font-mono text-[10px] text-fg-faint">{progression.roman[i]}</div>
              </div>
            ))}
          </div>
        </section>
      )}
      {section && (
        <section>
          <h4 className="mb-2 text-2xs font-semibold uppercase tracking-wider text-fg-faint">Instruments actifs</h4>
          {section.instruments.length ? (
            <ul className="flex flex-wrap gap-1.5">
              {section.instruments.map((i) => (
                <li key={i} className="rounded-md border border-line px-2 py-0.5 text-2xs text-fg-muted">
                  {i}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-xs text-fg-faint">Aucun.</p>
          )}
        </section>
      )}
      {(line || flow) && (
        <section>
          <h4 className="mb-2 text-2xs font-semibold uppercase tracking-wider text-fg-faint">Voix</h4>
          {line && <p className="rounded-md border-l-2 border-violet bg-violet/[0.06] px-3 py-2 text-sm italic text-fg">« {line.text} »</p>}
          {flow && (
            <p className="mt-2 text-2xs text-fg-muted">
              Débit {flow.syllablesPerSecond} syll/s · {Math.round(flow.onBeatRatio * 100)} % sur les temps
            </p>
          )}
        </section>
      )}
      {selection && (
        <section className="rounded-lg border border-accent/30 bg-accent/[0.05] p-3">
          <h4 className="text-2xs font-semibold uppercase tracking-wider text-accent">Zone sélectionnée</h4>
          <dl className="mt-2 grid grid-cols-3 gap-2 text-xs">
            <div>
              <dt className="text-[10px] text-fg-faint">Début</dt>
              <dd className="font-mono">{formatTime(selection.start, { ms: true })}</dd>
            </div>
            <div>
              <dt className="text-[10px] text-fg-faint">Durée</dt>
              <dd className="font-mono">{(selection.end - selection.start).toFixed(1)} s</dd>
            </div>
            <div>
              <dt className="text-[10px] text-fg-faint">≈ Mesures</dt>
              <dd className="font-mono">{(((selection.end - selection.start) * bpm) / 240).toFixed(1)}</dd>
            </div>
          </dl>
          <p className="mt-2 text-2xs text-fg-muted">
            Sections :{' '}
            {a.structure.sections
              .filter((s) => s.end > selection.start && s.start < selection.end)
              .map((s) => s.label)
              .join(', ')}
            . Événements : {a.events.filter((e) => e.start >= selection.start && e.start <= selection.end).length}.
          </p>
          <div className="mt-3">
            <ExcerptButton start={selection.start} end={selection.end} lane="original" label="Écouter la zone" />
          </div>
        </section>
      )}
    </div>
  );
}

function LyricsTab({ a }: { a: ProjectAnalysis }) {
  const t = usePlayerState((s) => Math.floor(s.currentTime * 4) / 4);
  const lines = a.modules.lyrics.details.lines;
  const currentIdx = lines.reduce((acc, l, i) => (l.start <= t ? i : acc), -1);
  if (lines.length === 0) return <p className="text-xs text-fg-muted">Aucune parole détectée.</p>;
  return (
    <div>
      <p className="mb-3 text-2xs text-fg-faint">{a.modules.lyrics.details.disclaimer}</p>
      <ol className="space-y-1">
        {lines.map((l, i) => (
          <li key={`${l.start}-${i}`} className={cn('flex gap-2 rounded px-2 py-1 text-xs', i === currentIdx ? 'bg-violet/10 text-fg' : 'text-fg-muted')}>
            <span className="w-9 shrink-0 font-mono text-[10px] text-fg-faint">{formatTime(l.start)}</span>
            <span className="flex-1">{l.text}</span>
            {l.rhyme && <span className="font-mono text-[10px] text-violet">{l.rhyme}</span>}
          </li>
        ))}
      </ol>
    </div>
  );
}

export function StudioSidePanel({ analysis, selectedEvent, onSelectEvent }: { analysis: ProjectAnalysis; selectedEvent: MusicalEvent | null; onSelectEvent: (e: MusicalEvent) => void }) {
  const { project } = useProjectContext();
  const [tab, setTab] = useState<Tab>('context');
  return (
    <aside aria-label="Analyse contextuelle" className="w-full shrink-0 border-t border-line-soft bg-bg-2/40 xl:w-[340px] xl:border-l xl:border-t-0">
      <div className="flex items-center justify-between gap-2 border-b border-line-soft px-4 py-2.5">
        <Segmented
          ariaLabel="Panneau"
          size="sm"
          value={tab}
          onChange={setTab}
          options={[
            { value: 'context', label: 'Contexte' },
            { value: 'events', label: 'Événements' },
            { value: 'lyrics', label: 'Paroles' },
          ]}
        />
        <OriginBadge origin="demo" />
      </div>
      <div className="max-h-[calc(100vh-280px)] overflow-y-auto p-4">
        {tab === 'context' && <ContextTab a={analysis} />}
        {tab === 'events' && <EventList events={analysis.events} projectId={project.id} selectedId={selectedEvent?.id ?? null} onSelect={onSelectEvent} compact showStudioLink={false} />}
        {tab === 'lyrics' && <LyricsTab a={analysis} />}
        <Link href={`/assistant?project=${project.id}`} className="mt-6 flex items-center gap-2 rounded-lg border border-line px-3 py-2 text-xs text-fg-muted transition-colors hover:border-violet/40 hover:text-fg">
          <MessageSquareText size={14} className="text-violet" /> Poser une question sur ce passage à l’assistant
        </Link>
      </div>
    </aside>
  );
}
