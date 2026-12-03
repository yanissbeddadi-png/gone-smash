'use client';

import { Area, AreaChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { usePlayer, usePlayerState } from '@/components/audio/player-context';
import { formatTime } from '@/lib/format';
import type { MusicalSection } from '@/types';
import { chartTheme } from './chart-theme';

export function EnergyChart({ data, sections, measured }: { data: { t: number; value: number }[]; sections: MusicalSection[]; measured: boolean }) {
  const engine = usePlayer();
  const time = usePlayerState((s) => Math.round(s.currentTime * 2) / 2);
  return (
    <div className="h-56" role="img" aria-label={`Courbe d’énergie ${measured ? 'mesurée' : 'de démonstration'} sur ${formatTime(data[data.length - 1]?.t ?? 0)}`}>
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart
          data={data}
          margin={{ left: -18, right: 6, top: 8, bottom: 0 }}
          onClick={(state) => {
            const label = (state as { activeLabel?: number | string } | null)?.activeLabel;
            if (label !== undefined && engine) engine.seek(Number(label));
          }}
        >
          <defs>
            <linearGradient id="energyFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={chartTheme.accent} stopOpacity={0.45} />
              <stop offset="100%" stopColor={chartTheme.accent} stopOpacity={0} />
            </linearGradient>
          </defs>
          <XAxis dataKey="t" type="number" domain={[0, 'dataMax']} tickFormatter={(v) => formatTime(Number(v))} tick={chartTheme.tick} axisLine={false} tickLine={false} minTickGap={40} />
          <YAxis domain={[0, 1]} tick={chartTheme.tick} axisLine={false} tickLine={false} tickFormatter={(v) => `${Math.round(Number(v) * 100)}`} />
          {sections.slice(1).map((s) => (
            <ReferenceLine key={s.id} x={s.start} stroke="#252D3A" strokeDasharray="3 3" />
          ))}
          <ReferenceLine x={time} stroke="#F3F4F6" strokeWidth={1} />
          <Tooltip {...chartTheme.tooltip} labelFormatter={(v) => formatTime(Number(v))} formatter={(v) => [`${Math.round(Number(v) * 100)} / 100`, measured ? 'Énergie (RMS mesuré)' : 'Énergie (démo)']} />
          <Area type="monotone" dataKey="value" stroke={chartTheme.accent} strokeWidth={1.5} fill="url(#energyFill)" isAnimationActive={false} />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}
