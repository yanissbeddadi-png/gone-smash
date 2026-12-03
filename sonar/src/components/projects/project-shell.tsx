'use client';

import { ArrowLeft, BarChart3, FileSearch, Loader2, SlidersVertical, FileText } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { ReactNode } from 'react';
import { PlayerBar } from '@/components/audio/player-bar';
import { PlayerProvider } from '@/components/audio/player-context';
import { Badge } from '@/components/ui/badge';
import { LinkButton } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { EmptyState, Skeleton } from '@/components/ui/misc';
import { useAnalysis, useHydrated, useJob, useProject } from '@/hooks/use-projects';
import { cn } from '@/lib/cn';
import { formatTime } from '@/lib/format';
import { Artwork } from './artwork';
import { ProjectActions } from './project-actions';
import { ProjectContext, useProjectContext } from './project-context';
import { StatusBadge } from './status-badge';
import { keyLabel, tempoLabel } from '@/lib/music';
import type { MusicalReport } from '@/types';

/** En-tête d'un projet serveur : tempo / tonalité seulement s'ils ont été réellement estimés. */
function musicalHeader(m: MusicalReport | undefined): string {
  const parts = [tempoLabel(m), keyLabel(m)].filter(Boolean);
  return parts.length ? ` · ${parts.join(' · ')}` : '';
}

const tabs = [
  { slug: 'report', label: 'Rapport', icon: FileText },
  { slug: 'studio', label: 'Studio', icon: SlidersVertical },
  { slug: 'analysis', label: 'Analyses', icon: BarChart3 },
  { slug: 'processing', label: 'Traitement', icon: Loader2 },
];

export function ProjectShell({ id, children }: { id: string; children: ReactNode }) {
  const hydrated = useHydrated();
  const project = useProject(id);
  const job = useJob(id);
  const analysis = useAnalysis(project);
  const pathname = usePathname();
  const isStudio = pathname.endsWith('/studio');

  if (!hydrated) {
    return (
      <div className="mx-auto max-w-[1400px] px-4 py-6 sm:px-6 lg:px-8">
        <Skeleton className="h-14 w-80" />
        <Skeleton className="mt-6 h-9 w-96" />
        <Skeleton className="mt-6 h-72" />
      </div>
    );
  }

  if (!project) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-16">
        <Card>
          <EmptyState
            icon={<FileSearch size={18} />}
            title="Projet introuvable"
            description="Ce projet n’existe pas ou a été supprimé de ce navigateur."
            action={<LinkButton href="/projects" variant="primary">Voir les projets</LinkButton>}
          />
        </Card>
      </div>
    );
  }

  return (
    <ProjectContext.Provider value={{ project, job, analysis }}>
      <PlayerProvider project={project}>
        <div className={cn('flex min-h-[calc(100vh-3.5rem)] flex-col lg:min-h-screen')}>
          <header className="border-b border-line-soft bg-bg">
            <div className="mx-auto max-w-[1400px] px-4 pt-5 sm:px-6 lg:px-8">
              <Link href="/projects" className="inline-flex items-center gap-1 text-xs text-fg-muted hover:text-fg">
                <ArrowLeft size={12} /> Projets
              </Link>
              <div className="mt-3 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex min-w-0 items-center gap-4">
                  <Artwork hue={project.track.artworkHue} title={project.name} size={56} />
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h1 className="truncate text-lg font-semibold tracking-tight sm:text-xl">{project.name}</h1>
                      <StatusBadge status={project.status} />
                      {project.isDemoSeed ? <Badge tone="demo">Projet de démonstration</Badge> : <Badge tone="neutral">Fichier importé</Badge>}
                    </div>
                    <p className="mt-0.5 truncate text-xs text-fg-muted">
                      {project.track.artist} · {formatTime(project.track.duration)} · {project.track.metadata.format.toUpperCase()}
                      {analysis && project.track.source.kind !== 'remote' && ` · ${analysis.overview.bpm.value} BPM · ${analysis.overview.key.value}`}
                      {project.track.source.kind === 'remote' && musicalHeader(project.backend?.musical)}
                    </p>
                  </div>
                </div>
                <ProjectActions project={project} />
              </div>
              <nav aria-label="Sections du projet" className="-mb-px mt-4 flex gap-1 overflow-x-auto">
                {tabs.map(({ slug, label, icon: Icon }) => {
                  const href = `/projects/${project.id}/${slug}`;
                  const active = pathname === href;
                  const locked = slug !== 'processing' && project.status !== 'completed';
                  return (
                    <Link
                      key={slug}
                      href={href}
                      aria-current={active ? 'page' : undefined}
                      className={cn(
                        'flex h-10 shrink-0 items-center gap-2 border-b-2 px-3 text-[13px] transition-colors',
                        active ? 'border-accent text-fg' : 'border-transparent text-fg-muted hover:text-fg',
                        locked && !active && 'opacity-60',
                      )}
                    >
                      <Icon size={14} className={cn(slug === 'processing' && project.status === 'processing' && 'animate-spin')} />
                      {label}
                    </Link>
                  );
                })}
              </nav>
            </div>
          </header>
          <div className={cn('flex-1', isStudio ? '' : 'mx-auto w-full max-w-[1400px] px-4 py-6 sm:px-6 lg:px-8')}>{children}</div>
          {project.status === 'completed' && (
            <div className="sticky bottom-14 z-20 lg:bottom-0">
              <PlayerBar sections={analysis?.structure.sections} />
            </div>
          )}
        </div>
      </PlayerProvider>
    </ProjectContext.Provider>
  );
}

export function RequireAnalysis({ children }: { children: (ctx: NonNullable<ReturnType<typeof useAnalysis>>) => ReactNode }) {
  return <AnalysisGate>{children}</AnalysisGate>;
}


function AnalysisGate({ children }: { children: (a: NonNullable<ReturnType<typeof useAnalysis>>) => ReactNode }) {
  const { project, analysis, job } = useProjectContext();
  if (analysis) return <>{children(analysis)}</>;
  return (
    <Card className="mx-auto max-w-2xl">
      <EmptyState
        icon={<Loader2 size={18} className={cn(project.status === 'processing' && 'animate-spin')} />}
        title={project.status === 'failed' ? 'L’analyse n’a pas abouti' : 'Analyse en cours'}
        description={
          project.status === 'failed'
            ? job?.errors[0]?.message ?? 'Le traitement a été interrompu.'
            : `Le rapport sera disponible à la fin du traitement (${Math.round((job?.progress ?? 0) * 100)} %).`
        }
        action={<LinkButton href={`/projects/${project.id}/processing`} variant="primary">Suivre le traitement</LinkButton>}
      />
    </Card>
  );
}
