'use client';

import { ArrowRight, AudioLines, Clock3, Loader2, MessageSquareText, Plus, Sparkles, Activity } from 'lucide-react';
import Link from 'next/link';
import { useMemo } from 'react';
import { PageContainer, PageHeader } from '@/components/layout/page-header';
import { Artwork } from '@/components/projects/artwork';
import { ProjectCard, projectHref } from '@/components/projects/project-card';
import { StatusBadge } from '@/components/projects/status-badge';
import { Badge } from '@/components/ui/badge';
import { LinkButton } from '@/components/ui/button';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { EmptyState, Progress, Skeleton } from '@/components/ui/misc';
import { useHydrated, useSortedProjects } from '@/hooks/use-projects';
import { formatRelative, formatTime } from '@/lib/format';
import { analysisProvider } from '@/services/analysis/analysis-service';
import { suggestedQuestions } from '@/services/assistant/assistant-service';
import { useProjectsStore } from '@/store/projects-store';
import { GenreChart } from './genre-chart';

export function DashboardView() {
  const hydrated = useHydrated();
  const projects = useSortedProjects();
  const jobs = useProjectsStore((s) => s.jobs);

  const stats = useMemo(() => {
    const completed = projects.filter((p) => p.status === 'completed');
    const analyses = completed.map((p) => analysisProvider.getAnalysis(p));
    return {
      completed: completed.length,
      running: projects.filter((p) => p.status === 'processing' || p.status === 'queued').length,
      seconds: completed.reduce((s, p) => s + p.track.duration, 0),
      events: analyses.reduce((s, a) => s + a.events.length, 0),
      genres: Object.entries(
        analyses.reduce<Record<string, number>>((acc, a) => {
          acc[a.overview.genre.primary] = (acc[a.overview.genre.primary] ?? 0) + 1;
          return acc;
        }, {}),
      ).map(([genre, count]) => ({ genre, count })),
    };
  }, [projects]);

  const running = projects.filter((p) => p.status === 'processing' || p.status === 'queued');
  const firstCompleted = projects.find((p) => p.status === 'completed');

  return (
    <PageContainer>
      <PageHeader
        title="Tableau de bord"
        description="Vos morceaux, leurs analyses et l’état des traitements."
        actions={
          <>
            <LinkButton href="/assistant" variant="secondary" leftIcon={<MessageSquareText size={15} />}>
              Assistant
            </LinkButton>
            <LinkButton href="/analyze/new" variant="primary" leftIcon={<Plus size={15} />}>
              Nouvelle analyse
            </LinkButton>
          </>
        }
      />

      <section aria-label="Statistiques" className="mt-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[
          { label: 'Projets analysés', value: stats.completed, icon: AudioLines },
          { label: 'Analyses en cours', value: stats.running, icon: Loader2 },
          { label: 'Durée analysée', value: formatTime(stats.seconds), icon: Clock3 },
          { label: 'Événements détectés', value: stats.events, icon: Activity, demo: true },
        ].map(({ label, value, icon: Icon, demo }) => (
          <Card key={label} className="p-4">
            <div className="flex items-center justify-between text-fg-faint">
              <span className="text-2xs font-medium uppercase tracking-wider">{label}</span>
              <Icon size={14} />
            </div>
            <div className="mt-2 flex items-baseline gap-2">
              {hydrated ? <span className="font-mono text-2xl font-medium text-fg">{value}</span> : <Skeleton className="h-8 w-16" />}
              {demo && <Badge tone="demo">Démo</Badge>}
            </div>
          </Card>
        ))}
      </section>

      <div className="mt-6 grid gap-6 xl:grid-cols-[minmax(0,1fr)_340px]">
        <div className="min-w-0 space-y-6">
          <Card>
            <CardHeader title="Analyses en cours" description="Simulateur de traitement local — démonstration." icon={<Loader2 size={15} />} />
            <CardBody>
              {!hydrated ? (
                <Skeleton className="h-12" />
              ) : running.length === 0 ? (
                <p className="text-sm text-fg-muted">Aucun traitement en cours.</p>
              ) : (
                <ul className="space-y-3">
                  {running.map((p) => {
                    const job = jobs.find((j) => j.projectId === p.id);
                    return (
                      <li key={p.id}>
                        <Link href={`/projects/${p.id}/processing`} className="flex items-center gap-3 rounded-lg p-2 -m-2 transition-colors hover:bg-white/[0.03]">
                          <Artwork hue={p.track.artworkHue} title={p.name} size={36} />
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center justify-between gap-3 text-sm">
                              <span className="truncate font-medium">{p.name}</span>
                              <span className="font-mono text-xs text-fg-muted">{Math.round((job?.progress ?? 0) * 100)} %</span>
                            </div>
                            <Progress value={job?.progress ?? 0} className="mt-1.5" label={`Progression de ${p.name}`} />
                            <p className="mt-1 text-2xs text-fg-faint">{job?.stages.find((s) => s.status === 'running')?.label ?? 'En file d’attente'}</p>
                          </div>
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              )}
            </CardBody>
          </Card>

          <section aria-labelledby="projects-title">
            <div className="mb-3 flex items-center justify-between">
              <h2 id="projects-title" className="text-sm font-semibold">
                Projets musicaux
              </h2>
              <Link href="/projects" className="flex items-center gap-1 text-xs text-fg-muted hover:text-fg">
                Tout voir <ArrowRight size={12} />
              </Link>
            </div>
            {!hydrated ? (
              <div className="grid gap-3 sm:grid-cols-2 2xl:grid-cols-3">
                {[0, 1, 2].map((i) => (
                  <Skeleton key={i} className="h-44 rounded-xl" />
                ))}
              </div>
            ) : projects.length === 0 ? (
              <Card>
                <EmptyState
                  icon={<AudioLines size={18} />}
                  title="Aucun projet"
                  description="Importez un fichier MP3, WAV ou FLAC pour créer votre premier projet, ou restaurez les démos depuis les paramètres."
                  action={<LinkButton href="/analyze/new" variant="primary">Importer un morceau</LinkButton>}
                />
              </Card>
            ) : (
              <div className="grid gap-3 sm:grid-cols-2 2xl:grid-cols-3">
                {projects.slice(0, 6).map((p) => (
                  <ProjectCard key={p.id} project={p} />
                ))}
              </div>
            )}
          </section>

          <Card>
            <CardHeader title="Analyses récentes" icon={<Clock3 size={15} />} />
            <CardBody className="px-0 pb-2">
              {!hydrated ? (
                <div className="px-5"><Skeleton className="h-24" /></div>
              ) : projects.length === 0 ? (
                <p className="px-5 pb-3 text-sm text-fg-muted">Rien pour l’instant.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[520px] text-left text-sm">
                    <thead>
                      <tr className="border-b border-line-soft text-2xs uppercase tracking-wider text-fg-faint">
                        <th className="px-5 py-2 font-medium">Morceau</th>
                        <th className="px-3 py-2 font-medium">Durée</th>
                        <th className="px-3 py-2 font-medium">Statut</th>
                        <th className="px-5 py-2 text-right font-medium">Mis à jour</th>
                      </tr>
                    </thead>
                    <tbody>
                      {projects.slice(0, 8).map((p) => (
                        <tr key={p.id} className="border-b border-line-soft/60 last:border-0 hover:bg-white/[0.02]">
                          <td className="px-5 py-2.5">
                            <Link href={projectHref(p)} className="flex items-center gap-3 hover:text-accent">
                              <Artwork hue={p.track.artworkHue} title={p.name} size={28} className="rounded-md" />
                              <span className="min-w-0">
                                <span className="block truncate font-medium">{p.name}</span>
                                <span className="block truncate text-2xs text-fg-faint">{p.track.artist}</span>
                              </span>
                            </Link>
                          </td>
                          <td className="px-3 py-2.5 font-mono text-xs text-fg-muted">{formatTime(p.track.duration)}</td>
                          <td className="px-3 py-2.5"><StatusBadge status={p.status} /></td>
                          <td className="px-5 py-2.5 text-right text-xs text-fg-muted">{formatRelative(p.updatedAt)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </CardBody>
          </Card>
        </div>

        <aside className="space-y-6">
          <Card className="overflow-hidden">
            <div className="border-b border-line-soft bg-[radial-gradient(120%_100%_at_0%_0%,rgba(146,116,255,0.12),transparent_60%)] px-5 py-4">
              <div className="flex items-center gap-2 text-sm font-semibold">
                <Sparkles size={15} className="text-violet" /> Assistant SONAR
              </div>
              <p className="mt-1 text-xs text-fg-muted">Interrogez vos analyses. Réponses de démonstration, aucun modèle connecté.</p>
            </div>
            <ul className="p-2">
              {suggestedQuestions.slice(0, 4).map((q) => (
                <li key={q}>
                  <Link
                    href={`/assistant?${new URLSearchParams({ ...(firstCompleted ? { project: firstCompleted.id } : {}), q }).toString()}`}
                    className="flex items-center justify-between gap-2 rounded-lg px-3 py-2 text-xs text-fg-muted transition-colors hover:bg-white/[0.04] hover:text-fg"
                  >
                    {q}
                    <ArrowRight size={12} className="shrink-0" />
                  </Link>
                </li>
              ))}
            </ul>
          </Card>
          <Card>
            <CardHeader title="Genres analysés" description="Répartition des projets terminés" action={<Badge tone="demo">Démo</Badge>} />
            <CardBody>{hydrated && stats.genres.length > 0 ? <GenreChart data={stats.genres} /> : <p className="text-xs text-fg-muted">Aucune donnée.</p>}</CardBody>
          </Card>
        </aside>
      </div>
    </PageContainer>
  );
}
