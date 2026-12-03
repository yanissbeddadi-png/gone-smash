'use client';

import { Clock, Star } from 'lucide-react';
import Link from 'next/link';
import { Progress } from '@/components/ui/misc';
import { useJob } from '@/hooks/use-projects';
import { cn } from '@/lib/cn';
import { formatRelative, formatTime } from '@/lib/format';
import { analysisProvider } from '@/services/analysis/analysis-service';
import { toggleFavorite } from '@/services/projects/project-service';
import type { Project } from '@/types';
import { Artwork } from './artwork';
import { StatusBadge } from './status-badge';

export function projectHref(p: Project) {
  return p.status === 'completed' ? `/projects/${p.id}/report` : `/projects/${p.id}/processing`;
}

export function ProjectCard({ project }: { project: Project }) {
  const job = useJob(project.id);
  const analysis = project.status === 'completed' ? analysisProvider.getAnalysis(project) : null;
  return (
    <article className="group relative flex flex-col rounded-xl border border-line bg-card p-4 shadow-card transition-colors hover:border-line-strong hover:bg-card-hover">
      <div className="flex items-start gap-3">
        <Artwork hue={project.track.artworkHue} title={project.name} size={56} />
        <div className="min-w-0 flex-1">
          <h3 className="truncate text-sm font-semibold text-fg">
            <Link href={projectHref(project)} className="after:absolute after:inset-0 after:rounded-xl focus-visible:outline-none">
              {project.name}
            </Link>
          </h3>
          <p className="truncate text-xs text-fg-muted">{project.track.artist}</p>
          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            <StatusBadge status={project.status} />
            {project.isDemoSeed && <span className="text-2xs text-fg-faint">Démo</span>}
          </div>
        </div>
        <button
          type="button"
          onClick={() => toggleFavorite(project.id)}
          aria-label={project.favorite ? 'Retirer des favoris' : 'Ajouter aux favoris'}
          aria-pressed={project.favorite}
          className="relative z-10 rounded-md p-1 text-fg-faint transition-colors hover:text-warning focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70"
        >
          <Star size={15} className={cn(project.favorite && 'fill-warning text-warning')} />
        </button>
      </div>
      <div className="mt-4 border-t border-line-soft pt-3">
        {analysis ? (
          <dl className="grid grid-cols-3 gap-2 text-xs">
            <div>
              <dt className="text-2xs text-fg-faint">Tempo</dt>
              <dd className="font-mono text-fg">{analysis.overview.bpm.value}</dd>
            </div>
            <div>
              <dt className="text-2xs text-fg-faint">Tonalité</dt>
              <dd className="truncate font-mono text-fg">{analysis.overview.key.value}</dd>
            </div>
            <div>
              <dt className="text-2xs text-fg-faint">Durée</dt>
              <dd className="font-mono text-fg">{formatTime(analysis.overview.duration)}</dd>
            </div>
          </dl>
        ) : job && (project.status === 'processing' || project.status === 'queued') ? (
          <div>
            <div className="mb-1.5 flex justify-between text-2xs text-fg-muted">
              <span>{job.stages.find((s) => s.status === 'running')?.label ?? 'En attente'}</span>
              <span className="font-mono">{Math.round(job.progress * 100)} %</span>
            </div>
            <Progress value={job.progress} label={`Progression de ${project.name}`} />
          </div>
        ) : (
          <p className="text-xs text-danger">{job?.errors[0]?.message ?? 'Traitement interrompu.'}</p>
        )}
        <p className="mt-3 flex items-center gap-1 text-2xs text-fg-faint">
          <Clock size={11} /> {formatRelative(project.updatedAt)}
        </p>
      </div>
    </article>
  );
}
