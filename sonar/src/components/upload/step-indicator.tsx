import { Check } from 'lucide-react';
import { cn } from '@/lib/cn';

const steps = ['Import', 'Configuration', 'Traitement'];

export function StepIndicator({ current }: { current: 1 | 2 | 3 }) {
  return (
    <ol className="flex items-center gap-2 text-2xs" aria-label="Étapes">
      {steps.map((label, i) => {
        const n = i + 1;
        const done = n < current;
        const active = n === current;
        return (
          <li key={label} className="flex items-center gap-2" aria-current={active ? 'step' : undefined}>
            <span
              className={cn(
                'flex h-5 w-5 items-center justify-center rounded-full border font-mono',
                done ? 'border-success/40 bg-success-soft text-success' : active ? 'border-accent bg-accent text-white' : 'border-line text-fg-faint',
              )}
            >
              {done ? <Check size={11} /> : n}
            </span>
            <span className={cn(active ? 'text-fg' : 'text-fg-faint')}>{label}</span>
            {n < steps.length && <span className="mx-1 h-px w-5 bg-line" aria-hidden />}
          </li>
        );
      })}
    </ol>
  );
}
