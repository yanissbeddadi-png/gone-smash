'use client';

import { Menu, X } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/cn';
import { SonarLogo } from './logo';
import { isActivePath, mainNav, SidebarContent } from './sidebar';

export function AppShell({ children }: { children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const pathname = usePathname();
  useEffect(() => setOpen(false), [pathname]);

  return (
    <div className="relative min-h-screen overflow-x-clip">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[70] focus:rounded-md focus:bg-accent focus:px-3 focus:py-2 focus:text-white">
        Aller au contenu
      </a>
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-60 border-r border-line-soft bg-bg-3 lg:block">
        <SidebarContent />
      </aside>

      {/* Barre supérieure mobile */}
      <header className="sticky top-0 z-30 flex h-14 items-center justify-between border-b border-line-soft bg-bg/90 px-4 backdrop-blur lg:hidden">
        <Link href="/dashboard" aria-label="SONAR — tableau de bord">
          <SonarLogo />
        </Link>
        <Button variant="ghost" size="icon" aria-label="Ouvrir le menu" aria-expanded={open} onClick={() => setOpen(true)}>
          <Menu size={18} />
        </Button>
      </header>

      {open && (
        <div className="fixed inset-0 z-50 lg:hidden" role="dialog" aria-modal="true" aria-label="Menu">
          <button type="button" aria-label="Fermer le menu" className="absolute inset-0 bg-black/60" onClick={() => setOpen(false)} />
          <div className="absolute inset-y-0 left-0 w-72 animate-fade-in border-r border-line bg-bg-3">
            <Button variant="ghost" size="icon-sm" className="absolute right-3 top-3.5 z-10" aria-label="Fermer le menu" onClick={() => setOpen(false)}>
              <X size={16} />
            </Button>
            <SidebarContent onNavigate={() => setOpen(false)} />
          </div>
        </div>
      )}

      <main id="main" className="min-w-0 pb-20 lg:pb-0 lg:pl-60">
        {children}
      </main>

      {/* Navigation basse mobile */}
      <nav aria-label="Navigation mobile" className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-4 border-t border-line-soft bg-bg-3/95 backdrop-blur lg:hidden">
        {mainNav.map(({ href, label, icon: Icon }) => {
          const active = isActivePath(pathname, href);
          return (
            <Link key={href} href={href} aria-current={active ? 'page' : undefined} className={cn('flex h-14 flex-col items-center justify-center gap-1 text-2xs', active ? 'text-fg' : 'text-fg-faint')}>
              <Icon size={17} className={active ? 'text-accent' : undefined} />
              {label.split(' ')[0]}
            </Link>
          );
        })}
      </nav>
    </div>
  );
}
