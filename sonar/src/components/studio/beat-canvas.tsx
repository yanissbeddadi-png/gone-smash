'use client';

import { useEffect, useRef } from 'react';

/**
 * Temps de la grille rythmique dessinés à l'échelle du studio (pps = pixels par seconde).
 * `mode="ticks"` : rangée dédiée (hauteur = force de l'attaque) ; `mode="lines"` : traits fins en
 * surimpression sur une piste. Canvas : plusieurs milliers de temps sans nœud DOM.
 */
export function BeatCanvas({ times, strengths, pps, width, height, mode }: { times: number[]; strengths: number[]; pps: number; width: number; height: number; mode: 'ticks' | 'lines' }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 30000 / Math.max(1, width), 2);
    canvas.width = Math.max(1, Math.floor(width * dpr));
    canvas.height = Math.floor(height * dpr);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);
    // Trop serrés pour être lisibles (< 3 px) : on n'en dessine qu'un sur n.
    const median = times.length > 1 ? (times[times.length - 1]! - times[0]!) / (times.length - 1) : 1;
    const every = Math.max(1, Math.ceil(3 / Math.max(1e-6, median * pps)));
    ctx.fillStyle = 'rgb(94 234 212)';
    for (let i = 0; i < times.length; i += every) {
      const x = Math.round(times[i]! * pps);
      const s = strengths[i] ?? 0.5;
      if (mode === 'ticks') {
        const h = 4 + s * (height - 8);
        ctx.globalAlpha = 0.4 + 0.55 * s;
        ctx.fillRect(x, height - h - 2, 1, h);
      } else {
        ctx.globalAlpha = 0.18;
        ctx.fillRect(x, 0, 1, height);
      }
    }
  }, [times, strengths, pps, width, height, mode]);
  return <canvas ref={ref} style={{ width, height }} className="pointer-events-none absolute left-0 top-0 block" aria-hidden />;
}
