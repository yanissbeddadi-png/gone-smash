import type { ComponentPropsWithoutRef } from 'react';
import { cn } from '@/lib/cn';

export type BadgeTone = 'neutral' | 'accent' | 'violet' | 'success' | 'warning' | 'danger' | 'demo' | 'local';

const tones: Record<BadgeTone, string> = {
  neutral: 'border-line bg-white/[0.03] text-fg-muted',
  accent: 'border-accent/30 bg-accent-soft text-accent',
  violet: 'border-violet/30 bg-violet-soft text-violet',
  success: 'border-success/30 bg-success-soft text-success',
  warning: 'border-warning/30 bg-warning-soft text-warning',
  danger: 'border-danger/30 bg-danger-soft text-danger',
  demo: 'border-warning/25 bg-warning/[0.08] text-warning',
  local: 'border-success/30 bg-success-soft text-success',
};

export function Badge({ tone = 'neutral', className, ...rest }: ComponentPropsWithoutRef<'span'> & { tone?: BadgeTone }) {
  return (
    <span
      className={cn(
        'inline-flex h-5 items-center gap-1 whitespace-nowrap rounded-md border px-1.5 text-2xs font-medium',
        tones[tone],
        className,
      )}
      {...rest}
    />
  );
}
