'use client';

import { Bar, BarChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { chartTheme } from '@/components/charts/chart-theme';

export function GenreChart({ data }: { data: { genre: string; count: number }[] }) {
  return (
    <div className="h-44" role="img" aria-label={`Répartition par genre : ${data.map((d) => `${d.genre} ${d.count}`).join(', ')}`}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} layout="vertical" margin={{ left: 0, right: 8, top: 0, bottom: 0 }}>
          <XAxis type="number" hide allowDecimals={false} />
          <YAxis type="category" dataKey="genre" width={96} tick={chartTheme.tick} axisLine={false} tickLine={false} />
          <Tooltip {...chartTheme.tooltip} formatter={(v) => [v, 'Projets']} />
          <Bar dataKey="count" fill={chartTheme.accent} radius={[0, 4, 4, 0]} barSize={14} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
