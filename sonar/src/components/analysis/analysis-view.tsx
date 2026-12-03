'use client';

import { BookOpen, GraduationCap, Lightbulb, ListChecks, Ruler } from 'lucide-react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { usePlayerHotkeys } from '@/components/audio/player-bar';
import { useProjectContext } from '@/components/projects/project-context';
import { RequireAnalysis } from '@/components/projects/project-shell';
import { TimeRefButton } from '@/components/timeline/time-ref';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { ConfidenceMeter, OriginBadge, ProvenanceBadge } from '@/components/ui/data-badges';
import { moduleMeta, moduleOrder, provenanceMeta } from '@/config/modules';
import { cn } from '@/lib/cn';
import type { AnalysisModuleKind, ProjectAnalysis, Provenance } from '@/types';
import { DemoNotice } from './demo-notice';
import { ModuleDetails } from './module-details';

function isModule(v: string | null): v is AnalysisModuleKind {
  return v !== null && (moduleOrder as string[]).includes(v);
}

function AnalysisContent({ a }: { a: ProjectAnalysis }) {
  const { project } = useProjectContext();
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  usePlayerHotkeys(a.structure.sections);
  const raw = params.get('module');
  const active: AnalysisModuleKind = isModule(raw) ? raw : 'production';
  const m = a.modules[active];
  const Icon = moduleMeta[active].icon;
  const select = (k: AnalysisModuleKind) => router.replace(`${pathname}?module=${k}`, { scroll: false });

  return (
    <div className="space-y-6">
      <DemoNotice project={project} />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[220px_minmax(0,1fr)]">
        <nav aria-label="Rubriques d’analyse" className="min-w-0 lg:sticky lg:top-6 lg:self-start">
          <ul className="flex gap-1 overflow-x-auto pb-1 lg:flex-col lg:overflow-visible">
            {moduleOrder.map((k) => {
              const MIcon = moduleMeta[k].icon;
              const selected = k === active;
              return (
                <li key={k} className="shrink-0">
                  <button
                    type="button"
                    aria-current={selected ? 'page' : undefined}
                    onClick={() => select(k)}
                    className={cn(
                      'flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-[13px] transition-colors',
                      selected ? 'bg-white/[0.06] text-fg' : 'text-fg-muted hover:bg-white/[0.03] hover:text-fg',
                    )}
                  >
                    <MIcon size={15} className={selected ? 'text-accent' : undefined} />
                    <span className="flex-1 whitespace-nowrap">{moduleMeta[k].label}</span>
                    <span className="hidden font-mono text-[10px] text-fg-faint lg:inline">{Math.round(a.modules[k].confidence.value * 100)}%</span>
                  </button>
                </li>
              );
            })}
          </ul>
          <div className="mt-6 hidden rounded-lg border border-line-soft p-3 lg:block">
            <p className="mb-2 text-2xs font-semibold uppercase tracking-wider text-fg-faint">Nature des informations</p>
            <ul className="space-y-2">
              {(Object.keys(provenanceMeta) as Provenance[]).map((p) => (
                <li key={p} className="text-2xs text-fg-muted">
                  <ProvenanceBadge provenance={p} /> <span className="mt-1 block">{provenanceMeta[p].description}</span>
                </li>
              ))}
            </ul>
          </div>
        </nav>

        <article aria-labelledby="module-title" className="min-w-0 space-y-6">
          <Card className="p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-line bg-bg-2 text-accent">
                  <Icon size={18} />
                </div>
                <div>
                  <h2 id="module-title" className="text-lg font-semibold">
                    {m.title}
                  </h2>
                  <p className="text-xs text-fg-muted">{moduleMeta[active].description}</p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <ConfidenceMeter confidence={m.confidence} showLabel />
                <OriginBadge origin={m.origin} />
              </div>
            </div>
            <p className="mt-4 text-sm leading-relaxed text-fg">{m.summary}</p>
          </Card>

          <div className="grid gap-6 md:grid-cols-2">
            <Card>
              <CardHeader title="Explication accessible" icon={<BookOpen size={15} className="text-success" />} />
              <CardBody>
                <p className="text-sm leading-relaxed text-fg-muted">{m.plain}</p>
              </CardBody>
            </Card>
            <Card>
              <CardHeader title="Interprétation avancée" icon={<GraduationCap size={15} className="text-violet" />} action={<ProvenanceBadge provenance="ai_interpretation" />} />
              <CardBody>
                <p className="text-sm leading-relaxed text-fg-muted">{m.advanced}</p>
              </CardBody>
            </Card>
          </div>

          <Card>
            <CardHeader title="Mesures disponibles" icon={<Ruler size={15} />} />
            <CardBody>
              <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
                {m.measures.map((x) => (
                  <div key={x.id} className="rounded-lg border border-line-soft bg-bg-2/50 p-3">
                    <dt className="flex items-center justify-between gap-2 text-2xs text-fg-faint">
                      <span className="truncate">{x.label}</span>
                      <span className="flex shrink-0 gap-1">
                        <ProvenanceBadge provenance={x.provenance} />
                        <OriginBadge origin={x.origin} />
                      </span>
                    </dt>
                    <dd className="mt-1.5 font-mono text-base text-fg" title={x.hint}>
                      {x.value}
                      {x.unit && <span className="ml-1 text-xs text-fg-muted">{x.unit}</span>}
                    </dd>
                  </div>
                ))}
              </dl>
            </CardBody>
          </Card>

          <Card>
            <CardHeader title="Détail" />
            <CardBody>
              <ModuleDetails module={m} structure={a.structure} />
            </CardBody>
          </Card>

          <Card>
            <CardHeader title="Observations" description="Chaque observation renvoie aux passages concernés." icon={<ListChecks size={15} />} />
            <CardBody>
              <ul className="divide-y divide-line-soft">
                {m.observations.map((o) => (
                  <li key={o.id} className="py-4 first:pt-0 last:pb-0">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="text-sm font-medium">{o.title}</h3>
                      <span className="flex items-center gap-2">
                        <ProvenanceBadge provenance={o.provenance} />
                        <ConfidenceMeter confidence={o.confidence} />
                      </span>
                    </div>
                    <p className="mt-1.5 text-sm leading-relaxed text-fg-muted">{o.body}</p>
                    {o.timestamps.length > 0 && (
                      <div className="mt-2.5 flex flex-wrap gap-1.5">
                        {o.timestamps.map((t) => (
                          <TimeRefButton key={`${o.id}-${t.start}`} refData={t} />
                        ))}
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            </CardBody>
          </Card>

          {m.recommendations.length > 0 && (
            <Card>
              <CardHeader title="Recommandations créatives" icon={<Lightbulb size={15} className="text-warning" />} action={<ProvenanceBadge provenance="creative_recommendation" />} />
              <CardBody>
                <ul className="space-y-4">
                  {m.recommendations.map((r) => (
                    <li key={r.id}>
                      <h3 className="text-sm font-medium">{r.title}</h3>
                      <p className="mt-1 text-sm text-fg-muted">{r.body}</p>
                      {r.timestamps.length > 0 && (
                        <div className="mt-2 flex flex-wrap gap-1.5">
                          {r.timestamps.map((t) => (
                            <TimeRefButton key={`${r.id}-${t.start}`} refData={t} />
                          ))}
                        </div>
                      )}
                    </li>
                  ))}
                </ul>
              </CardBody>
            </Card>
          )}
        </article>
      </div>
    </div>
  );
}

export function AnalysisView() {
  return <RequireAnalysis>{(a) => <AnalysisContent a={a} />}</RequireAnalysis>;
}
