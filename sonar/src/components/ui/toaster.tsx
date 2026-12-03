'use client';

import { AlertTriangle, CheckCircle2, FlaskConical, Info, X, XCircle } from 'lucide-react';
import Link from 'next/link';
import { cn } from '@/lib/cn';
import { useToastStore, type ToastTone } from '@/store/toast-store';

const icons: Record<ToastTone, typeof Info> = {
  info: Info,
  success: CheckCircle2,
  warning: AlertTriangle,
  error: XCircle,
  demo: FlaskConical,
};
const colors: Record<ToastTone, string> = {
  info: 'text-accent',
  success: 'text-success',
  warning: 'text-warning',
  error: 'text-danger',
  demo: 'text-warning',
};

export function Toaster() {
  const { toasts, dismiss } = useToastStore();
  return (
    <div aria-live="polite" className="pointer-events-none fixed bottom-4 right-4 z-[60] flex w-[min(92vw,360px)] flex-col gap-2 max-md:bottom-20">
      {toasts.map((t) => {
        const Icon = icons[t.tone];
        return (
          <div key={t.id} role="status" className="pointer-events-auto animate-slide-up rounded-xl border border-line bg-bg-2/95 p-3 shadow-pop backdrop-blur">
            <div className="flex items-start gap-3">
              <Icon size={16} className={cn('mt-0.5 shrink-0', colors[t.tone])} />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium text-fg">{t.title}</p>
                {t.description && <p className="mt-0.5 text-xs text-fg-muted">{t.description}</p>}
                {t.action &&
                  (t.action.href ? (
                    <Link href={t.action.href} onClick={() => dismiss(t.id)} className="mt-2 inline-block text-xs font-medium text-accent hover:underline">
                      {t.action.label}
                    </Link>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        t.action?.onClick?.();
                        dismiss(t.id);
                      }}
                      className="mt-2 text-xs font-medium text-accent hover:underline"
                    >
                      {t.action.label}
                    </button>
                  ))}
              </div>
              <button type="button" onClick={() => dismiss(t.id)} aria-label="Fermer la notification" className="text-fg-faint hover:text-fg">
                <X size={14} />
              </button>
            </div>
          </div>
        );
      })}
    </div>
  );
}
