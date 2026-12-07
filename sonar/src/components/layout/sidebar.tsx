'use client';

import { Disc3, FlaskConical, FolderKanban, LayoutDashboard, MessageSquareText, Plus, Server, Settings, Star } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Artwork } from '@/components/projects/artwork';
import { LinkButton } from '@/components/ui/button';
import { Kbd, Skeleton } from '@/components/ui/misc';
import { useHydrated, useSortedProjects } from '@/hooks/use-projects';
import { cn } from '@/lib/cn';
import { useConnectionStore } from '@/store/connection-store';
import { SonarLogo } from './logo';

export const mainNav = [
  { href: '/dashboard', label: 'Tableau de bord', icon: LayoutDashboard },
  { href: '/sets', label: 'Sets DJ', icon: Disc3 },
  { href: '/projects', label: 'Projets', icon: FolderKanban },
  { href: '/assistant', label: 'Assistant', icon: MessageSquareText },
  { href: '/settings', label: 'Paramètres', icon: Settings },
];

export function isActivePath(pathname: string, href: string) {
  return pathname === href || pathname.startsWith(`${href}/`);
}

export function SidebarContent({ onNavigate }: { onNavigate?: () => void }) {
  const pathname = usePathname();
  const projects = useSortedProjects();
  const hydrated = useHydrated();
  const importMode = useConnectionStore((s) => s.importMode);
  return (
    <div className="flex h-full flex-col">
      <div className="flex h-14 items-center px-4">
        <Link href="/dashboard" onClick={onNavigate} aria-label="SONAR — tableau de bord">
          <SonarLogo />
        </Link>
      </div>
      <div className="px-3">
        <LinkButton href="/analyze/new" onClick={onNavigate} variant="primary" className="w-full justify-between" rightIcon={<Kbd className="border-white/20 bg-white/10 text-white/80">N</Kbd>}>
          <span className="flex items-center gap-2">
            <Plus size={15} /> Nouvelle analyse
          </span>
        </LinkButton>
      </div>
      <nav aria-label="Navigation principale" className="mt-5 space-y-0.5 px-3">
        {mainNav.map(({ href, label, icon: Icon }) => {
          const active = isActivePath(pathname, href) || (href === '/projects' && pathname.startsWith('/projects/'));
          return (
            <Link
              key={href}
              href={href}
              onClick={onNavigate}
              aria-current={active ? 'page' : undefined}
              className={cn(
                'flex h-8 items-center gap-2.5 rounded-lg px-2.5 text-[13px] transition-colors',
                active ? 'bg-white/[0.06] text-fg' : 'text-fg-muted hover:bg-white/[0.03] hover:text-fg',
              )}
            >
              <Icon size={15} className={active ? 'text-accent' : undefined} />
              {label}
            </Link>
          );
        })}
      </nav>
      <div className="mt-6 min-h-0 flex-1 overflow-y-auto px-3">
        <div className="mb-2 px-2.5 text-2xs font-semibold uppercase tracking-[0.12em] text-fg-faint">Récents</div>
        {!hydrated ? (
          <div className="space-y-2 px-2.5">
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} className="h-7" />
            ))}
          </div>
        ) : projects.length === 0 ? (
          <p className="px-2.5 text-xs text-fg-faint">Aucun projet.</p>
        ) : (
          <ul className="space-y-0.5">
            {projects.slice(0, 6).map((p) => {
              const href = p.status === 'completed' ? `/projects/${p.id}/report` : `/projects/${p.id}/processing`;
              const active = pathname.startsWith(`/projects/${p.id}`);
              return (
                <li key={p.id}>
                  <Link
                    href={href}
                    onClick={onNavigate}
                    className={cn(
                      'flex items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-[13px] transition-colors',
                      active ? 'bg-white/[0.06] text-fg' : 'text-fg-muted hover:bg-white/[0.03] hover:text-fg',
                    )}
                  >
                    <Artwork hue={p.track.artworkHue} title={p.name} size={20} className="rounded" />
                    <span className="min-w-0 flex-1 truncate">{p.name}</span>
                    {p.favorite && <Star size={11} className="shrink-0 fill-warning/70 text-warning/70" aria-label="Favori" />}
                    {p.status === 'processing' && <span className="h-1.5 w-1.5 shrink-0 animate-pulse2 rounded-full bg-accent" aria-label="En cours" />}
                    {p.status === 'failed' && <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-danger" aria-label="Échec" />}
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </div>
      {importMode === 'api' ? (
        <Link href="/settings" className="m-3 block rounded-lg border border-success/25 bg-success/[0.05] p-3">
          <div className="flex items-center gap-2 text-xs font-medium text-success">
            <Server size={13} /> Backend SONAR
          </div>
          <p className="mt-1 text-2xs leading-relaxed text-fg-muted">
            Vos imports sont traités par le serveur : mesures techniques, tempo, grille rythmique et tonalité estimés. Les autres analyses et les projets de démo restent des exemples.
          </p>
        </Link>
      ) : (
        <div className="m-3 rounded-lg border border-warning/20 bg-warning/[0.05] p-3">
          <div className="flex items-center gap-2 text-xs font-medium text-warning">
            <FlaskConical size={13} /> Mode démonstration
          </div>
          <p className="mt-1 text-2xs leading-relaxed text-fg-muted">
            Aucun moteur d’analyse n’est connecté. Les résultats musicaux sont des exemples ; seules les mesures « Mesuré » viennent de vos fichiers.
          </p>
        </div>
      )}
    </div>
  );
}
