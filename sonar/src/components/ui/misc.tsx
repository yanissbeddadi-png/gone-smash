import type { ComponentPropsWithoutRef, ReactNode } from 'react';
import { cn } from '@/lib/cn';

export function Skeleton({ className }: { className?: string }) {
  return (
    <div
      aria-hidden
      className={cn(
        'animate-shimmer rounded-md bg-[linear-gradient(90deg,#151B26_0%,#1C2433_50%,#151B26_100%)] bg-[length:200%_100%]',
        className,
      )}
    />
  );
}

export function Kbd({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <kbd className={cn('inline-flex h-5 min-w-5 items-center justify-center rounded border border-line bg-bg-2 px-1 font-mono text-2xs text-fg-muted', className)}>
      {children}
    </kbd>
  );
}

export function Progress({ value, className, tone = 'accent', label }: { value: number; className?: string; tone?: 'accent' | 'success' | 'danger' | 'violet'; label?: string }) {
  const color = { accent: 'bg-accent', success: 'bg-success', danger: 'bg-danger', violet: 'bg-violet' }[tone];
  const pct = Math.round(Math.min(1, Math.max(0, value)) * 100);
  return (
    <div
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={pct}
      aria-label={label}
      className={cn('h-1.5 w-full overflow-hidden rounded-full bg-white/[0.06]', className)}
    >
      <div className={cn('h-full rounded-full transition-[width] duration-300 ease-out', color)} style={{ width: `${pct}%` }} />
    </div>
  );
}

export function EmptyState({
  icon,
  title,
  description,
  action,
  className,
}: {
  icon?: ReactNode;
  title: string;
  description?: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn('flex flex-col items-center justify-center px-6 py-12 text-center', className)}>
      {icon && <div className="mb-4 flex h-11 w-11 items-center justify-center rounded-xl border border-line bg-bg-2 text-fg-muted">{icon}</div>}
      <p className="text-sm font-medium text-fg">{title}</p>
      {description && <p className="mt-1 max-w-sm text-xs leading-relaxed text-fg-muted">{description}</p>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

export function SectionTitle({ children, className, ...rest }: ComponentPropsWithoutRef<'h2'>) {
  return (
    <h2 className={cn('text-2xs font-semibold uppercase tracking-[0.12em] text-fg-faint', className)} {...rest}>
      {children}
    </h2>
  );
}

export function Stat({ label, value, sub, className }: { label: ReactNode; value: ReactNode; sub?: ReactNode; className?: string }) {
  return (
    <div className={cn('min-w-0', className)}>
      <div className="text-2xs font-medium uppercase tracking-wider text-fg-faint">{label}</div>
      <div className="mt-1 truncate font-mono text-lg font-medium text-fg">{value}</div>
      {sub && <div className="mt-0.5 text-2xs text-fg-muted">{sub}</div>}
    </div>
  );
}
