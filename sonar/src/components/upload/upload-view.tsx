'use client';

import { AlertCircle, ArrowRight, FileAudio, Loader2, RefreshCw, ShieldCheck } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { WaveformPlayer } from '@/components/audio/waveform-player';
import { PageContainer, PageHeader } from '@/components/layout/page-header';
import { Button, LinkButton } from '@/components/ui/button';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { formatBytes } from '@/lib/format';
import { createId } from '@/lib/random';
import { indexedDbAudioStore } from '@/services/audio/audio-storage';
import { AudioInspectionError, inspectAudioFile, type InspectedAudio } from '@/services/audio/inspect-file';
import { useDraftStore } from '@/store/draft-store';
import { useProjectsStore } from '@/store/projects-store';
import { toast } from '@/store/toast-store';
import { Dropzone } from './dropzone';
import { MetadataList } from './metadata-list';
import { StepIndicator } from './step-indicator';

type State =
  | { kind: 'idle' }
  | { kind: 'inspecting'; file: File }
  | { kind: 'error'; message: string; fileName?: string }
  | { kind: 'ready'; file: File; url: string; inspected: InspectedAudio };

export function UploadView() {
  const router = useRouter();
  const [state, setState] = useState<State>({ kind: 'idle' });
  const [title, setTitle] = useState('');
  const [artist, setArtist] = useState('');
  const [saving, setSaving] = useState(false);
  const pendingDraft = useDraftStore((s) => s.draft);

  // Libère l'URL temporaire quand le fichier change ou que l'écran est quitté.
  const readyUrl = state.kind === 'ready' ? state.url : null;
  useEffect(() => {
    return () => {
      if (readyUrl) URL.revokeObjectURL(readyUrl);
    };
  }, [readyUrl]);

  const handleFile = async (file: File, extra: number) => {
    if (extra > 0) toast({ tone: 'warning', title: 'Un seul fichier à la fois', description: `Seul « ${file.name} » a été pris en compte.` });
    setState({ kind: 'inspecting', file });
    try {
      const inspected = await inspectAudioFile(file);
      setTitle(inspected.suggestedTitle);
      setArtist(inspected.metadata.artist ?? '');
      setState({ kind: 'ready', file, url: URL.createObjectURL(file), inspected });
    } catch (e) {
      const message = e instanceof AudioInspectionError || e instanceof Error ? e.message : 'Erreur inattendue pendant la lecture du fichier.';
      setState({ kind: 'error', message, fileName: file.name });
    }
  };

  const proceed = async () => {
    if (state.kind !== 'ready') return;
    setSaving(true);
    try {
      const key = createId('upload');
      await indexedDbAudioStore.put(key, state.file);
      // Nettoie un brouillon précédent non utilisé par un projet.
      const prev = useDraftStore.getState().draft;
      if (prev && !useProjectsStore.getState().projects.some((p) => p.track.source.storageKey === prev.storageKey)) {
        await indexedDbAudioStore.delete(prev.storageKey).catch(() => undefined);
      }
      useDraftStore.getState().setDraft({
        storageKey: key,
        title: title.trim() || state.inspected.suggestedTitle,
        artist: artist.trim(),
        metadata: state.inspected.metadata,
        peaks: state.inspected.peaks.filter((_, i) => i % 2 === 0),
        createdAt: new Date().toISOString(),
      });
      router.push('/analyze/configure');
    } catch {
      toast({ tone: 'error', title: 'Enregistrement local impossible', description: 'Le stockage du navigateur est peut-être plein ou désactivé (navigation privée).' });
      setSaving(false);
    }
  };

  return (
    <PageContainer className="max-w-4xl">
      <PageHeader
        eyebrow={<StepIndicator current={1} />}
        title="Nouvelle analyse"
        description="Importez un morceau. Le fichier reste dans votre navigateur : rien n’est envoyé sur un serveur."
      />

      {pendingDraft && state.kind === 'idle' && (
        <div className="mt-6 flex flex-col gap-3 rounded-xl border border-accent/25 bg-accent/[0.05] p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3 text-sm">
            <FileAudio size={16} className="text-accent" />
            <span>
              « {pendingDraft.title} » attend sa configuration.
            </span>
          </div>
          <LinkButton href="/analyze/configure" size="sm" variant="secondary" rightIcon={<ArrowRight size={13} />}>
            Reprendre
          </LinkButton>
        </div>
      )}

      <div className="mt-6 space-y-6">
        {(state.kind === 'idle' || state.kind === 'error') && (
          <>
            <Dropzone onFile={handleFile} />
            {state.kind === 'error' && (
              <div role="alert" className="flex items-start gap-3 rounded-xl border border-danger/30 bg-danger-soft p-4">
                <AlertCircle size={16} className="mt-0.5 shrink-0 text-danger" />
                <div>
                  <p className="text-sm font-medium text-fg">Fichier refusé</p>
                  <p className="mt-0.5 text-sm text-fg-muted">{state.message}</p>
                </div>
              </div>
            )}
          </>
        )}

        {state.kind === 'inspecting' && (
          <Card className="p-8">
            <div className="flex flex-col items-center text-center" role="status">
              <Loader2 size={22} className="animate-spin text-accent" />
              <p className="mt-4 text-sm font-medium">Lecture de « {state.file.name} »</p>
              <p className="mt-1 text-xs text-fg-muted">Validation, décodage et extraction des métadonnées dans votre navigateur… ({formatBytes(state.file.size)})</p>
            </div>
          </Card>
        )}

        {state.kind === 'ready' && (
          <>
            <Card>
              <CardHeader
                title={state.file.name}
                description={`${formatBytes(state.file.size)} · ${state.inspected.metadata.format.toUpperCase()}`}
                icon={<FileAudio size={16} className="text-accent" />}
                action={
                  <Button variant="ghost" size="sm" leftIcon={<RefreshCw size={13} />} onClick={() => setState({ kind: 'idle' })}>
                    Remplacer
                  </Button>
                }
              />
              <CardBody>
                <WaveformPlayer url={state.url} peaks={state.inspected.peaks} duration={state.inspected.metadata.duration} />
              </CardBody>
            </Card>

            <div className="grid gap-6 md:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
              <Card>
                <CardHeader title="Informations du morceau" description="Modifiables, pré-remplies depuis les tags du fichier." />
                <CardBody className="space-y-4">
                  <div>
                    <label htmlFor="title" className="label">Titre</label>
                    <input id="title" className="input" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} />
                  </div>
                  <div>
                    <label htmlFor="artist" className="label">Artiste</label>
                    <input id="artist" className="input" value={artist} placeholder="Artiste inconnu" onChange={(e) => setArtist(e.target.value)} maxLength={120} />
                  </div>
                </CardBody>
              </Card>
              <Card>
                <CardHeader title="Métadonnées détectées" description="Lues dans l’en-tête du fichier et par décodage local." icon={<ShieldCheck size={15} className="text-success" />} />
                <CardBody>
                  <MetadataList metadata={state.inspected.metadata} />
                </CardBody>
              </Card>
            </div>

            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <Button variant="ghost" onClick={() => setState({ kind: 'idle' })}>
                Annuler
              </Button>
              <Button variant="primary" onClick={proceed} disabled={saving || !title.trim()} rightIcon={saving ? <Loader2 size={15} className="animate-spin" /> : <ArrowRight size={15} />}>
                Continuer vers la configuration
              </Button>
            </div>
          </>
        )}
      </div>
    </PageContainer>
  );
}
