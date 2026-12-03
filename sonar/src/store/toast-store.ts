'use client';

import { create } from 'zustand';

export type ToastTone = 'info' | 'success' | 'warning' | 'error' | 'demo';

export interface Toast {
  id: number;
  tone: ToastTone;
  title: string;
  description?: string;
  action?: { label: string; href?: string; onClick?: () => void };
}

interface ToastState {
  toasts: Toast[];
  push: (t: Omit<Toast, 'id'>, durationMs?: number) => void;
  dismiss: (id: number) => void;
}

let counter = 0;

export const useToastStore = create<ToastState>()((set, get) => ({
  toasts: [],
  push: (t, durationMs = 4500) => {
    const id = ++counter;
    set((s) => ({ toasts: [...s.toasts.slice(-3), { ...t, id }] }));
    if (durationMs > 0) setTimeout(() => get().dismiss(id), durationMs);
  },
  dismiss: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
}));

/** Raccourci utilisable hors composants. */
export const toast = (t: Omit<Toast, 'id'>, durationMs?: number) => useToastStore.getState().push(t, durationMs);
