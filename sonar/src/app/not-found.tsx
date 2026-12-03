import { Compass } from 'lucide-react';
import { LinkButton } from '@/components/ui/button';

export default function NotFound() {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-4 px-6 text-center">
      <div className="flex h-12 w-12 items-center justify-center rounded-xl border border-line bg-card text-fg-muted">
        <Compass size={20} />
      </div>
      <h1 className="text-lg font-semibold">Page introuvable</h1>
      <p className="max-w-sm text-sm text-fg-muted">Cette adresse ne correspond à aucun écran de SONAR.</p>
      <LinkButton href="/dashboard" variant="primary">
        Retour au tableau de bord
      </LinkButton>
    </main>
  );
}
