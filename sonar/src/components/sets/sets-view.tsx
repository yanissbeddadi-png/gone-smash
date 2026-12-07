'use client';

import { AlertTriangle, ArrowDown, ArrowUp, Disc3, Download, ListMusic, Loader2, Trash2, Upload, Wand2 } from 'lucide-react';
import Link from 'next/link';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { PageContainer, PageHeader } from '@/components/layout/page-header';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { EmptyState, Progress } from '@/components/ui/misc';
import { Segmented } from '@/components/ui/segmented';
import { useHydrated } from '@/hooks/use-projects';
import { downbeatLabel, formatClock, isAudioFile, move, retryDelayMs, trackPhase, xmlFileName } from '@/lib/sets';
import { ApiError, describeError } from '@/services/api/client';
import { sonarApi } from '@/services/api/sonar-api';
import { setsApi } from '@/services/api/sets-api';
import { currentApiUrl, useConnectionStore } from '@/store/connection-store';
import { useSetsStore } from '@/store/sets-store';
import { toast } from '@/store/toast-store';
import type { BuiltSet, SetShape, SetTrackState, SetTransition } from '@/types/sets';

const SHAPES: { value: SetShape; label: string; title: string }[] = [
  { value: 'rise', label: 'Montée', title: 'Du plus calme au plus intense' },
  { value: 'wave', label: 'Vague', title: 'Montée jusqu’aux trois quarts, puis redescente' },
  { value: 'free', label: 'Libre', title: 'Seulement tempo et tonalité' },
];

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Appel avec nouvel essai après un 429 (limite de requêtes du backend). */
async function withRetry<T>(fn: () => Promise<T>, tries = 4): Promise<T> {
  for (let i = 0; ; i++) {
    try {
      return await fn();
    } catch (e) {
      if (!(e instanceof ApiError) || e.status !== 429 || i >= tries) throw e;
      await sleep(retryDelayMs(e.details));
    }
  }
}

export function SetsView() {
  const hydrated = useHydrated();
  const importMode = useConnectionStore((s) => s.importMode);
  if (!hydrated) return <PageContainer><p className="text-sm text-fg-muted">Chargement…</p></PageContainer>;
  if (importMode !== 'api') {
    return (
      <PageContainer>
        <PageHeader title="Sets DJ" description="Préparez un set à partir de vos morceaux : ordre, transitions et export rekordbox." />
        <Card className="mt-6">
          <CardBody>
            <p className="text-sm text-fg">
              Le constructeur de sets a besoin du <strong>backend SONAR</strong> (analyse réelle des morceaux). Le mode
              démonstration n’analyse pas vos fichiers.
            </p>
            <Link href="/settings" className="mt-3 inline-block text-sm text-accent underline">
              Choisir « Backend SONAR » dans Paramètres
            </Link>
          </CardBody>
        </Card>
      </PageContainer>
    );
  }
  return <SetsBuilder />;
}

function SetsBuilder() {
  const s = useSetsStore();
  const [states, setStates] = useState<Record<string, SetTrackState>>({});
  const [uploading, setUploading] = useState<{ name: string; index: number; total: number; ratio: number } | null>(null);
  const [building, setBuilding] = useState(false);
  const [exporting, setExporting] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const refresh = useCallback(async () => {
    const ids = useSetsStore.getState().audioIds;
    if (!ids.length) return setStates({});
    try {
      const r = await setsApi.tracks(currentApiUrl(), ids);
      setStates(Object.fromEntries(r.items.map((t) => [t.id, t])));
    } catch {
      /* hors ligne : on réessaie au prochain tour */
    }
  }, []);

  const analyzing = s.audioIds.some((id) => trackPhase(states[id]) === 'analyzing');
  useEffect(() => {
    void refresh();
  }, [refresh, s.audioIds.length]);
  useEffect(() => {
    if (!analyzing) return;
    const t = setInterval(() => void refresh(), 4000);
    return () => clearInterval(t);
  }, [analyzing, refresh]);

  async function ensureProject(base: string): Promise<string> {
    const id = useSetsStore.getState().projectId;
    if (id) {
      try {
        await sonarApi.getProject(base, id);
        return id;
      } catch (e) {
        if (!(e instanceof ApiError) || e.status !== 404) throw e;
      }
    }
    const p = await withRetry(() => sonarApi.createProject(base, { name: 'Sets DJ', description: 'Morceaux importés pour le constructeur de sets' }));
    s.setProjectId(p.id);
    return p.id;
  }

  async function addFiles(list: FileList | null) {
    if (!list?.length) return;
    const base = currentApiUrl();
    const files = Array.from(list).filter((f) => isAudioFile(f.name));
    const skipped = list.length - files.length;
    if (skipped) toast({ tone: 'warning', title: `${skipped} fichier(s) ignoré(s)`, description: 'Formats acceptés : MP3, WAV, FLAC.' });
    let added = 0;
    try {
      const projectId = await ensureProject(base);
      for (const [i, f] of files.entries()) {
        const fp = `${f.name}:${f.size}`;
        if (useSetsStore.getState().fingerprints[fp]) continue;
        setUploading({ name: f.name, index: i + 1, total: files.length, ratio: 0 });
        try {
          const a = await withRetry(() =>
            sonarApi.uploadAudio(base, projectId, f, f.name, { onProgress: (ratio) => setUploading((u) => (u ? { ...u, ratio } : u)) }),
          );
          await withRetry(() => sonarApi.startJob(base, projectId, a.id));
          useSetsStore.getState().addTrack(a.id, fp);
          added++;
        } catch (e) {
          toast({ tone: 'error', title: `Échec pour ${f.name}`, description: describeError(e) });
        }
      }
    } catch (e) {
      toast({ tone: 'error', title: 'Import impossible', description: describeError(e) });
    } finally {
      setUploading(null);
      if (inputRef.current) inputRef.current.value = '';
    }
    if (added) toast({ tone: 'success', title: `${added} morceau(x) envoyé(s)`, description: 'Analyse en cours sur le serveur.' });
    void refresh();
  }

  async function build(order: string[] | null) {
    setBuilding(true);
    try {
      const st = useSetsStore.getState();
      const built = await setsApi.build(currentApiUrl(), { audioIds: st.audioIds, ...st.options, order });
      st.setBuilt(built);
      st.setOrder(order);
    } catch (e) {
      toast({ tone: 'error', title: 'Construction impossible', description: describeError(e) });
    } finally {
      setBuilding(false);
    }
  }

  async function exportXml() {
    const st = useSetsStore.getState();
    if (!st.built) return;
    setExporting(true);
    try {
      const xml = await setsApi.rekordbox(currentApiUrl(), {
        audioIds: st.audioIds,
        ...st.options,
        order: st.built.tracks.map((t) => t.id),
        musicFolder: st.musicFolder,
        name: st.setName,
      });
      const url = URL.createObjectURL(new Blob([xml], { type: 'application/xml' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = xmlFileName(st.setName);
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (e) {
      toast({ tone: 'error', title: 'Export impossible', description: describeError(e) });
    } finally {
      setExporting(false);
    }
  }

  const ready = s.audioIds.filter((id) => trackPhase(states[id]) === 'ready');
  const nameOf = (id: string) => states[id]?.name ?? s.built?.tracks.find((t) => t.id === id)?.name ?? id.slice(0, 8);

  return (
    <PageContainer>
      <PageHeader
        title="Sets DJ"
        description="Déposez vos morceaux : SONAR les analyse, propose un ordre et une fiche par transition, puis exporte le set pour rekordbox (DDJ-FLX4)."
        actions={
          <>
            <input
              ref={inputRef}
              type="file"
              multiple
              accept=".mp3,.wav,.flac,audio/mpeg,audio/wav,audio/flac"
              className="hidden"
              onChange={(e) => void addFiles(e.target.files)}
              data-testid="sets-file-input"
            />
            <Button variant="primary" leftIcon={<Upload className="h-4 w-4" />} disabled={!!uploading} onClick={() => inputRef.current?.click()}>
              Ajouter des morceaux
            </Button>
          </>
        }
      />

      {uploading && (
        <Card className="mt-6">
          <CardBody>
            <p className="mb-2 text-sm text-fg">
              Envoi {uploading.index}/{uploading.total} : {uploading.name}
            </p>
            <Progress value={uploading.ratio * 100} label="Envoi du fichier" />
          </CardBody>
        </Card>
      )}

      <div className="mt-6 grid gap-6 xl:grid-cols-[minmax(0,1fr)_380px]">
        <Card>
          <CardHeader
            icon={<ListMusic className="h-4 w-4" />}
            title={`Morceaux (${s.audioIds.length})`}
            description={analyzing ? 'Analyse en cours… la liste se met à jour seule.' : `${ready.length} prêt(s) pour le set`}
          />
          <CardBody>
            {s.audioIds.length === 0 ? (
              <EmptyState
                icon={<Disc3 className="h-6 w-6" />}
                title="Aucun morceau"
                description="Ajoutez les fichiers du set (MP3, WAV, FLAC), depuis le dossier de musique que rekordbox utilisera."
              />
            ) : (
              <TrackTable ids={s.audioIds} states={states} onRemove={(id) => s.removeTrack(id)} />
            )}
          </CardBody>
        </Card>

        <Card>
          <CardHeader icon={<Wand2 className="h-4 w-4" />} title="Construire le set" description="Réglages facultatifs" />
          <CardBody className="space-y-4">
            <div>
              <p className="mb-1.5 text-xs text-fg-muted">Forme d’énergie</p>
              <Segmented ariaLabel="Forme d’énergie" value={s.options.shape} onChange={(shape) => s.setOptions({ shape })} options={SHAPES} />
            </div>
            <TrackSelect label="Morceau d’ouverture" value={s.options.openerId} ids={ready} nameOf={nameOf} onChange={(openerId) => s.setOptions({ openerId })} />
            <TrackSelect label="Morceau de clôture" value={s.options.closerId} ids={ready} nameOf={nameOf} onChange={(closerId) => s.setOptions({ closerId })} />
            <Button
              variant="primary"
              className="w-full"
              disabled={ready.length < 2 || building}
              leftIcon={building ? <Loader2 className="h-4 w-4 animate-spin" /> : <Wand2 className="h-4 w-4" />}
              onClick={() => void build(null)}
            >
              Construire le set
            </Button>
            {ready.length < 2 && <p className="text-xs text-fg-muted">Il faut au moins deux morceaux analysés.</p>}
          </CardBody>
        </Card>
      </div>

      {s.built && (
        <SetResult
          built={s.built}
          busy={building}
          onMove={(i, d) => void build(move(s.built!.tracks.map((t) => t.id), i, d))}
          exportPanel={
            <ExportPanel
              folder={s.musicFolder}
              name={s.setName}
              onFolder={s.setMusicFolder}
              onName={s.setSetName}
              busy={exporting}
              onExport={() => void exportXml()}
            />
          }
        />
      )}
    </PageContainer>
  );
}

function TrackSelect({
  label,
  value,
  ids,
  nameOf,
  onChange,
}: {
  label: string;
  value: string | null;
  ids: string[];
  nameOf: (id: string) => string;
  onChange: (v: string | null) => void;
}) {
  return (
    <label className="block text-xs text-fg-muted">
      {label}
      <select
        className="mt-1.5 h-9 w-full rounded-lg border border-line bg-bg-2 px-2 text-sm text-fg"
        value={value ?? ''}
        onChange={(e) => onChange(e.target.value || null)}
      >
        <option value="">Choisi par SONAR</option>
        {ids.map((id) => (
          <option key={id} value={id}>
            {nameOf(id)}
          </option>
        ))}
      </select>
    </label>
  );
}

function TrackTable({ ids, states, onRemove }: { ids: string[]; states: Record<string, SetTrackState>; onRemove: (id: string) => void }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[560px] text-sm" data-testid="sets-tracks">
        <thead>
          <tr className="text-left text-2xs uppercase tracking-wide text-fg-subtle">
            <th className="py-2 pr-3 font-medium">Morceau</th>
            <th className="py-2 pr-3 font-medium">État</th>
            <th className="py-2 pr-3 font-medium">BPM</th>
            <th className="py-2 pr-3 font-medium">Tonalité</th>
            <th className="py-2 pr-3 font-medium">Premier temps</th>
            <th className="py-2 font-medium sr-only">Actions</th>
          </tr>
        </thead>
        <tbody>
          {ids.map((id) => {
            const t = states[id];
            const phase = trackPhase(t);
            const db = downbeatLabel(t?.meterLevel);
            return (
              <tr key={id} className="border-t border-line">
                <td className="max-w-[260px] truncate py-2 pr-3 text-fg" title={t?.name}>
                  {t?.name ?? '…'}
                </td>
                <td className="py-2 pr-3">
                  {phase === 'ready' && <Badge tone="success">Prêt</Badge>}
                  {phase === 'analyzing' && (
                    <Badge tone="accent">
                      <Loader2 className="h-3 w-3 animate-spin" /> Analyse
                    </Badge>
                  )}
                  {phase === 'failed' && <Badge tone="danger">Tempo indéterminé</Badge>}
                  {phase === 'missing' && <Badge tone="danger">Introuvable</Badge>}
                </td>
                <td className="py-2 pr-3 tabular-nums text-fg">
                  {t?.bpm ? t.bpm.toFixed(1) : '—'}
                  {t?.bpm && t.gridOk === false && <span className="ml-1 text-2xs text-warning" title="Grille des temps irrégulière">⚠</span>}
                </td>
                <td className="py-2 pr-3 text-fg">{t?.camelot ? `${t.camelot} · ${t.keyName ?? ''}` : phase === 'ready' ? 'Indéterminée' : '—'}</td>
                <td className="py-2 pr-3">{phase === 'ready' ? <Badge tone={db.tone}>{db.text}</Badge> : '—'}</td>
                <td className="py-2 text-right">
                  <Button variant="ghost" size="icon-sm" aria-label={`Retirer ${t?.name ?? 'le morceau'}`} onClick={() => onRemove(id)}>
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function SetResult({
  built,
  busy,
  onMove,
  exportPanel,
}: {
  built: BuiltSet;
  busy: boolean;
  onMove: (i: number, delta: number) => void;
  exportPanel: React.ReactNode;
}) {
  const byPair = useMemo(() => new Map(built.transitions.map((t) => [t.fromId, t])), [built]);
  return (
    <section className="mt-8" aria-label="Set proposé" data-testid="sets-result">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-fg">Set proposé</h2>
          <p className="text-sm text-fg-muted">
            {built.tracks.length} morceaux · durée estimée {formatClock(built.durationSeconds)} ·{' '}
            {built.needsCheckCount ? `${built.needsCheckCount} transition(s) à vérifier` : 'aucune transition à vérifier'}
          </p>
        </div>
        {busy && <Loader2 className="h-5 w-5 animate-spin text-fg-muted" aria-label="Recalcul" />}
      </div>
      {built.excluded.length > 0 && (
        <p className="mt-3 text-sm text-warning">
          Écartés : {built.excluded.map((e) => `${e.name} (${e.reason})`).join(' ; ')}
        </p>
      )}
      <div className="mt-6 grid gap-6 xl:grid-cols-[minmax(0,1fr)_380px]">
        <ol className="space-y-3">
          {built.tracks.map((t, i) => {
            const tr = byPair.get(t.id);
            const db = downbeatLabel(t.meterLevel);
            return (
              <li key={t.id}>
                <Card className="flex items-center gap-3 px-4 py-3">
                  <span className="w-6 text-right text-sm font-semibold tabular-nums text-fg-muted">{t.position}</span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-fg" title={t.name}>
                      {t.name}
                    </p>
                    <p className="text-xs text-fg-muted">
                      {t.bpm.toFixed(1)} BPM · {t.camelot ?? 'tonalité ?'} · joué de {formatClock(t.playFrom)} à {formatClock(t.playUntil)}
                    </p>
                  </div>
                  <Badge tone={db.tone}>1er temps : {db.text}</Badge>
                  <div className="flex flex-col">
                    <Button variant="ghost" size="icon-sm" aria-label={`Monter ${t.name}`} disabled={i === 0 || busy} onClick={() => onMove(i, -1)}>
                      <ArrowUp className="h-3.5 w-3.5" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label={`Descendre ${t.name}`}
                      disabled={i === built.tracks.length - 1 || busy}
                      onClick={() => onMove(i, 1)}
                    >
                      <ArrowDown className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </Card>
                {tr && <TransitionCard tr={tr} from={t.name} to={built.tracks[i + 1]?.name ?? ''} />}
              </li>
            );
          })}
        </ol>
        <div>{exportPanel}</div>
      </div>
    </section>
  );
}

const DIFFICULTY_TONE = { facile: 'success', intermédiaire: 'accent', avancé: 'violet' } as const;

function TransitionCard({ tr, from, to }: { tr: SetTransition; from: string; to: string }) {
  const where = (c: SetTransition['outCue']) => (c.bar !== null ? `mesure ${c.bar + 1}, temps 1 (${formatClock(c.time)})` : formatClock(c.time));
  return (
    <div className="ml-9 border-l-2 border-dashed border-line py-3 pl-5" data-testid="transition-card">
      <div className="rounded-xl border border-line bg-bg-2 p-4">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm font-semibold text-fg">{tr.techniqueLabel}</span>
          <Badge tone={DIFFICULTY_TONE[tr.difficulty]}>{tr.difficulty}</Badge>
          {tr.technique !== 'cut' && tr.technique !== 'echo' && <Badge>{tr.lengthBars} mesures</Badge>}
          {tr.needsCheck && (
            <Badge tone="warning">
              <AlertTriangle className="h-3 w-3" /> À vérifier
            </Badge>
          )}
        </div>
        <dl className="mt-3 grid gap-x-6 gap-y-1 text-xs sm:grid-cols-2">
          <div>
            <dt className="inline text-fg-subtle">Sortie de A : </dt>
            <dd className="inline text-fg">{where(tr.outCue)}</dd>
          </div>
          <div>
            <dt className="inline text-fg-subtle">Entrée de B : </dt>
            <dd className="inline text-fg">{where(tr.inCue)}</dd>
          </div>
          <div>
            <dt className="inline text-fg-subtle">Tempo : </dt>
            <dd className="inline text-fg">{tr.pitch?.label ?? 'inconnu'}</dd>
          </div>
          <div>
            <dt className="inline text-fg-subtle">Tonalité : </dt>
            <dd className="inline text-fg">{tr.keyLabel}</dd>
          </div>
        </dl>
        <p className="mt-2 text-xs text-fg-muted">
          <span className="text-fg-subtle">Pourquoi : </span>
          {tr.reasons.join(' ; ')}
        </p>
        <details className="mt-3">
          <summary className="cursor-pointer text-xs font-medium text-accent">
            Étapes sur la FLX4 ({from} → {to})
          </summary>
          <ol className="mt-2 list-decimal space-y-1 pl-5 text-xs text-fg">
            {tr.steps.map((st) => (
              <li key={st}>{st}</li>
            ))}
          </ol>
        </details>
        {[...tr.checkReasons, ...tr.warnings].length > 0 && (
          <ul className="mt-3 space-y-1 text-xs text-warning">
            {[...tr.checkReasons, ...tr.warnings].map((w) => (
              <li key={w}>⚠ {w}</li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

function ExportPanel({
  folder,
  name,
  onFolder,
  onName,
  busy,
  onExport,
}: {
  folder: string;
  name: string;
  onFolder: (v: string) => void;
  onName: (v: string) => void;
  busy: boolean;
  onExport: () => void;
}) {
  return (
    <Card className="xl:sticky xl:top-6">
      <CardHeader icon={<Download className="h-4 w-4" />} title="Exporter pour rekordbox" description="Fichier XML à importer dans rekordbox" />
      <CardBody className="space-y-3">
        <label className="block text-xs text-fg-muted">
          Dossier de votre musique (sur ce PC)
          <input
            className="mt-1.5 h-9 w-full rounded-lg border border-line bg-bg-2 px-2 text-sm text-fg"
            value={folder}
            onChange={(e) => onFolder(e.target.value)}
            placeholder="C:/Users/vous/Music"
          />
        </label>
        <label className="block text-xs text-fg-muted">
          Nom de la playlist
          <input className="mt-1.5 h-9 w-full rounded-lg border border-line bg-bg-2 px-2 text-sm text-fg" value={name} onChange={(e) => onName(e.target.value)} />
        </label>
        <Button
          variant="primary"
          className="w-full"
          disabled={busy || !folder.trim() || !name.trim()}
          leftIcon={busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
          onClick={onExport}
        >
          Télécharger l’XML rekordbox
        </Button>
        <div className="rounded-lg bg-white/[0.03] p-3 text-xs text-fg-muted">
          <p className="font-medium text-fg">Importer dans rekordbox</p>
          <ol className="mt-1.5 list-decimal space-y-1 pl-4">
            <li>Les fichiers doivent être dans ce dossier, avec les mêmes noms que ceux envoyés.</li>
            <li>Préférences → Avancé → Base de données → « Bibliothèque rekordbox xml » : choisissez le fichier.</li>
            <li>Dans l’arborescence, « rekordbox xml » → clic droit sur la playlist → « Importer la playlist ».</li>
            <li>Chaque morceau a une grille, un hot cue A « Entrée » (vert) et B « Sortie » (rouge).</li>
            <li>Les transitions « à vérifier » : contrôlez au casque que les repères tombent sur le 1 de la mesure.</li>
          </ol>
        </div>
      </CardBody>
    </Card>
  );
}
