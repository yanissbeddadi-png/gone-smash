import { Badge } from '@/components/ui/badge';
import type { ProjectStatus } from '@/types';

const map: Record<ProjectStatus, { label: string; tone: 'neutral' | 'accent' | 'success' | 'danger' }> = {
  queued: { label: 'En file', tone: 'neutral' },
  processing: { label: 'En cours', tone: 'accent' },
  completed: { label: 'Terminé', tone: 'success' },
  failed: { label: 'Échec', tone: 'danger' },
};

export function StatusBadge({ status }: { status: ProjectStatus }) {
  const m = map[status];
  return (
    <Badge tone={m.tone}>
      {status === 'processing' && <span className="h-1.5 w-1.5 animate-pulse2 rounded-full bg-accent" />}
      {m.label}
    </Badge>
  );
}
