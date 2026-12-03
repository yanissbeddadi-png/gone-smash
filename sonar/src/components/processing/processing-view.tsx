'use client';

import { AlertTriangle, ArrowRight, Ban, CheckCircle2, Circle, CircleSlash, Cpu, FlaskConical, Gauge, Loader2, RotateCcw, Sparkles, XCircle } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useProjectContext } from '@/components/projects/project-context';
import { Badge } from '@/components/ui/badge';
import { Button, LinkButton } from '@/components/ui/button';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { OriginBadge } from '@/components/ui/data-badges';
import { Progress } from '@/components/ui/misc';
import { Tooltip } from '@/components/ui/tooltip';
import { moduleMeta, moduleOrder } from '@/config/modules';
import { cn } from '@/lib/cn';
import { cancelJob, retryJob } from '@/services/jobs/job-controller';
import type { JobStage, StageStatus } from '@/types';

const stageIcon: Record<StageStatus, { icon: typeof Circle; className: string; label: string }> = {
  pending: { icon: Circle, className: 'text-fg-faint', label: 'En attente' },
  running: { icon: Loader2, className: 'text-accent animate-spin', label: 'En cours' },
  completed: { icon: CheckCircle2, className: 'text-success', label: 'Terminé' },
  failed: { icon: XCircle, className: 'text-danger', label: 'Échec' },
  skipped: { icon: CircleSlash, className: 'text-fg-faint', label: 'Ignoré' },
};

function useElapsed(start?: string, end?: string) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!start || end) return;
    const t = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(t);
  }, [start, end]);
  if (!start) return 0;
  return Math.max(0, ((end ? new Date(end).getTime() : now) - new Date(start).getTime()) / 1000);
}

function StageRow({ stage }: { stage: JobStage }) {
  const meta = stageIcon[stage.status];
  const Icon = meta.icon;
  const secs = stage.startedAt && stage.finishedAt ? (new Date(stage.finishedAt).getTime() - new Date(stage.startedAt).getTime()) / 1000 : null;
  return (
    <li className={cn('flex gap-3 rounded-lg px-3 py-3', stage.status === 'running' && 'bg-accent/[0.05]', stage.status === 'failed' && 'bg-danger/[0.05]')}>
      <Icon size={16} className={cn('mt-0.5 shrink-0', meta.className)} aria-label={meta.label} />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className={cn('text-sm font-medium', stage.status === 'skipped' && 'text-fg-muted line-through decoration-fg-faint')}>{stage.label}</span>
          {stage.executedLocally ? (
            <Tooltip content="Étape réellement exécutée dans votre navigateur.">
              <Badge tone="local">
                <Cpu size={10} /> Local
              </Badge>
            </Tooltip>
          ) : (
            <Tooltip content="Étape simulée : aucun calcul audio n’est effectué, la durée est temporisée.">
              <Badge tone="demo">Simulé</Badge>
            </Tooltip>
          )}
          {secs !== null && stage.status === 'completed' && <span className="font-mono text-2xs text-fg-faint">{secs.toFixed(1)} s</span>}
        </div>
        <p className="mt-0.5 text-xs text-fg-muted">{stage.message ?? stage.description}</p>
        {stage.status === 'running' && <Progress value={stage.progress} className="mt-2" label={`Progression : ${stage.label}`} />}
      </div>
    </li>
  );
}

export function ProcessingView() {
  const { project, job } = useProjectContext();
  const elapsed = useElapsed(job?.startedAt, job?.finishedAt);
  if (!job) return <p className="text-sm text-fg-muted">Aucun traitement associé à ce projet.</p>;

  const running = job.status === 'running' || job.status === 'queued';
  const current = job.stages.find((s) => s.status === 'running');
  const moduleStages = moduleOrder.map((m) => ({ module: m, stage: job.stages.find((s) => s.module === m) }));

  return (
    <div className="space-y-6">
      <div className="flex items-start gap-3 rounded-xl border border-warning/20 bg-warning/[0.05] p-4 text-sm">
        <FlaskConical size={16} className="mt-0.5 shrink-0 text-warning" />
        <p className="text-fg-muted">
          <span className="font-medium text-fg">Simulateur de traitement (démonstration).</span> Seules les étapes marquées <span className="text-success">Local</span> traitent réellement le fichier
          (lecture, décodage, mesures). Les autres sont temporisées : aucune analyse musicale n’est calculée. Les événements suivent le même format que le futur flux du backend.
        </p>
      </div>

      <Card className="p-5">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <p className="text-2xs font-semibold uppercase tracking-wider text-fg-faint">Progression globale</p>
            <div className="mt-1 flex items-baseline gap-3">
              <span className="font-mono text-3xl font-medium" data-testid="job-progress">
                {Math.round(job.progress * 100)} %
              </span>
              <span className="text-sm text-fg-muted">
                {job.status === 'completed'
                  ? 'Analyse terminée'
                  : job.status === 'failed'
                    ? 'Traitement interrompu par une erreur'
                    : job.status === 'cancelled'
                      ? 'Traitement annulé'
                      : current
                        ? current.label
                        : 'En file d’attente…'}
              </span>
            </div>
            <p className="mt-1 font-mono text-2xs text-fg-faint">{elapsed > 0 && `Temps écoulé : ${elapsed.toFixed(0)} s`}</p>
          </div>
          <div className="flex flex-wrap gap-2">
            {running && (
              <Button variant="ghost" leftIcon={<Ban size={15} />} onClick={() => cancelJob(project.id)}>
                Annuler
              </Button>
            )}
            {(job.status === 'failed' || job.status === 'cancelled') && (
              <>
                {project.config.simulateFailure && (
                  <Button variant="secondary" leftIcon={<RotateCcw size={15} />} onClick={() => retryJob(project.id, { disableSimulatedFailure: true })}>
                    Relancer sans l’erreur simulée
                  </Button>
                )}
                <Button variant="primary" leftIcon={<RotateCcw size={15} />} onClick={() => retryJob(project.id)}>
                  Relancer
                </Button>
              </>
            )}
            {job.status === 'completed' && (
              <>
                <LinkButton href={`/projects/${project.id}/studio`} variant="secondary">
                  Ouvrir le studio
                </LinkButton>
                <LinkButton href={`/projects/${project.id}/report`} variant="primary" rightIcon={<ArrowRight size={15} />}>
                  Voir le rapport
                </LinkButton>
              </>
            )}
          </div>
        </div>
        <Progress value={job.progress} tone={job.status === 'failed' ? 'danger' : job.status === 'completed' ? 'success' : 'accent'} className="mt-4 h-2" label="Progression globale" />
      </Card>

      {job.errors.length > 0 && (
        <div role="alert" className="rounded-xl border border-danger/30 bg-danger-soft p-4">
          <div className="flex items-center gap-2 text-sm font-medium text-danger">
            <AlertTriangle size={15} /> {job.errors.length === 1 ? 'Une erreur est survenue' : `${job.errors.length} erreurs`}
          </div>
          <ul className="mt-2 space-y-1.5">
            {job.errors.map((e, i) => (
              <li key={i} className="text-sm text-fg-muted">
                <span className="font-mono text-2xs text-fg-faint">{e.code}</span> — {e.message} {e.recoverable && <span className="text-xs text-fg-faint">(relance possible)</span>}
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_380px]">
        <Card>
          <CardHeader title="Étapes de traitement" description={`${job.stages.filter((s) => s.status === 'completed').length} / ${job.stages.filter((s) => s.status !== 'skipped').length} terminées`} />
          <CardBody className="px-2 pt-2">
            <ol aria-label="Étapes">
              {job.stages.map((s) => (
                <StageRow key={s.id} stage={s} />
              ))}
            </ol>
          </CardBody>
        </Card>
        <div className="space-y-6">
          <Card>
            <CardHeader title="Premières informations" description="Au fil du traitement" icon={<Sparkles size={15} className="text-violet" />} />
            <CardBody>
              {job.insights.length === 0 ? (
                <p className="text-xs text-fg-muted">Les informations apparaîtront ici dès les premières étapes.</p>
              ) : (
                <ul className="space-y-2.5" aria-live="polite">
                  {job.insights.map((i) => (
                    <li key={i.id} className="flex animate-fade-in items-center justify-between gap-3 text-sm">
                      <span className="text-fg-muted">{i.label}</span>
                      <span className="flex items-center gap-2">
                        <span className="font-mono text-xs text-fg">{i.value}</span>
                        <OriginBadge origin={i.origin} />
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </CardBody>
          </Card>
          <Card>
            <CardHeader title="Modules d’analyse" icon={<Gauge size={15} />} />
            <CardBody>
              <ul className="grid grid-cols-2 gap-2">
                {moduleStages.map(({ module, stage }) => {
                  const Icon = moduleMeta[module].icon;
                  const st = stage?.status ?? 'pending';
                  return (
                    <li key={module} className={cn('flex items-center gap-2 rounded-lg border px-2.5 py-2 text-xs', st === 'completed' ? 'border-success/25 text-fg' : st === 'running' ? 'border-accent/40 text-fg' : st === 'failed' ? 'border-danger/40 text-danger' : 'border-line text-fg-muted')}>
                      <Icon size={13} className={cn(st === 'completed' && 'text-success', st === 'running' && 'text-accent')} />
                      <span className="truncate">{moduleMeta[module].label}</span>
                      <span className="sr-only">{stageIcon[st].label}</span>
                    </li>
                  );
                })}
              </ul>
            </CardBody>
          </Card>
        </div>
      </div>
    </div>
  );
}
