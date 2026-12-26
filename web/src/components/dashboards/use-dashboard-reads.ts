'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { getCitationsOverview, getInsightsData, getMentionsOverview } from '@/lib/visibility-reads';
import { getTrafficTrend } from '@/lib/traffic-reads';
import { widgetRead, type DashboardRead } from '@/lib/dashboards/reads';
import type { DashboardFilters, DashboardWidget } from '@/lib/dashboards/schema';
import type { MentionsQuery } from '@/lib/mentions-filters';
import type { CitationsFilters } from '@/lib/actions/citations';
import type { TrafficDateWindow } from '@/lib/actions/traffic';

export type ReadState =
  | { status: 'loading' }
  | { status: 'ok'; data: unknown }
  | { status: 'error' };

/** One read, through the same routes the Visibility and AI Traffic pages read through. */
function run(brandId: string, read: DashboardRead): Promise<unknown> {
  switch (read.kind) {
    case 'insights':
      return getInsightsData(brandId, read.args as Parameters<typeof getInsightsData>[1]);
    case 'citations':
      return getCitationsOverview(brandId, read.args as CitationsFilters);
    case 'mentions':
      return read.args
        ? getMentionsOverview(brandId, read.args as MentionsQuery)
        : Promise.reject(new Error('No window'));
    case 'traffic':
      return getTrafficTrend(brandId, read.args as TrafficDateWindow);
  }
}

/** One object for every read on its way, so a card waiting isn't drawn again. */
const LOADING: ReadState = { status: 'loading' };

/**
 * The reads a dashboard's widgets need, side by side and each sent once:
 * widgets that read the same thing with the same filters share it, and a
 * filter changed while reads are on their way doesn't send them again when
 * it comes back. What was read stays while the brand is open, so a range
 * picked again shows at once. A new `attempt` (Retry) reads again only what
 * failed. Returns each widget's read state by widget id.
 */
export function useDashboardReads(
  brandId: string,
  widgets: DashboardWidget[],
  bar: DashboardFilters,
  attempt = 0,
): Record<string, ReadState> {
  const reads = useMemo(() => {
    const byWidget = new Map<string, DashboardRead>();
    for (const widget of widgets) {
      const read = widgetRead(widget, bar);
      if (read) byWidget.set(widget.id, read);
    }
    return byWidget;
  }, [widgets, bar]);

  const unique = useMemo(() => {
    const byKey = new Map<string, DashboardRead>();
    for (const read of reads.values()) byKey.set(read.key, read);
    return byKey;
  }, [reads]);
  const keys = [...unique.keys()].sort().join('|');

  const [results, setResults] = useState<{ brandId: string; byKey: Record<string, ReadState> }>({
    brandId,
    byKey: {},
  });
  // What was asked for this brand, and how it ended: read by the effect
  // below without waiting for a render.
  const asked = useRef({ brandId, attempt, byKey: new Map<string, ReadState['status']>() });

  useEffect(() => {
    if (asked.current.brandId !== brandId) {
      asked.current = { brandId, attempt, byKey: new Map() };
    }
    const mine = asked.current;
    const again = mine.attempt !== attempt;
    mine.attempt = attempt;
    const settle = (key: string, state: ReadState) => {
      // Another brand is open by now.
      if (asked.current !== mine) return;
      mine.byKey.set(key, state.status);
      setResults((r) => ({
        brandId,
        byKey: { ...(r.brandId === brandId ? r.byKey : {}), [key]: state },
      }));
    };
    for (const [key, read] of unique) {
      const status = mine.byKey.get(key);
      if (status && !(again && status === 'error')) continue;
      if (status) settle(key, LOADING);
      mine.byKey.set(key, 'loading');
      run(brandId, read).then(
        (data) => settle(key, { status: 'ok', data }),
        (err: unknown) => {
          console.warn('[dashboards] a widget read failed', err);
          settle(key, { status: 'error' });
        },
      );
    }
    // `keys` stands for `unique`: the same reads, the same requests.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [brandId, keys, attempt]);

  const byWidget: Record<string, ReadState> = {};
  for (const [widgetId, read] of reads) {
    byWidget[widgetId] =
      (results.brandId === brandId ? results.byKey[read.key] : undefined) ?? LOADING;
  }
  return byWidget;
}
