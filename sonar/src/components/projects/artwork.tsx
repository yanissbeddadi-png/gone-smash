import { cn } from '@/lib/cn';

/** Pochette générée (aucune image distante) à partir d'une teinte et du titre. */
export function Artwork({ hue, title, size = 40, className }: { hue: number; title: string; size?: number; className?: string }) {
  const initials = title
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? '')
    .join('');
  return (
    <div
      aria-hidden
      className={cn('relative shrink-0 overflow-hidden rounded-lg border border-white/5', className)}
      style={{
        width: size,
        height: size,
        background: `radial-gradient(120% 120% at 20% 10%, hsl(${hue} 70% 55% / 0.85), hsl(${(hue + 40) % 360} 55% 22%) 60%, #0d1118)`,
      }}
    >
      <svg viewBox="0 0 40 40" className="absolute inset-0 h-full w-full opacity-40">
        {[0, 1, 2, 3].map((i) => (
          <circle key={i} cx="30" cy="30" r={6 + i * 6} fill="none" stroke="white" strokeOpacity={0.35 - i * 0.07} strokeWidth="0.6" />
        ))}
      </svg>
      {size >= 56 && <span className="absolute bottom-1.5 left-2 text-[11px] font-semibold tracking-wide text-white/85">{initials}</span>}
    </div>
  );
}
