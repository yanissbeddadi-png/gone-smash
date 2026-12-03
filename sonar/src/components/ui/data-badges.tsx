import { FlaskConical, Gauge } from 'lucide-react';
import { provenanceMeta } from '@/config/modules';
import { confidenceLabel } from '@/lib/confidence';
import { cn } from '@/lib/cn';
import type { ConfidenceScore, DataOrigin, Provenance } from '@/types';
import { Badge } from './badge';
import { Tooltip } from './tooltip';

export function OriginBadge({ origin, className }: { origin: DataOrigin; className?: string }) {
  if (origin === 'local')
    return (
      <Tooltip content="Valeur réellement calculée dans votre navigateur à partir du fichier audio.">
        <Badge tone="local" className={className}>
          <Gauge size={11} /> Mesuré
        </Badge>
      </Tooltip>
    );
  if (origin === 'demo')
    return (
      <Tooltip content="Donnée de démonstration : aucun moteur d’analyse n’a produit cette valeur.">
        <Badge tone="demo" className={className}>
          <FlaskConical size={11} /> Démo
        </Badge>
      </Tooltip>
    );
  return (
    <Tooltip content="Valeur réellement mesurée par le backend SONAR (ffmpeg / ffprobe) sur votre fichier.">
      <Badge tone="local" className={className}>
        <Gauge size={11} /> Mesuré (serveur)
      </Badge>
    </Tooltip>
  );
}

export function ProvenanceBadge({ provenance, className }: { provenance: Provenance; className?: string }) {
  const meta = provenanceMeta[provenance];
  return (
    <Tooltip content={`${meta.label} — ${meta.description}`}>
      <span className={cn('inline-flex h-5 items-center rounded-md border px-1.5 text-2xs font-medium', meta.className, className)}>{meta.short}</span>
    </Tooltip>
  );
}

export function ConfidenceMeter({ confidence, className, showLabel = false }: { confidence: ConfidenceScore; className?: string; showLabel?: boolean }) {
  const color = confidence.level === 'high' ? 'bg-success' : confidence.level === 'medium' ? 'bg-accent' : 'bg-warning';
  const label = `${confidenceLabel[confidence.level]} (${Math.round(confidence.value * 100)} %)`;
  return (
    <Tooltip content={confidence.rationale ? `${label} — ${confidence.rationale}` : label}>
      <span className={cn('inline-flex items-center gap-1.5', className)} aria-label={label}>
        <span className="flex gap-0.5" aria-hidden>
          {[0.25, 0.55, 0.8].map((t) => (
            <span key={t} className={cn('h-2.5 w-1 rounded-sm', confidence.value >= t ? color : 'bg-white/10')} />
          ))}
        </span>
        <span className="font-mono text-2xs text-fg-muted">{Math.round(confidence.value * 100)}%</span>
        {showLabel && <span className="text-2xs text-fg-muted">{confidenceLabel[confidence.level]}</span>}
      </span>
    </Tooltip>
  );
}
