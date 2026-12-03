'use client';

import { Database, FlaskConical, Keyboard, RotateCcw, Server, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { ShortcutsDialog } from '@/components/layout/shortcuts-dialog';
import { PageContainer, PageHeader } from '@/components/layout/page-header';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { Modal } from '@/components/ui/modal';
import { appConfig, uploadConfig } from '@/config/app';
import { formatBytes } from '@/lib/format';
import { clearAllLocalData } from '@/services/projects/project-service';
import { useAssistantStore } from '@/store/assistant-store';
import { useProjectsStore } from '@/store/projects-store';
import { toast } from '@/store/toast-store';

export function SettingsView() {
  const [confirmClear, setConfirmClear] = useState(false);
  const [shortcuts, setShortcuts] = useState(false);
  const projects = useProjectsStore((s) => s.projects);
  const conversations = useAssistantStore((s) => s.conversations);

  return (
    <PageContainer className="max-w-3xl">
      <PageHeader title="Paramètres" description="Mode de fonctionnement, données locales et intégrations prévues." />
      <div className="mt-6 space-y-6">
        <Card>
          <CardHeader title="Mode de données" icon={<FlaskConical size={15} className="text-warning" />} action={<Badge tone="demo">{appConfig.dataMode === 'demo' ? 'Démonstration' : 'API'}</Badge>} />
          <CardBody className="space-y-2 text-sm text-fg-muted">
            <p>
              SONAR fonctionne entièrement dans votre navigateur. Les analyses musicales sont des <strong className="font-medium text-fg">données de démonstration</strong> ; le décodage du fichier et les mesures
              objectives (crête, RMS, dynamique, corrélation stéréo, waveform) sont réellement calculés localement.
            </p>
            <p>Aucun modèle d’IA ni backend n’est connecté et aucune requête réseau n’est émise vers un service d’analyse.</p>
          </CardBody>
        </Card>

        <Card>
          <CardHeader title="Backend SONAR" icon={<Server size={15} />} action={<Badge>Non connecté</Badge>} />
          <CardBody className="space-y-3 text-sm">
            <dl className="grid gap-3 sm:grid-cols-2">
              <div>
                <dt className="text-2xs uppercase tracking-wider text-fg-faint">URL prévue (NEXT_PUBLIC_SONAR_API_URL)</dt>
                <dd className="mt-1 break-all font-mono text-xs text-fg">{appConfig.apiUrl}</dd>
              </div>
              <div>
                <dt className="text-2xs uppercase tracking-wider text-fg-faint">Fichiers acceptés</dt>
                <dd className="mt-1 font-mono text-xs text-fg">
                  {uploadConfig.formats.join(', ').toUpperCase()} · {formatBytes(uploadConfig.maxFileSizeBytes)} max
                </dd>
              </div>
            </dl>
            <p className="text-xs text-fg-muted">Les contrats d’API prévus sont décrits dans <code className="font-mono">docs/API_CONTRACTS.md</code>.</p>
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
          {appConfig.name} v{appConfig.version} · frontend lot 1
        </p>
      </div>

      <ShortcutsDialog open={shortcuts} onClose={() => setShortcuts(false)} />
      <Modal
        open={confirmClear}
        onClose={() => setConfirmClear(false)}
        title="Effacer toutes les données locales ?"
        description="Projets, fichiers audio importés, analyses et conversations seront supprimés de ce navigateur. Action irréversible."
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
