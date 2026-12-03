'use client';

import { useEffect, useRef } from 'react';

/** Dessine une enveloppe (peaks normalisés) sur un canvas de largeur fixe, en miroir. */
export function WaveCanvas({ peaks, width, height, color, dim = false }: { peaks: number[]; width: number; height: number; color: string; dim?: boolean }) {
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
    if (peaks.length === 0) return;
    const mid = height / 2;
    const barW = 2;
    const gap = 1;
    const count = Math.floor(width / (barW + gap));
    ctx.fillStyle = color;
    ctx.globalAlpha = dim ? 0.28 : 0.9;
    for (let i = 0; i < count; i++) {
      const a = Math.floor((i * peaks.length) / count);
      const b = Math.max(a + 1, Math.floor(((i + 1) * peaks.length) / count));
      let m = 0;
      for (let j = a; j < b; j++) m = Math.max(m, peaks[j] ?? 0);
      const h = Math.max(1, m * (height - 6));
      ctx.fillRect(i * (barW + gap), mid - h / 2, barW, h);
    }
  }, [peaks, width, height, color, dim]);
  return <canvas ref={ref} style={{ width, height }} className="block" aria-hidden />;
}
