import type { ConfidenceLevel, ConfidenceScore } from '@/types';

export function confidenceLevel(value: number): ConfidenceLevel {
  if (value >= 0.8) return 'high';
  if (value >= 0.55) return 'medium';
  return 'low';
}

export function confidence(value: number, rationale?: string): ConfidenceScore {
  const v = Math.round(Math.min(1, Math.max(0, value)) * 100) / 100;
  return rationale ? { value: v, level: confidenceLevel(v), rationale } : { value: v, level: confidenceLevel(v) };
}

export const confidenceLabel: Record<ConfidenceLevel, string> = {
  high: 'Confiance élevée',
  medium: 'Confiance moyenne',
  low: 'Confiance faible',
};
