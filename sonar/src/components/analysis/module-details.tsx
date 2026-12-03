'use client';

import { SimpleBarChart, SpectrumChart, TimeLineChart, MoodRadar } from '@/components/charts/misc-charts';
import { chartTheme } from '@/components/charts/chart-theme';
import { TimeRefButton } from '@/components/timeline/time-ref';
import { Badge } from '@/components/ui/badge';
import { sectionColor } from '@/config/modules';
import { cn } from '@/lib/cn';
import { formatTime, prettyNote } from '@/lib/format';
import type { AnalysisModule, MusicalStructure } from '@/types';

const RHYME_COLORS = ['text-accent', 'text-violet', 'text-success', 'text-warning', 'text-danger'];

function Block({ title, children, className }: { title: string; children: React.ReactNode; className?: string }) {
  return (
    <section className={className}>
      <h4 className="mb-3 text-2xs font-semibold uppercase tracking-wider text-fg-faint">{title}</h4>
      {children}
    </section>
  );
}

/** Visualisation spécifique à chaque module. */
export function ModuleDetails({ module: m, structure }: { module: AnalysisModule; structure: MusicalStructure }) {
  const label = (id: string) => structure.sections.find((s) => s.id === id)?.label ?? id;
  switch (m.kind) {
    case 'production':
      return (
        <div className="space-y-6">
          <Block title="Présence des instruments par section">
            <div className="relative overflow-x-auto">
              <table className="w-full min-w-[560px] border-separate border-spacing-0.5 text-2xs">
                <thead>
                  <tr>
                    <th className="w-40 text-left font-medium text-fg-faint">Instrument</th>
                    {structure.sections.map((s) => (
                      <th key={s.id} className="font-normal text-fg-faint">
                        <span className="block truncate" style={{ maxWidth: 70 }} title={s.label}>
                          {s.label}
                        </span>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {m.details.instruments.map((inst) => (
                    <tr key={inst.name}>
                      <td className="truncate pr-2 text-fg-muted" title={inst.role}>
                        {inst.name}
                      </td>
                      {inst.presence.map((v, i) => (
                        <td key={i} className="h-6 rounded-sm" style={{ background: v > 0 ? `rgba(84,136,255,${0.15 + v * 0.65})` : 'rgba(255,255,255,0.03)' }} title={`${Math.round(v * 100)} %`}>
                          <span className="sr-only">{Math.round(v * 100)} %</span>
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Block>
          <Block title="Traitements et effets">
            <ul className="space-y-2">
              {m.details.effects.map((e) => (
                <li key={e.name} className="flex flex-col gap-2 rounded-lg border border-line-soft p-3 sm:flex-row sm:items-center sm:justify-between">
                  <span className="text-sm">
                    {e.name} <span className="text-fg-muted">→ {e.target}</span>
                  </span>
                  <span className="flex flex-wrap gap-1.5">
                    {e.timestamps.map((t) => (
                      <TimeRefButton key={t.label + t.start} refData={t} />
                    ))}
                  </span>
                </li>
              ))}
            </ul>
            <p className="mt-3 text-xs text-fg-muted">{m.details.sampleUsage}</p>
          </Block>
        </div>
      );
    case 'composition':
      return (
        <div className="space-y-6">
          <Block title="Gamme">
            <div className="flex flex-wrap gap-1.5">
              {m.details.scale.map((n, i) => (
                <span key={n} className={cn('flex h-9 w-10 items-center justify-center rounded-md border font-mono text-sm', i === 0 ? 'border-accent/60 bg-accent-soft text-accent' : 'border-line text-fg')}>
                  {prettyNote(n)}
                </span>
              ))}
            </div>
            <p className="mt-2 text-xs text-fg-muted">
              Tessiture mélodique : {m.details.melodicRange.low} – {m.details.melodicRange.high} · {m.details.harmonicRhythm}
            </p>
          </Block>
          <Block title="Grilles d’accords">
            <div className="space-y-3">
              {m.details.progressions.map((p) => {
                const sec = structure.sections.find((s) => s.id === p.sectionId);
                return (
                  <div key={p.sectionId} className="flex flex-col gap-2 sm:flex-row sm:items-center">
                    <span className="flex w-32 shrink-0 items-center gap-2 text-xs text-fg-muted">
                      <span className="h-2 w-2 rounded-full" style={{ background: sec ? sectionColor[sec.kind] : undefined }} />
                      {sec?.label.replace(/ \d+$/, '')}
                    </span>
                    <div className="grid flex-1 grid-cols-4 gap-1.5">
                      {p.chords.map((c, i) => (
                        <div key={i} className="rounded-md border border-line bg-bg-2 py-1.5 text-center">
                          <div className="font-mono text-sm">{c}</div>
                          <div className="font-mono text-[10px] text-fg-faint">{p.roman[i]}</div>
                        </div>
                      ))}
                    </div>
                    {sec && <TimeRefButton refData={{ start: sec.start, label: 'Écouter' }} className="shrink-0" />}
                  </div>
                );
              })}
            </div>
          </Block>
        </div>
      );
    case 'vocals':
      return (
        <div className="grid gap-6 lg:grid-cols-2">
          <Block title="Débit par section (syllabes / s)">
            <SimpleBarChart data={m.details.flow.map((f) => ({ section: f.label, debit: f.syllablesPerSecond }))} xKey="section" yKey="debit" color={chartTheme.violet} yLabel="Syllabes par seconde" />
          </Block>
          <div className="space-y-6">
            <Block title="Techniques">
              <div className="flex flex-wrap gap-1.5">
                {m.details.techniques.map((t) => (
                  <Badge key={t} tone="violet">{t}</Badge>
                ))}
              </div>
            </Block>
            <Block title="Couches vocales">
              <ul className="space-y-2">
                {m.details.layers.map((l) => (
                  <li key={l.name} className="text-sm">
                    <span className="font-medium">{l.name}</span> <span className="text-fg-muted">— {l.description}</span>
                  </li>
                ))}
              </ul>
            </Block>
          </div>
        </div>
      );
    case 'lyrics': {
      const groups = [...new Set(m.details.lines.map((l) => l.rhyme).filter(Boolean))] as string[];
      return (
        <div className="space-y-6">
          <Block title="Thèmes">
            <div className="flex flex-wrap gap-1.5">
              {m.details.themes.map((t) => (
                <Badge key={t} tone="accent">{t}</Badge>
              ))}
            </div>
          </Block>
          <Block title="Paroles et schéma de rimes">
            <p className="mb-3 text-2xs text-warning">{m.details.disclaimer}</p>
            <ol className="max-h-96 space-y-0.5 overflow-y-auto pr-2">
              {m.details.lines.map((l, i) => (
                <li key={i} className="flex items-baseline gap-3 rounded px-2 py-1 text-sm hover:bg-white/[0.03]">
                  <span className="w-12 shrink-0 font-mono text-2xs text-fg-faint">{formatTime(l.start)}</span>
                  <span className="w-20 shrink-0 truncate text-2xs text-fg-faint">{label(l.sectionId)}</span>
                  <span className="flex-1 text-fg">{l.text}</span>
                  {l.rhyme && <span className={cn('font-mono text-xs font-semibold', RHYME_COLORS[groups.indexOf(l.rhyme) % RHYME_COLORS.length])}>{l.rhyme}</span>}
                </li>
              ))}
            </ol>
          </Block>
        </div>
      );
    }
    case 'arrangement':
      return (
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
          <Block title="Densité (couches actives) par section">
            <SimpleBarChart data={m.details.density.map((d) => ({ section: d.label, couches: d.layers }))} xKey="section" yKey="couches" yLabel="Couches actives" />
          </Block>
          <Block title="Techniques d’arrangement">
            <ul className="space-y-2">
              {m.details.techniques.map((t) => (
                <li key={t} className="rounded-lg border border-line-soft px-3 py-2 text-sm text-fg-muted">
                  {t}
                </li>
              ))}
            </ul>
          </Block>
        </div>
      );
    case 'mix':
      return (
        <div className="grid gap-6 lg:grid-cols-2">
          <Block title="Balance spectrale (vs référence)">
            <SpectrumChart data={m.details.spectralBalance} />
          </Block>
          <Block title="Largeur stéréo par bande">
            <ul className="space-y-2.5">
              {m.details.stereoWidth.map((w) => (
                <li key={w.band} className="flex items-center gap-3 text-xs">
                  <span className="w-24 shrink-0 text-fg-muted">{w.band}</span>
                  <span className="relative h-2 flex-1 rounded-full bg-white/[0.05]">
                    <span className="absolute inset-y-0 left-1/2 -translate-x-1/2 rounded-full bg-accent/70" style={{ width: `${Math.max(4, w.width * 100)}%` }} />
                  </span>
                  <span className="w-10 text-right font-mono text-fg-muted">{Math.round(w.width * 100)}%</span>
                </li>
              ))}
            </ul>
          </Block>
        </div>
      );
    case 'identity':
      return (
        <div className="grid gap-6 lg:grid-cols-2">
          <Block title="Profil émotionnel et stylistique">
            <MoodRadar data={m.details.moods} />
          </Block>
          <div className="space-y-6">
            <Block title="Signature">
              <ul className="space-y-1.5 text-sm text-fg-muted">
                {m.details.signature.map((s) => (
                  <li key={s}>• {s}</li>
                ))}
              </ul>
            </Block>
            <Block title="Univers de référence">
              <div className="flex flex-wrap gap-1.5">
                {m.details.references.map((r) => (
                  <Badge key={r}>{r}</Badge>
                ))}
              </div>
              <p className="mt-2 text-2xs text-fg-faint">Esthétiques générales, pas des comparaisons à des œuvres précises.</p>
            </Block>
          </div>
        </div>
      );
    case 'acoustics':
      return (
        <div className="grid gap-6 lg:grid-cols-2">
          <Block title="Centroïde spectral dans le temps (Hz)">
            <TimeLineChart data={m.details.spectralCentroid} xKey="t" yKey="hz" yLabel="Centroïde (Hz)" />
          </Block>
          <Block title="Énergie par bande de fréquences (Hz)">
            <SimpleBarChart data={m.details.bands.map((b) => ({ bande: b.band, energie: b.energy }))} xKey="bande" yKey="energie" color={chartTheme.success} yLabel="Énergie relative" />
          </Block>
        </div>
      );
  }
}
