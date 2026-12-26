'use client';

import { useEffect, useRef, useState } from 'react';
import { useLocale } from 'next-intl';
import { Bar, BarChart, CartesianGrid, Tooltip, XAxis, YAxis } from 'recharts';
import { PLATFORM_FALLBACK_COLOR } from '@/lib/platform-colors';
import { formatCompactNumber, intlLocaleOf } from '@/lib/format';
import { OTHER_PLATFORM, type DailySeries } from '@/lib/traffic-ai-value';
import { formatTrafficBucketDate, getColor } from './_charts';
import { axisDays } from '@/lib/chart-axis';

/** An assistant's color on the page's palette; Other in the palette's grey. */
export function assistantColor(platform: string): string {
  return platform === OTHER_PLATFORM ? PLATFORM_FALLBACK_COLOR : getColor(platform);
}

/**
 * The section's daily stacked bars: one stack per assistant, the page's
 * platform colors. Loaded on its own (next/dynamic), as the page's other
 * charts are, so recharts stays out of the first bundle.
 */
export function AiValueBars({
  series,
  label,
  nameOf,
  format,
}: {
  series: DailySeries;
  /** The chart's accessible name. */
  label: string;
  nameOf: (platform: string) => string;
  /** A tooltip amount. */
  format: (value: number) => string;
}) {
  const locale = intlLocaleOf(useLocale());
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const update = () => setWidth(el.clientWidth);
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  return (
    <div ref={ref} role="img" aria-label={label} style={{ width: '100%', height: 220 }}>
      {width > 0 && (
        <BarChart
          width={width}
          height={220}
          data={series.points}
          margin={{ top: 8, right: 8, bottom: 0, left: 0 }}
        >
          <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--border)" />
          <XAxis
            dataKey="day"
            ticks={axisDays(
              series.points.map((p) => p.day),
              width,
            )}
            tickFormatter={(d: string) => formatTrafficBucketDate(d, { locale })}
            tick={{ fontSize: 11, fill: 'var(--muted-foreground)' }}
            tickLine={false}
            axisLine={false}
            minTickGap={24}
          />
          <YAxis
            width={44}
            tickFormatter={(v: number) => formatCompactNumber(v)}
            tick={{ fontSize: 11, fill: 'var(--muted-foreground)' }}
            tickLine={false}
            axisLine={false}
            allowDecimals={false}
          />
          <Tooltip
            cursor={{ fill: 'var(--muted)', opacity: 0.4 }}
            labelFormatter={(d) => formatTrafficBucketDate(String(d), { locale })}
            formatter={(v, name) => [format(Number(v) || 0), nameOf(String(name))]}
            contentStyle={{ fontSize: 12, borderRadius: 8 }}
          />
          {series.platforms.map((p) => (
            <Bar key={p} dataKey={p} stackId="value" fill={assistantColor(p)} />
          ))}
        </BarChart>
      )}
    </div>
  );
}
