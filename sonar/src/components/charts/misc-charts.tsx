'use client';

import { Bar, BarChart, PolarAngleAxis, PolarGrid, Radar, RadarChart, ResponsiveContainer, Tooltip, XAxis, YAxis, Cell, Line, LineChart } from 'recharts';
import { sectionColor } from '@/config/modules';
import { formatTime } from '@/lib/format';
import type { MusicalSection } from '@/types';
import { chartTheme } from './chart-theme';

export function SectionDurationChart({ sections }: { sections: MusicalSection[] }) {
  const data = sections.map((s) => ({ label: s.label, duration: Math.round(s.end - s.start), kind: s.kind, energy: Math.round(s.energy * 100) }));
  return (
    <div className="h-56" role="img" aria-label="Durée et énergie par section">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ left: -18, right: 4, top: 8, bottom: 0 }}>
          <XAxis dataKey="label" tick={chartTheme.tick} axisLine={false} tickLine={false} interval={0} angle={-30} textAnchor="end" height={48} />
          <YAxis tick={chartTheme.tick} axisLine={false} tickLine={false} />
          <Tooltip {...chartTheme.tooltip} formatter={(v, n) => (n === 'duration' ? [formatTime(Number(v)), 'Durée'] : [v, n])} />
          <Bar dataKey="duration" radius={[4, 4, 0, 0]}>
            {data.map((d, i) => (
              <Cell key={i} fill={sectionColor[d.kind]} />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export function MoodRadar({ data }: { data: { axis: string; value: number }[] }) {
  return (
    <div className="h-64" role="img" aria-label={`Profil : ${data.map((d) => `${d.axis} ${d.value}`).join(', ')}`}>
      <ResponsiveContainer width="100%" height="100%">
        <RadarChart data={data} outerRadius="72%">
          <PolarGrid stroke={chartTheme.grid} />
          <PolarAngleAxis dataKey="axis" tick={{ ...chartTheme.tick, fill: chartTheme.text }} />
          <Tooltip {...chartTheme.tooltip} />
          <Radar dataKey="value" stroke={chartTheme.violet} fill={chartTheme.violet} fillOpacity={0.25} isAnimationActive={false} />
        </RadarChart>
      </ResponsiveContainer>
    </div>
  );
}

export function SpectrumChart({ data }: { data: { band: string; value: number; reference: number }[] }) {
  return (
    <div className="h-56" role="img" aria-label="Balance spectrale comparée à une référence">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ left: -18, right: 4, top: 8, bottom: 0 }}>
          <XAxis dataKey="band" tick={chartTheme.tick} axisLine={false} tickLine={false} interval={0} />
          <YAxis domain={[0, 1]} tick={chartTheme.tick} axisLine={false} tickLine={false} />
          <Tooltip {...chartTheme.tooltip} formatter={(v, n) => [Math.round(Number(v) * 100), n === 'value' ? 'Morceau' : 'Référence du genre']} />
          <Bar dataKey="reference" fill="#2A3344" radius={[3, 3, 0, 0]} />
          <Bar dataKey="value" fill={chartTheme.accent} radius={[3, 3, 0, 0]} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export function SimpleBarChart({ data, xKey, yKey, color = chartTheme.accent, yLabel, height = 'h-52' }: { data: Record<string, string | number>[]; xKey: string; yKey: string; color?: string; yLabel: string; height?: string }) {
  return (
    <div className={height} role="img" aria-label={yLabel}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ left: -18, right: 4, top: 8, bottom: 0 }}>
          <XAxis dataKey={xKey} tick={chartTheme.tick} axisLine={false} tickLine={false} interval={0} />
          <YAxis tick={chartTheme.tick} axisLine={false} tickLine={false} />
          <Tooltip {...chartTheme.tooltip} formatter={(v) => [v, yLabel]} />
          <Bar dataKey={yKey} fill={color} radius={[3, 3, 0, 0]} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export function TimeLineChart({ data, xKey, yKey, yLabel, color = chartTheme.violet }: { data: Record<string, number>[]; xKey: string; yKey: string; yLabel: string; color?: string }) {
  return (
    <div className="h-52" role="img" aria-label={yLabel}>
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={data} margin={{ left: -6, right: 6, top: 8, bottom: 0 }}>
          <XAxis dataKey={xKey} type="number" domain={[0, 'dataMax']} tickFormatter={(v) => formatTime(Number(v))} tick={chartTheme.tick} axisLine={false} tickLine={false} minTickGap={40} />
          <YAxis tick={chartTheme.tick} axisLine={false} tickLine={false} />
          <Tooltip {...chartTheme.tooltip} labelFormatter={(v) => formatTime(Number(v))} formatter={(v) => [v, yLabel]} />
          <Line type="monotone" dataKey={yKey} stroke={color} dot={false} strokeWidth={1.5} isAnimationActive={false} />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}
