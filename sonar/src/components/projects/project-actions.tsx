'use client';

import { MessageSquareText, Pencil, Star, Trash2 } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Button, LinkButton } from '@/components/ui/button';
import { Modal } from '@/components/ui/modal';
import { Tooltip } from '@/components/ui/tooltip';
import { cn } from '@/lib/cn';
import { describeError } from '@/services/api/client';
import { deleteProject, renameProject, toggleFavorite } from '@/services/projects/project-service';
import { toast } from '@/store/toast-store';
import type { Project } from '@/types';

export function ProjectActions({ project }: { project: Project }) {
  const router = useRouter();
  const [renaming, setRenaming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [name, setName] = useState(project.name);

  return (
    <div className="flex items-center gap-1">
      <Tooltip content={project.favorite ? 'Retirer des favoris' : 'Ajouter aux favoris'}>
        <Button variant="ghost" size="icon" onClick={() => toggleFavorite(project.id)} aria-pressed={project.favorite} aria-label={project.favorite ? 'Retirer des favoris' : 'Ajouter aux favoris'}>
          <Star size={16} className={cn(project.favorite && 'fill-warning text-warning')} />
        </Button>
      </Tooltip>
      <Tooltip content="Renommer">
        <Button
          variant="ghost"
          size="icon"
          aria-label="Renommer le projet"
          onClick={() => {
            setName(project.name);
            setRenaming(true);
          }}
        >
          <Pencil size={15} />
        </Button>
      </Tooltip>
      <Tooltip content="Supprimer">
        <Button variant="ghost" size="icon" aria-label="Supprimer le projet" onClick={() => setDeleting(true)}>
          <Trash2 size={15} />
        </Button>
      </Tooltip>
      <LinkButton href={`/assistant?project=${project.id}`} variant="secondary" size="md" leftIcon={<MessageSquareText size={15} />} className="ml-1 max-sm:hidden">
        Assistant
      </LinkButton>

      <Modal
        open={renaming}
        onClose={() => setRenaming(false)}
        title="Renommer le projet"
        footer={
          <>
            <Button variant="ghost" onClick={() => setRenaming(false)}>Annuler</Button>
            <Button
              variant="primary"
              disabled={!name.trim()}
              onClick={() => {
                renameProject(project.id, name);
                setRenaming(false);
                toast({ tone: 'success', title: 'Projet renommé' });
              }}
            >
              Enregistrer
            </Button>
          </>
        }
      >
        <label htmlFor="rename" className="label">Nom</label>
        <input
          id="rename"
          className="input"
          value={name}
          autoFocus
          maxLength={120}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && name.trim()) {
              renameProject(project.id, name);
              setRenaming(false);
            }
          }}
        />
      </Modal>

      <Modal
        open={deleting}
        onClose={() => setDeleting(false)}
        title="Supprimer ce projet ?"
        description={
          <>
            « {project.name} » et son analyse seront supprimés de ce navigateur.
            {project.track.source.kind === 'upload' && ' Le fichier audio stocké localement sera aussi effacé.'}
            {project.backend && ' Le projet, le fichier audio et les traitements seront aussi supprimés du backend SONAR.'}
            {project.isDemoSeed && ' Les projets de démonstration peuvent être restaurés depuis les paramètres.'}
          </>
        }
        footer={
          <>
            <Button variant="ghost" onClick={() => setDeleting(false)}>Annuler</Button>
            <Button
              variant="danger"
              onClick={async () => {
                setDeleting(false);
                try {
                  await deleteProject(project.id);
                } catch (e) {
                  // Backend injoignable : rien n'est supprimé, l'utilisateur est prévenu.
                  toast({ tone: 'error', title: 'Suppression impossible', description: describeError(e) });
                  return;
                }
                router.push('/projects');
                toast({ tone: 'info', title: 'Projet supprimé', description: project.name });
              }}
            >
              Supprimer
            </Button>
          </>
        }
      />
    </div>
  );
}
