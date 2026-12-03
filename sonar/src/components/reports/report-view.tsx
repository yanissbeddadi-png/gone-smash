'use client';

import { ArrowUpRight, Brain, Gauge, ListMusic, Server, Sparkles, Wrench, Zap } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { DemoNotice } from '@/components/analysis/demo-notice';
import { EventList } from '@/components/analysis/event-list';
import { EnergyChart } from '@/components/charts/energy-chart';
import { MoodRadar, SectionDurationChart, SpectrumChart } from '@/components/charts/misc-charts';
import { useProjectContext } from '@/components/projects/project-context';
import { RequireAnalysis } from '@/components/projects/project-shell';
import { SectionTimeline } from '@/components/timeline/section-timeline';
import { TimeRefButton } from '@/components/timeline/time-ref';
import { Badge } from '@/components/ui/badge';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { ConfidenceMeter, OriginBadge, ProvenanceBadge } from '@/components/ui/data-badges';
import { moduleMeta, moduleOrder } from '@/config/modules';
import { formatBytes, formatDb, formatTime } from '@/lib/format';
import type { BackendTechnicalInfo, ConfidenceScore, DataOrigin, ProjectAnalysis } from '@/types';
import { usePlayerHotkeys } from '@/components/audio/player-bar';
import { confidenceWord, keyLabel, relationWord, stabilityWord, formatBpm, tempoLabel } from '@/lib/music';
import { MusicalAnalysisCard } from './musical-analysis-card';

function Kpi({ label, value, sub, confidence, origin }: { label: string; value: string; sub?: string; confidence?: ConfidenceScore; origin: DataOrigin }) {
  return (
    <Card className="p-4">
      <div className="flex items-center justify-between gap-2">
        <span className="text-2xs font-medium uppercase tracking-wider text-fg-faint">{label}</span>
        <OriginBadge origin={origin} />
      </div>
      <div className="mt-2 truncate font-mono text-xl font-medium text-fg" title={value}>
        {value}
      </div>
      <div className="mt-1.5 flex items-center justify-between gap-2">
        <span className="truncate text-2xs text-fg-muted">{sub}</span>
        {confidence && <ConfidenceMeter confidence={confidence} />}
      </div>
    </Card>
  );
}

function ReportContent({ a }: { a: ProjectAnalysis }) {
  const { project } = useProjectContext();
  const [selected, setSelected] = useState<string | null>(null);
  usePlayerHotkeys(a.structure.sections);
  const { overview, structure, modules } = a;
  const local = a.local;
  const remote = project.track.source.kind === 'remote';
  const measuredOrigin: DataOrigin = local?.origin ?? 'local';
  const durationOrigin: DataOrigin = local ? measuredOrigin : project.track.source.kind === 'upload' ? 'local' : remote ? 'backend' : 'demo';
  // Fichier traité par le backend : seules les valeurs réellement calculées sont affichées (jamais d'exemple).
  const na = 'Non disponible';
  const musical = remote ? project.backend?.musical : undefined;
  const tempoKpi = tempoLabel(musical);
  const keyKpi = keyLabel(musical);
  const tempoSub = (): string => {
    if (!musical) return 'Aucun rapport musical';
    const t = musical.tempo;
    if (!tempoKpi) return t.message ?? 'Confiance insuffisante';
    const parts = [t.confidence ? `Confiance ${confidenceWord[t.confidence]}` : '', t.stability ? stabilityWord[t.stability] : ''];
    if (t.ambiguous && t.alternatives.length) parts.push(`ou ${t.alternatives.map((a) => `${formatBpm(a.bpm)} (${relationWord[a.relation] ?? a.relation})`).join(' / ')}`);
    return parts.filter(Boolean).join(' · ');
  };

  return (
    <div className="space-y-6">
      <DemoNotice project={project} />

      <section aria-label="Informations du morceau" className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
        {remote ? (
          <>
            <Kpi label="Genre" value={na} sub="Aucun moteur de classification" origin="demo" />
            {musical ? (
              <>
                <Kpi label="Tempo" value={tempoKpi ?? 'Indéterminé'} sub={tempoSub()} origin="backend" />
                <Kpi
                  label="Tonalité"
                  value={keyKpi ?? 'Indéterminée'}
                  sub={keyKpi && musical.key.confidence ? `Confiance ${confidenceWord[musical.key.confidence]}` : (musical.key.message ?? 'Confiance insuffisante')}
                  origin="backend"
                />
              </>
            ) : (
              <>
                <Kpi label="Tempo" value={na} sub="Aucun rapport musical" origin="demo" />
                <Kpi label="Tonalité" value={na} sub="Aucun rapport musical" origin="demo" />
              </>
            )}
            <Kpi label="Signature" value={na} sub="Non estimée dans cette version" origin="demo" />
          </>
        ) : (
          <>
            <Kpi label="Genre" value={overview.genre.primary} sub={overview.genre.subgenres.join(' · ')} confidence={overview.genre.confidence} origin="demo" />
            <Kpi label="Tempo" value={`${overview.bpm.value} BPM`} sub="Détection du tempo" confidence={overview.bpm.confidence} origin="demo" />
            <Kpi label="Tonalité" value={overview.key.value} sub="Analyse harmonique" confidence={overview.key.confidence} origin="demo" />
            <Kpi label="Signature" value={overview.timeSignature.value} sub="Mesure" confidence={overview.timeSignature.confidence} origin="demo" />
          </>
        )}
        <Kpi label="Durée" value={formatTime(overview.duration)} sub={`${structure.sections.length} sections`} origin={durationOrigin} />
      </section>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader title="Synthèse artistique" icon={<Sparkles size={15} className="text-violet" />} action={<ProvenanceBadge provenance="ai_interpretation" />} />
          <CardBody>
            <p className="text-sm leading-relaxed text-fg-muted">{overview.artisticSummary}</p>
            <div className="mt-4 flex flex-wrap gap-1.5">
              {overview.moods.map((m) => (
                <Badge key={m} tone="violet">
                  {m}
                </Badge>
              ))}
            </div>
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Synthèse technique" icon={<Wrench size={15} className="text-accent" />} action={<ProvenanceBadge provenance="algorithmic" />} />
          <CardBody>
            <p className="text-sm leading-relaxed text-fg-muted">{overview.technicalSummary}</p>
            <ul className="mt-4 space-y-1.5">
              {overview.highlights.map((h) => (
                <li key={h} className="flex gap-2 text-xs text-fg-muted">
                  <Zap size={12} className="mt-0.5 shrink-0 text-warning" /> {h}
                </li>
              ))}
            </ul>
          </CardBody>
        </Card>
      </div>

      <Card>
        <CardHeader title="Structure temporelle" description={`Forme : ${structure.form}`} icon={<ListMusic size={15} />} action={<OriginBadge origin={structure.origin} />} />
        <CardBody>
          <SectionTimeline sections={structure.sections} duration={overview.duration} events={a.events} selectedEventId={selected} onSelectEvent={(e) => setSelected(e.id)} />
          <div className="mt-4 flex flex-wrap gap-1.5">
            {structure.sections.map((s) => (
              <TimeRefButton key={s.id} refData={{ start: s.start, end: s.end, label: s.label }} autoplay={false} />
            ))}
          </div>
        </CardBody>
      </Card>

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <Card>
          <CardHeader
            title="Courbe d’énergie"
            description={local ? 'RMS court terme calculé sur le fichier — cliquer pour se positionner.' : 'Énergie relative par section (démo) — cliquer pour se positionner.'}
            action={<OriginBadge origin={local ? measuredOrigin : 'demo'} />}
          />
          <CardBody>
            <EnergyChart data={a.energyCurve} sections={structure.sections} measured={Boolean(local)} />
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Événements remarquables" description="Sélectionner un événement pour s’y rendre." action={<OriginBadge origin="demo" />} />
          <CardBody className="max-h-[420px] overflow-y-auto">
            <EventList events={a.events} projectId={project.id} selectedId={selected} onSelect={(e) => setSelected(e.id)} />
          </CardBody>
        </Card>
      </div>

      {local && (
        <Card>
          <CardHeader
            title="Mesures objectives du fichier"
            description={local.origin === 'backend' ? 'Calculées par le backend SONAR (ffmpeg) sur le signal décodé.' : 'Calculées dans votre navigateur sur le signal décodé.'}
            icon={<Gauge size={15} className="text-success" />}
            action={<OriginBadge origin={local.origin} />}
          />
          <CardBody>
            <dl className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-6">
              {[
                ['Crête', formatDb(local.peakDbfs) + 'FS'],
                ['RMS', formatDb(local.rmsDbfs) + 'FS'],
                ['Facteur de crête', formatDb(local.crestDb)],
                ['Dispersion dynamique', formatDb(local.dynamicSpreadDb)],
                ['Corrélation stéréo', local.stereoCorrelation === null ? 'Mono' : local.stereoCorrelation.toFixed(2)],
                ['Échantillons écrêtés', `${(local.clippedRatio * 100).toFixed(3)} %`],
                ...(local.integratedLufs != null ? [['Loudness intégrée', `${local.integratedLufs.toFixed(1)} LUFS`]] : []),
                ...(local.truePeakDbtp != null ? [['True peak', `${local.truePeakDbtp.toFixed(1)} dBTP`]] : []),
                ...(local.loudnessRangeLu != null ? [['Plage de loudness', `${local.loudnessRangeLu.toFixed(1)} LU`]] : []),
              ].map(([k, v]) => (
                <div key={k}>
                  <dt className="text-2xs uppercase tracking-wider text-fg-faint">{k}</dt>
                  <dd className="mt-1 font-mono text-sm text-fg">{v}</dd>
                </div>
              ))}
            </dl>
          </CardBody>
        </Card>
      )}

      {musical && <MusicalAnalysisCard m={musical} duration={project.track.duration || overview.duration} />}

      {project.backend?.technical && <TechnicalCard info={project.backend.technical} />}

      <div className="grid gap-6 lg:grid-cols-3">
        <Card>
          <CardHeader title="Durée par section" action={<OriginBadge origin="demo" />} />
          <CardBody>
            <SectionDurationChart sections={structure.sections} />
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Profil artistique" action={<ProvenanceBadge provenance="ai_interpretation" />} />
          <CardBody>
            <MoodRadar data={modules.identity.details.moods} />
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Balance spectrale" description="Morceau vs référence du genre" action={<OriginBadge origin="demo" />} />
          <CardBody>
            <SpectrumChart data={modules.mix.details.spectralBalance} />
          </CardBody>
        </Card>
      </div>

      <section aria-labelledby="modules-title">
        <div className="mb-3 flex items-center gap-2">
          <Brain size={15} className="text-fg-muted" />
          <h2 id="modules-title" className="text-sm font-semibold">
            Modules d’analyse
          </h2>
        </div>
        {remote ? (
          <Card className="p-4">
            <p className="text-xs leading-relaxed text-fg-muted" data-testid="modules-unavailable">
              Le backend estime le tempo, la grille rythmique et la tonalité (carte « Analyse musicale »). Genre, signature rythmique, structure, production, composition, voix,
              paroles, arrangement, mixage, identité et acoustique ne sont <strong className="font-medium text-fg">pas analysés</strong> pour ce fichier : les sections
              structure, événements, synthèses et rubriques détaillées restent des données de démonstration, signalées comme telles.
            </p>
          </Card>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {moduleOrder.map((k) => {
              const m = modules[k];
              const Icon = moduleMeta[k].icon;
              return (
                <Link
                  key={k}
                  href={`/projects/${project.id}/analysis?module=${k}`}
                  className="group flex flex-col rounded-xl border border-line bg-card p-4 transition-colors hover:border-line-strong hover:bg-card-hover"
                >
                  <div className="flex items-center justify-between">
                    <span className="flex items-center gap-2 text-sm font-medium">
                      <Icon size={15} className="text-accent" /> {moduleMeta[k].label}
                    </span>
                    <ArrowUpRight size={14} className="text-fg-faint transition-colors group-hover:text-fg" />
                  </div>
                  <p className="mt-2 line-clamp-3 flex-1 text-xs leading-relaxed text-fg-muted">{m.summary}</p>
                  <div className="mt-3 flex items-center justify-between">
                    <ConfidenceMeter confidence={m.confidence} />
                    <span className="text-2xs text-fg-faint">{m.observations.length} observations</span>
                  </div>
                </Link>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}

export function ReportView() {
  return <RequireAnalysis>{(a) => <ReportContent a={a} />}</RequireAnalysis>;
}

function TechnicalCard({ info }: { info: BackendTechnicalInfo }) {
  const rows: [string, string][] = [
    ['Codec', info.codec ?? '—'],
    ['Conteneur', info.formatName ?? '—'],
    ['Fréquence', info.sampleRate ? `${info.sampleRate} Hz` : '—'],
    ['Canaux', info.channels ? String(info.channels) : '—'],
    ['Débit', info.bitrate ? `${Math.round(info.bitrate / 1000)} kb/s` : '—'],
    ['Résolution', info.bitsPerSample ? `${info.bitsPerSample} bits` : '—'],
    ['Taille', info.fileSize ? formatBytes(info.fileSize) : '—'],
    ['Loudness intégrée', info.integratedLufs != null ? `${info.integratedLufs.toFixed(1)} LUFS` : '—'],
    ['True peak', info.truePeakDbtp != null ? `${info.truePeakDbtp.toFixed(1)} dBTP` : '—'],
    ['Plage de loudness', info.loudnessRangeLu != null ? `${info.loudnessRangeLu.toFixed(1)} LU` : '—'],
    ['Audio préparé', info.analysisAudio ? `${info.analysisAudio.sampleRate} Hz · ${info.analysisAudio.channels} canal · ${formatBytes(info.analysisAudio.size)}` : '—'],
  ];
  return (
    <Card data-testid="backend-technical">
      <CardHeader
        title="Données techniques (serveur)"
        description={`Extraites par le backend SONAR${info.engine ? ` — ${info.engine}` : ''} (ffprobe, ffmpeg).`}
        icon={<Server size={15} className="text-success" />}
        action={<OriginBadge origin="backend" />}
      />
      <CardBody className="space-y-4">
        <dl className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
          {rows.map(([k, v]) => (
            <div key={k}>
              <dt className="text-2xs uppercase tracking-wider text-fg-faint">{k}</dt>
              <dd className="mt-1 font-mono text-sm text-fg">{v}</dd>
            </div>
          ))}
        </dl>
        {info.sha256 && (
          <p className="break-all font-mono text-2xs text-fg-faint">
            SHA-256 : <span className="text-fg-muted">{info.sha256}</span>
          </p>
        )}
        {info.futureEngines && info.futureEngines.length > 0 && (
          <div>
            <p className="text-2xs uppercase tracking-wider text-fg-faint">Moteurs prévus</p>
            <ul className="mt-2 flex flex-wrap gap-1.5">
              {info.futureEngines.map((e) => (
                <li key={e.id}>
                  <Badge>{e.label} — non disponible</Badge>
                </li>
              ))}
            </ul>
          </div>
        )}
      </CardBody>
    </Card>
  );
}
