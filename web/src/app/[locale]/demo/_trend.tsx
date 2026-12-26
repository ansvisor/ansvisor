'use client';

import { useEffect, useRef, useState } from 'react';
import { useLocale } from 'next-intl';
import { CartesianGrid, Line, LineChart, Tooltip, XAxis, YAxis } from 'recharts';
import { formatMonthDay } from '@/lib/format';
import { TREND_OWN_COLOR } from '@/lib/insights-trend';
import { numberFormat } from '@/lib/number-format';
import { demoDay, type DemoPeriod, type PublicDemoSnapshot } from '@/lib/public-demo/snapshot';

/** Days on the chart: a day or a week alone is too short to show a direction. */
const DAYS_SHOWN: Record<DemoPeriod, number> = { 1: 7, 7: 14, 30: 30 };
const HEIGHT = 280;

/** Your visibility and each competitor's, day by day up to the visitor's today. */
export function DemoTrend({
  snapshot,
  period,
}: {
  snapshot: PublicDemoSnapshot;
  period: DemoPeriod;
}) {
  const locale = useLocale();
  const f = numberFormat(locale);
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  // This file only loads in the browser, so its first render is already the visitor's day.
  const [today] = useState(() => new Date().toISOString().slice(0, 10));
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const observer = new ResizeObserver(() => setWidth(el.clientWidth));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const lines = [
    { key: 'you', name: snapshot.brand.name, color: TREND_OWN_COLOR },
    ...snapshot.competitors.map((c, i) => ({
      key: c.key,
      name: c.name,
      color: `var(--chart-competitor-${i + 1})`,
    })),
  ];
  const data = snapshot.trend.slice(-DAYS_SHOWN[period]).map((p) => ({
    day: demoDay(today, p.daysAgo),
    ...p.scores,
  }));
  const dayLabel = (day: string) => formatMonthDay(`${day}T00:00:00Z`, 'UTC', locale);
  const tick = { fontSize: 11, fill: 'var(--muted-foreground)' };

  return (
    <>
      <ul className="mb-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
        {lines.map((line) => (
          <li key={line.key} className="flex items-center gap-1.5">
            <span
              aria-hidden
              className="size-2 rounded-full"
              style={{ backgroundColor: line.color }}
            />
            <bdi>{line.name}</bdi>
          </li>
        ))}
      </ul>
      {/* Time runs left to right in every language, as on the app's charts. */}
      <div ref={ref} dir="ltr" style={{ width: '100%', height: HEIGHT }}>
        {width > 0 && (
          <LineChart
            width={width}
            height={HEIGHT}
            data={data}
            margin={{ top: 4, right: 12, left: -24, bottom: 0 }}
          >
            <CartesianGrid strokeDasharray="3 3" className="stroke-border" vertical={false} />
            <XAxis
              dataKey="day"
              tickFormatter={dayLabel}
              tick={tick}
              tickLine={false}
              axisLine={false}
              minTickGap={24}
            />
            <YAxis domain={[0, 80]} tick={tick} tickLine={false} axisLine={false} />
            <Tooltip
              isAnimationActive={false}
              content={({ active, payload, label }) =>
                active && payload?.length ? (
                  <div className="rounded-lg border bg-popover px-3 py-2 text-xs shadow-md">
                    <p className="mb-1 font-medium">{dayLabel(String(label))}</p>
                    {lines.map((line) => (
                      <p key={line.key} className="flex items-center gap-2">
                        <span
                          aria-hidden
                          className="size-2 rounded-full"
                          style={{ backgroundColor: line.color }}
                        />
                        <bdi className="text-muted-foreground">{line.name}</bdi>
                        <span className="ms-auto ps-3 font-medium tabular-nums">
                          {f.number(Number(payload[0].payload[line.key]))}
                        </span>
                      </p>
                    ))}
                  </div>
                ) : null
              }
            />
            {lines.map((line) => (
              <Line
                key={line.key}
                type="monotone"
                dataKey={line.key}
                stroke={line.color}
                strokeWidth={line.key === 'you' ? 2.5 : 1.5}
                dot={false}
                isAnimationActive={false}
              />
            ))}
          </LineChart>
        )}
      </div>
    </>
  );
}
