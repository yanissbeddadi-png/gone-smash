'use client';

import { AlertTriangle, ArrowLeft, ChevronDown, FlaskConical, Loader2, RefreshCw, Rocket, Server, Settings2, Timer } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import { PeaksSvg } from '@/components/audio/peaks-svg';
import { PageContainer, PageHeader } from '@/components/layout/page-header';
import { Artwork } from '@/components/projects/artwork';
import { Badge } from '@/components/ui/badge';
import { Button, LinkButton } from '@/components/ui/button';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { EmptyState, Skeleton } from '@/components/ui/misc';
import { Switch } from '@/components/ui/switch';
import { defaultConfig } from '@/data/mock/seed-projects';
import { genreOptions } from '@/data/mock/profiles';
import { useHydrated } from '@/hooks/use-projects';
import { cn } from '@/lib/cn';
import { formatBytes, formatTime } from '@/lib/format';
import { hashString } from '@/lib/random';
import { stageDuration, STAGE_DEFS } from '@/services/jobs/stages';
import { describeError, ApiError } from '@/services/api/client';
import { createBackendProjectFromDraft, createProjectFromDraft, type LaunchPhase } from '@/services/projects/project-service';
import { currentApiUrl, useConnectionStore } from '@/store/connection-store';
import { useDraftStore } from '@/store/draft-store';
import type { AdvancedOptionKey, AnalysisConfig, AnalysisDepth, TrackType } from '@/types';
import { StepIndicator } from './step-indicator';

const trackTypes: { value: TrackType; label: string; description: string }[] = [
  {
    value: 'full_track',
    label: 'Morceau complet',
    description: 'Mix final avec voix et instruments.',
  },
  {
    value: 'instrumental',
    label: 'Instrumental',
    description: 'Sans voix : modules vocaux désactivés.',
  },
  { value: 'a_cappella', label: 'A cappella', description: 'Voix seule.' },
  {
    value: 'beat',
    label: 'Beat / prod',
    description: 'Instrumental destiné à être rappé ou chanté.',
  },
];

const depths: { value: AnalysisDepth; label: string; description: string }[] = [
  {
    value: 'complete',
    label: 'Complète',
    description: 'Tous les modules, précision maximale.',
  },
  {
    value: 'standard',
    label: 'Standard',
    description: 'Modules principaux, plus rapide.',
  },
  {
    value: 'quick',
    label: 'Rapide',
    description: 'Aperçu : tempo, tonalité, structure.',
  },
];

const advanced: {
  key: AdvancedOptionKey;
  label: string;
  description: string;
}[] = [
  {
    key: 'sourceSeparation',
    label: 'Séparation des sources',
    description: 'Isole voix, batterie, basse et autres instruments (stems).',
  },
  {
    key: 'detailedTiming',
    label: 'Analyse temporelle détaillée',
    description: 'Grille des temps, micro-timing et swing.',
  },
  {
    key: 'vocalAnalysis',
    label: 'Analyse vocale',
    description: 'Tessiture, flow, placement, techniques.',
  },
  {
    key: 'lyricsAnalysis',
    label: 'Analyse textuelle',
    description: 'Transcription, rimes, thèmes.',
  },
  {
    key: 'acousticAnalysis',
    label: 'Analyse acoustique',
    description: 'Descripteurs spectraux et énergie.',
  },
  {
    key: 'productionAnalysis',
    label: 'Analyse de la production',
    description: 'Instruments, traitements, densité.',
  },
];

const noVoice: AdvancedOptionKey[] = ['vocalAnalysis', 'lyricsAnalysis'];

function RadioCards<T extends string>({
  name,
  value,
  onChange,
  options,
  columns,
}: {
  name: string;
  value: T;
  onChange: (v: T) => void;
  options: { value: T; label: string; description: string }[];
  columns: string;
}) {
  return (
    <div role="radiogroup" aria-label={name} className={cn('grid gap-2', columns)}>
      {options.map((o) => {
        const checked = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={checked}
            onClick={() => onChange(o.value)}
            className={cn(
              'rounded-xl border p-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70',
              checked ? 'border-accent/70 bg-accent/[0.07]' : 'border-line bg-bg-2/50 hover:border-line-strong',
            )}
          >
            <span className="flex items-center gap-2 text-sm font-medium">
              <span className={cn('flex h-3.5 w-3.5 items-center justify-center rounded-full border', checked ? 'border-accent' : 'border-line-strong')}>
                {checked && <span className="h-1.5 w-1.5 rounded-full bg-accent" />}
              </span>
              {o.label}
            </span>
            <span className="mt-1 block pl-[22px] text-xs text-fg-muted">{o.description}</span>
          </button>
        );
      })}
    </div>
  );
}

export function ConfigureView() {
  const router = useRouter();
  const hydrated = useHydrated();
  const draft = useDraftStore((s) => s.draft);
  const savedConfig = useDraftStore((s) => s.config);
  const [config, setConfig] = useState<AnalysisConfig>(savedConfig ?? defaultConfig);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [launching, setLaunching] = useState(false);
  const importMode = useConnectionStore((s) => s.importMode);
  const apiMode = importMode === 'api';
  const [phase, setPhase] = useState<LaunchPhase | null>(null);
  const [uploadRatio, setUploadRatio] = useState(0);
  const [launchError, setLaunchError] = useState<{
    message: string;
    unreachable: boolean;
    requestId: string | null;
  } | null>(null);

  useEffect(() => {
    if (savedConfig) setConfig(savedConfig);
  }, [savedConfig]);

  const update = (patch: Partial<AnalysisConfig>) => {
    const next = { ...config, ...patch };
    setConfig(next);
    useDraftStore.getState().setConfig(next);
  };

  const setType = (trackType: TrackType) => {
    const options = { ...config.options };
    if (trackType === 'instrumental' || trackType === 'beat') noVoice.forEach((k) => (options[k] = false));
    else if (config.trackType === 'instrumental' || config.trackType === 'beat') noVoice.forEach((k) => (options[k] = true));
    update({ trackType, options });
  };

  const estimate = useMemo(() => STAGE_DEFS.filter((d) => !d.requires || config.options[d.requires]).reduce((s, d) => s + stageDuration(d.id, config), 0) / 1000, [config]);
  const enabledCount = Object.values(config.options).filter(Boolean).length;

  if (!hydrated) {
    return (
      <PageContainer className="max-w-4xl">
        <Skeleton className="h-10 w-64" />
        <Skeleton className="mt-6 h-40" />
        <Skeleton className="mt-6 h-64" />
      </PageContainer>
    );
  }

  if (!draft) {
    return (
      <PageContainer className="max-w-4xl">
        <Card className="mt-6">
          <EmptyState
            icon={<Settings2 size={18} />}
            title="Aucun fichier à configurer"
            description="Importez d’abord un morceau : la configuration s’applique au fichier en attente."
            action={
              <LinkButton href="/analyze/new" variant="primary">
                Importer un fichier
              </LinkButton>
            }
          />
        </Card>
      </PageContainer>
    );
  }

  const launch = async () => {
    setLaunching(true);
    setLaunchError(null);
    if (!apiMode) {
      const project = createProjectFromDraft(draft, config);
      useDraftStore.getState().setDraft(null);
      router.push(`/projects/${project.id}/processing`);
      return;
    }
    // Mode API : envoi réel au backend. Aucune réussite simulée en cas d'échec.
    try {
      setUploadRatio(0);
      const project = await createBackendProjectFromDraft(draft, config, {
        onPhase: setPhase,
        onUploadProgress: setUploadRatio,
      });
      useDraftStore.getState().setDraft(null);
      router.push(`/projects/${project.id}/processing`);
    } catch (e) {
      setLaunchError({
        message: describeError(e),
        unreachable: e instanceof ApiError && e.unreachable,
        requestId: e instanceof ApiError ? e.requestId : null,
      });
      setLaunching(false);
      setPhase(null);
    }
  };
  const phaseLabel: Record<LaunchPhase, string> = {
    project: 'Création du projet…',
    upload: `Envoi du fichier… ${Math.round(uploadRatio * 100)} %`,
    job: 'Démarrage du traitement…',
  };

  const voiceless = config.trackType === 'instrumental' || config.trackType === 'beat';

  return (
    <PageContainer className="max-w-4xl">
      <PageHeader
        eyebrow={<StepIndicator current={2} />}
        title="Configuration de l’analyse"
        description="Choisissez ce que SONAR doit examiner. Les réglages par défaut conviennent à la plupart des morceaux."
      />

      <Card className="mt-6 p-4">
        <div className="flex items-center gap-4">
          <Artwork hue={hashString(draft.title) % 360} title={draft.title} size={56} />
          <div className="min-w-0 flex-1">
            <p className="truncate font-medium">{draft.title}</p>
            <p className="truncate text-xs text-fg-muted">
              {draft.artist || 'Artiste inconnu'} · {formatTime(draft.metadata.duration)} · {draft.metadata.format.toUpperCase()} · {formatBytes(draft.metadata.fileSize)}
            </p>
            <div className="mt-2 h-8">
              <PeaksSvg peaks={draft.peaks} />
            </div>
          </div>
        </div>
      </Card>

      <div className="mt-6 space-y-6">
        <Card>
          <CardHeader title="Type de contenu" />
          <CardBody>
            <RadioCards name="Type de contenu" value={config.trackType} onChange={setType} options={trackTypes} columns="sm:grid-cols-2" />
          </CardBody>
        </Card>

        <div className="grid gap-6 md:grid-cols-2">
          <Card>
            <CardHeader title="Genre" description="Guide les modèles ; la détection automatique est recommandée." />
            <CardBody>
              <label htmlFor="genre" className="sr-only">
                Genre
              </label>
              <div className="relative">
                <select id="genre" className="input appearance-none pr-9" value={config.genre} onChange={(e) => update({ genre: e.target.value })}>
                  {genreOptions.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.label}
                    </option>
                  ))}
                </select>
                <ChevronDown size={14} className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-fg-muted" />
              </div>
            </CardBody>
          </Card>
          <Card>
            <CardHeader title="Profondeur d’analyse" />
            <CardBody>
              <RadioCards name="Profondeur d’analyse" value={config.depth} onChange={(depth) => update({ depth })} options={depths} columns="grid-cols-1" />
            </CardBody>
          </Card>
        </div>

        <Card>
          <button
            type="button"
            onClick={() => setShowAdvanced((v) => !v)}
            aria-expanded={showAdvanced}
            aria-controls="advanced-options"
            className="flex w-full items-center justify-between px-5 py-4 text-left"
          >
            <span>
              <span className="block text-sm font-semibold">Options avancées</span>
              <span className="mt-0.5 block text-xs text-fg-muted">
                {enabledCount} module(s) sur {advanced.length} activé(s)
              </span>
            </span>
            <ChevronDown size={16} className={cn('text-fg-muted transition-transform', showAdvanced && 'rotate-180')} />
          </button>
          {showAdvanced && (
            <div id="advanced-options" className="space-y-4 border-t border-line-soft px-5 py-5">
              {advanced.map((o) => (
                <Switch
                  key={o.key}
                  label={o.label}
                  description={voiceless && noVoice.includes(o.key) ? `${o.description} Indisponible pour un contenu sans voix.` : o.description}
                  checked={config.options[o.key]}
                  disabled={voiceless && noVoice.includes(o.key)}
                  onChange={(v) => update({ options: { ...config.options, [o.key]: v } })}
                />
              ))}
              <div className="rounded-lg border border-warning/20 bg-warning/[0.04] p-3">
                <Switch
                  label="Simuler une erreur de module (démo)"
                  description="Fait échouer le module Paroles pendant le traitement simulé, pour tester l’affichage des erreurs et la relance."
                  checked={config.simulateFailure}
                  disabled={!config.options.lyricsAnalysis}
                  onChange={(v) => update({ simulateFailure: v })}
                />
              </div>
            </div>
          )}
        </Card>

        <div className="flex flex-col gap-3 rounded-xl border border-line bg-bg-2/60 p-4 sm:flex-row sm:items-center sm:justify-between">
          {apiMode ? (
            <div className="flex items-center gap-3 text-xs text-fg-muted">
              <Server size={15} />
              <span>Envoi au backend SONAR ({currentApiUrl()})</span>
              <Badge tone="success">Traitement serveur</Badge>
            </div>
          ) : (
            <div className="flex items-center gap-3 text-xs text-fg-muted">
              <Timer size={15} />
              <span>Durée de la simulation : ~{Math.round(estimate)} s</span>
              <Badge tone="demo">
                <FlaskConical size={11} /> Traitement simulé
              </Badge>
            </div>
          )}
          <div className="flex flex-col-reverse gap-2 sm:flex-row">
            <LinkButton href="/analyze/new" variant="ghost" leftIcon={<ArrowLeft size={15} />}>
              Retour
            </LinkButton>
            <Button
              variant="primary"
              onClick={() => void launch()}
              disabled={launching}
              leftIcon={launching ? <Loader2 size={15} className="animate-spin" /> : launchError ? <RefreshCw size={15} /> : <Rocket size={15} />}
            >
              {launching && phase ? phaseLabel[phase] : launchError ? 'Réessayer' : apiMode ? 'Envoyer et traiter' : 'Lancer l’analyse'}
            </Button>
          </div>
        </div>
        {apiMode && launching && phase === 'upload' && (
          <div
            className="h-1.5 overflow-hidden rounded-full bg-bg-3"
            role="progressbar"
            aria-label="Envoi du fichier"
            aria-valuenow={Math.round(uploadRatio * 100)}
            aria-valuemin={0}
            aria-valuemax={100}
          >
            <div className="h-full bg-accent transition-[width]" style={{ width: `${Math.round(uploadRatio * 100)}%` }} />
          </div>
        )}
        {launchError && (
          <div role="alert" className="flex items-start gap-3 rounded-xl border border-danger/30 bg-danger/[0.06] px-4 py-3 text-sm">
            <AlertTriangle size={16} className="mt-0.5 shrink-0 text-danger" />
            <div className="space-y-1">
              <p className="font-medium text-fg">Le fichier n’a pas pu être traité par le backend.</p>
              <p className="text-fg-muted">{launchError.message}</p>
              {launchError.unreachable && (
                <p className="text-xs text-fg-faint">
                  Démarrez le backend (<code>docker compose up</code> dans <code>sonar/infra</code>), vérifiez l’URL dans{' '}
                  <Link className="underline" href="/settings">
                    Paramètres
                  </Link>
                  , ou repassez en mode démo.
                </p>
              )}
              {launchError.requestId && <p className="text-xs text-fg-faint">Référence : {launchError.requestId}</p>}
            </div>
          </div>
        )}
        {apiMode && (
          <p className="text-xs leading-relaxed text-fg-faint">
            Le backend vérifie le format, lit les métadonnées (ffprobe), mesure le signal et la loudness (ffmpeg) et prépare l’audio pour de futurs moteurs. Il ne produit
            <strong className="font-medium text-fg-muted"> aucune analyse musicale</strong> (tempo, tonalité, genre, stems…) : ces modules restent des exemples de démonstration.
          </p>
        )}
      </div>
    </PageContainer>
  );
}
