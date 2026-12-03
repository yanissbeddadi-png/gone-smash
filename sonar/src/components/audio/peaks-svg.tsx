import { useMemo } from 'react';
import { cn } from '@/lib/cn';

/** Enveloppe statique (SVG) — légère, utilisée pour les aperçus. */
export function PeaksSvg({ peaks, className, color = '#3A4558', progress = 0, progressColor = '#5488FF', bars = 160 }: { peaks: number[]; className?: string; color?: string; progress?: number; progressColor?: string; bars?: number }) {
  const data = useMemo(() => {
    if (peaks.length === 0) return [];
    const out: number[] = [];
    for (let i = 0; i < bars; i++) {
      const a = Math.floor((i * peaks.length) / bars);
      const b = Math.max(a + 1, Math.floor(((i + 1) * peaks.length) / bars));
      let m = 0;
      for (let j = a; j < b; j++) m = Math.max(m, peaks[j] ?? 0);
      out.push(m);
    }
    return out;
  }, [peaks, bars]);
  return (
    <svg viewBox={`0 0 ${bars} 100`} preserveAspectRatio="none" className={cn('h-full w-full', className)} aria-hidden>
      {data.map((v, i) => {
        const h = Math.max(2, v * 96);
        return <rect key={i} x={i + 0.15} y={50 - h / 2} width={0.7} height={h} rx={0.3} fill={i / bars < progress ? progressColor : color} />;
      })}
    </svg>
  );
}
