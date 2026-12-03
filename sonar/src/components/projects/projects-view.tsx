'use client';

import { FolderOpen, Plus, Search } from 'lucide-react';
import { useMemo, useState } from 'react';
import { PageContainer, PageHeader } from '@/components/layout/page-header';
import { LinkButton } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { EmptyState, Skeleton } from '@/components/ui/misc';
import { Segmented } from '@/components/ui/segmented';
import { useHydrated, useSortedProjects } from '@/hooks/use-projects';
import { normalize } from '@/services/assistant/assistant-service';
import { ProjectCard } from './project-card';

type Filter = 'all' | 'completed' | 'active' | 'failed' | 'favorites';

export function ProjectsView() {
  const hydrated = useHydrated();
  const projects = useSortedProjects();
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>('all');

  const visible = useMemo(() => {
    const q = normalize(query.trim());
    return projects.filter((p) => {
      if (q && !normalize(`${p.name} ${p.track.artist} ${p.tags.join(' ')}`).includes(q)) return false;
      if (filter === 'completed') return p.status === 'completed';
      if (filter === 'active') return p.status === 'processing' || p.status === 'queued';
      if (filter === 'failed') return p.status === 'failed';
      if (filter === 'favorites') return p.favorite;
      return true;
    });
  }, [projects, query, filter]);

  return (
    <PageContainer>
      <PageHeader
        title="Projets"
        description="Tous les morceaux analysés dans ce navigateur."
        actions={
          <LinkButton href="/analyze/new" variant="primary" leftIcon={<Plus size={15} />}>
            Nouvelle analyse
          </LinkButton>
        }
      />
      <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative sm:w-72">
          <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-fg-faint" />
          <label htmlFor="project-search" className="sr-only">Rechercher un projet</label>
          <input id="project-search" className="input pl-9" placeholder="Rechercher titre, artiste, tag…" value={query} onChange={(e) => setQuery(e.target.value)} />
        </div>
        <Segmented
          ariaLabel="Filtrer par statut"
          value={filter}
          onChange={setFilter}
          className="max-w-full overflow-x-auto"
          options={[
            { value: 'all', label: 'Tous' },
            { value: 'completed', label: 'Terminés' },
            { value: 'active', label: 'En cours' },
            { value: 'failed', label: 'Échecs' },
            { value: 'favorites', label: 'Favoris' },
          ]}
        />
      </div>
      <div className="mt-6">
        {!hydrated ? (
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {[0, 1, 2, 3].map((i) => (
              <Skeleton key={i} className="h-44 rounded-xl" />
            ))}
          </div>
        ) : visible.length === 0 ? (
          <Card>
            <EmptyState
              icon={<FolderOpen size={18} />}
              title={projects.length === 0 ? 'Aucun projet' : 'Aucun résultat'}
              description={projects.length === 0 ? 'Importez un morceau pour démarrer.' : 'Modifiez la recherche ou le filtre.'}
              action={projects.length === 0 ? <LinkButton href="/analyze/new" variant="primary">Importer un morceau</LinkButton> : undefined}
            />
          </Card>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
            {visible.map((p) => (
              <ProjectCard key={p.id} project={p} />
            ))}
          </div>
        )}
      </div>
    </PageContainer>
  );
}
