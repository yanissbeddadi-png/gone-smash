'use client';

import { CheckCircle2, Database, FlaskConical, Keyboard, Loader2, PlugZap, RotateCcw, Server, Trash2, XCircle } from 'lucide-react';
import { useState } from 'react';
import { ShortcutsDialog } from '@/components/layout/shortcuts-dialog';
import { PageContainer, PageHeader } from '@/components/layout/page-header';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { Modal } from '@/components/ui/modal';
import { Segmented } from '@/components/ui/segmented';
import { appConfig, uploadConfig } from '@/config/app';
import { formatBytes } from '@/lib/format';
import { ApiError, describeError } from '@/services/api/client';
import { sonarApi } from '@/services/api/sonar-api';
import { clearAllLocalData, syncBackendProjects } from '@/services/projects/project-service';
import { useConnectionStore } from '@/store/connection-store';
import type { ApiReadiness } from '@/types/api';
import { useAssistantStore } from '@/store/assistant-store';
import { useProjectsStore } from '@/store/projects-store';
import { toast } from '@/store/toast-store';

export function SettingsView() {
  const [confirmClear, setConfirmClear] = useState(false);
  const [shortcuts, setShortcuts] = useState(false);
  const projects = useProjectsStore((s) => s.projects);
  const conversations = useAssistantStore((s) => s.conversations);
  const importMode = useConnectionStore((s) => s.importMode);
  const apiUrlOverride = useConnectionStore((s) => s.apiUrlOverride);
  const apiUrl = apiUrlOverride ?? appConfig.apiUrl;
  const [urlInput, setUrlInput] = useState<string | null>(null);
  const [testing, setTesting] = useState(false);
  const [readiness, setReadiness] = useState<{ ok: true; data: ApiReadiness } | { ok: false; message: string } | null>(null);
  const backendProjects = projects.filter((p) => p.backend).length;

  const testConnection = async () => {
    setTesting(true);
    setReadiness(null);
    try {
      const data = await sonarApi.ready(apiUrl);
      setReadiness({ ok: true, data });
      if (data.status === 'ready') void syncBackendProjects();
    } catch (e) {
      setReadiness({ ok: false, message: e instanceof ApiError && e.unreachable ? `${describeError(e)}` : describeError(e) });
    } finally {
      setTesting(false);
    }
  };

  return (
    <PageContainer className="max-w-3xl">
      <PageHeader title="Paramètres" description="Mode de fonctionnement, données locales et intégrations prévues." />
      <div className="mt-6 space-y-6">
        <Card>
          <CardHeader
            title="Mode d’import"
            icon={importMode === 'api' ? <Server size={15} className="text-success" /> : <FlaskConical size={15} className="text-warning" />}
            action={<Badge tone={importMode === 'api' ? 'success' : 'demo'}>{importMode === 'api' ? 'Backend réel' : 'Démonstration'}</Badge>}
          />
          <CardBody className="space-y-3 text-sm text-fg-muted">
            <Segmented
              ariaLabel="Mode d’import des fichiers"
              value={importMode}
              onChange={(m) => {
                useConnectionStore.getState().setImportMode(m);
                if (m === 'api') void syncBackendProjects();
              }}
              options={[
                { value: 'demo', label: 'Démonstration (navigateur)' },
                { value: 'api', label: 'Backend SONAR' },
              ]}
            />
            {importMode === 'demo' ? (
              <p>
                Vos imports restent dans ce navigateur. Les analyses musicales sont des <strong className="font-medium text-fg">données de démonstration</strong> ; le décodage du fichier et
                les mesures objectives (crête, RMS, dynamique, corrélation stéréo, waveform) sont réellement calculés localement.
              </p>
            ) : (
              <p>
                Vos imports sont envoyés au backend SONAR : stockage, vérification du format, métadonnées (ffprobe), mesures du signal et de la loudness (ffmpeg), avec progression en
                direct, puis estimation du tempo, de la grille rythmique et de la tonalité (moteur musical). Genre, stems, structure et paroles restent{' '}
                <strong className="font-medium text-fg">non disponibles</strong>.
              </p>
            )}
            <p className="text-xs">Les projets de démonstration restent disponibles dans les deux modes.</p>
          </CardBody>
        </Card>

        <Card>
          <CardHeader title="Backend SONAR" icon={<Server size={15} />} description={backendProjects > 0 ? `${backendProjects} projet(s) liés au backend` : undefined} />
          <CardBody className="space-y-4 text-sm">
            <form
              className="space-y-2"
              onSubmit={(e) => {
                e.preventDefault();
                const v = (urlInput ?? apiUrl).trim();
                useConnectionStore.getState().setApiUrlOverride(v && v !== appConfig.apiUrl ? v : null);
                setUrlInput(null);
                setReadiness(null);
              }}
            >
              <label htmlFor="api-url" className="text-2xs uppercase tracking-wider text-fg-faint">
                URL de l’API (préfixe /api/v1 inclus)
              </label>
              <div className="flex flex-col gap-2 sm:flex-row">
                <input
                  id="api-url"
                  type="url"
                  value={urlInput ?? apiUrl}
                  onChange={(e) => setUrlInput(e.target.value)}
                  className="min-w-0 flex-1 rounded-lg border border-line bg-bg-2 px-3 py-2 font-mono text-xs text-fg focus:border-accent focus:outline-none"
                  spellCheck={false}
                />
                <div className="flex gap-2">
                  <Button type="submit" size="sm" disabled={urlInput === null}>
                    Enregistrer
                  </Button>
                  {apiUrlOverride && (
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      onClick={() => {
                        useConnectionStore.getState().setApiUrlOverride(null);
                        setUrlInput(null);
                      }}
                    >
                      Par défaut
                    </Button>
                  )}
                </div>
              </div>
              <p className="text-xs text-fg-faint">Valeur par défaut : {appConfig.apiUrl} (NEXT_PUBLIC_SONAR_API_URL).</p>
            </form>
            <div className="flex flex-wrap items-center gap-3">
              <Button size="sm" leftIcon={testing ? <Loader2 size={14} className="animate-spin" /> : <PlugZap size={14} />} onClick={() => void testConnection()} disabled={testing}>
                Tester la connexion
              </Button>
              <span className="font-mono text-xs text-fg-faint">
                {uploadConfig.formats.join(', ').toUpperCase()} · {formatBytes(uploadConfig.maxFileSizeBytes)} max
              </span>
            </div>
            {readiness && !readiness.ok && (
              <p role="alert" className="flex items-start gap-2 rounded-lg border border-danger/30 bg-danger/[0.06] px-3 py-2 text-xs text-fg-muted" data-testid="connection-result">
                <XCircle size={14} className="mt-0.5 shrink-0 text-danger" /> {readiness.message}
              </p>
            )}
            {readiness && readiness.ok && (
              <div className="space-y-2 rounded-lg border border-line px-3 py-2" data-testid="connection-result">
                <p className={readiness.data.status === 'ready' ? 'text-xs font-medium text-success' : 'text-xs font-medium text-warning'}>
                  {readiness.data.status === 'ready' ? 'Backend prêt' : 'Backend joignable mais dégradé'}
                </p>
                <ul className="grid gap-1 sm:grid-cols-2">
                  {Object.entries(readiness.data.checks).map(([name, c]) => (
                    <li key={name} className="flex items-center gap-2 text-xs text-fg-muted">
                      {c.ok ? <CheckCircle2 size={13} className="text-success" /> : <XCircle size={13} className="text-danger" />}
                      <span className="font-mono">{name}</span>
                      {c.latencyMs !== null && <span className="text-fg-faint">{c.latencyMs} ms</span>}
                      {!c.ok && c.detail && <span className="truncate text-fg-faint">{c.detail}</span>}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            <p className="text-xs text-fg-muted">
              Contrats d’API : <code className="font-mono">docs/API_CONTRACTS.md</code> · démarrage local : <code className="font-mono">docs/LOCAL_DEVELOPMENT.md</code>. Version locale sans
              authentification : ne pas exposer publiquement.
            </p>
          </CardBody>
        </Card>

        <Card>
          <CardHeader title="Données locales" icon={<Database size={15} />} description={`${projects.length} projet(s), ${conversations.length} conversation(s) — localStorage et IndexedDB de ce navigateur.`} />
          <CardBody className="flex flex-wrap gap-2">
            <Button
              leftIcon={<RotateCcw size={14} />}
              onClick={() => {
                useProjectsStore.getState().restoreDemoProjects();
                toast({ tone: 'success', title: 'Projets de démonstration restaurés' });
              }}
            >
              Restaurer les projets de démo
            </Button>
            <Button
              variant="ghost"
              onClick={() => {
                useAssistantStore.getState().clearAll();
                toast({ tone: 'info', title: 'Historique de l’assistant effacé' });
              }}
            >
              Effacer l’historique de l’assistant
            </Button>
            <Button variant="danger" leftIcon={<Trash2 size={14} />} onClick={() => setConfirmClear(true)}>
              Tout effacer
            </Button>
          </CardBody>
        </Card>

        <Card>
          <CardHeader title="Raccourcis clavier" icon={<Keyboard size={15} />} action={<Button size="sm" onClick={() => setShortcuts(true)}>Afficher</Button>} />
          <CardBody className="text-xs text-fg-muted">Appuyez sur « ? » n’importe où pour afficher la liste.</CardBody>
        </Card>

        <p className="text-center font-mono text-2xs text-fg-faint">
          {appConfig.name} v{appConfig.version} · mission 02 · backend local
        </p>
      </div>

      <ShortcutsDialog open={shortcuts} onClose={() => setShortcuts(false)} />
      <Modal
        open={confirmClear}
        onClose={() => setConfirmClear(false)}
        title="Effacer toutes les données locales ?"
        description="Projets, fichiers audio importés, analyses et conversations seront supprimés de ce navigateur. Action irréversible. Les projets stockés sur le backend ne sont pas supprimés : supprimez-les un par un depuis la liste des projets."
        footer={
          <>
            <Button variant="ghost" onClick={() => setConfirmClear(false)}>Annuler</Button>
            <Button
              variant="danger"
              onClick={async () => {
                setConfirmClear(false);
                await clearAllLocalData();
                useAssistantStore.getState().clearAll();
                toast({ tone: 'info', title: 'Données locales effacées' });
              }}
            >
              Tout effacer
            </Button>
          </>
        }
      />
    </PageContainer>
  );
}
