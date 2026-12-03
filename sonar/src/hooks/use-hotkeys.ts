'use client';

import { useEffect, useRef } from 'react';

export type HotkeyMap = Record<string, (e: KeyboardEvent) => void>;

function isTyping(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el) return false;
  const tag = el.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable;
}

/** Raccourcis clavier ignorés pendant la saisie. Clés : "space", "arrowleft", "shift+arrowright", "?"… */
export function useHotkeys(map: HotkeyMap, enabled = true) {
  const ref = useRef(map);
  ref.current = map;
  useEffect(() => {
    if (!enabled) return;
    const onKey = (e: KeyboardEvent) => {
      if (isTyping(e.target) || e.metaKey || e.ctrlKey || e.altKey) return;
      const key = e.key === ' ' ? 'space' : e.key.toLowerCase();
      const combo = e.shiftKey && key.length > 1 ? `shift+${key}` : key;
      const fn = ref.current[combo] ?? ref.current[key];
      if (fn) {
        // ne pas intercepter Espace sur un bouton focalisé (activation native)
        if (key === 'space' && (e.target as HTMLElement)?.closest('button, a, [role="slider"]')) return;
        e.preventDefault();
        fn(e);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [enabled]);
}
