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

/**
 * The reads a dashboard's widgets need, each sent once: widgets that read
 * the same thing with the same filters share it. `attempt` reads them all
 * again (Retry). Returns each widget's read state by widget id.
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

  const [results, setResults] = useState<{ scope: string; byKey: Record<string, ReadState> }>({
    scope: '',
    byKey: {},
  });
  const scope = `${brandId}#${attempt}`;
  // What has been read for this scope: a widget added while editing reads
  // only what no other widget already read.
  const done = useRef(results);
  useEffect(() => {
    done.current = results;
  }, [results]);

  useEffect(() => {
    let live = true;
    for (const [key, read] of unique) {
      const had = done.current.scope === scope ? done.current.byKey[key] : undefined;
      if (had && had.status !== 'loading') continue;
      run(brandId, read).then(
        (data) => {
          if (live)
            setResults((r) => ({
              scope,
              byKey: { ...(r.scope === scope ? r.byKey : {}), [key]: { status: 'ok', data } },
            }));
        },
        (err: unknown) => {
          console.warn('[dashboards] a widget read failed', err);
          if (live)
            setResults((r) => ({
              scope,
              byKey: { ...(r.scope === scope ? r.byKey : {}), [key]: { status: 'error' } },
            }));
        },
      );
    }
    return () => {
      live = false;
    };
    // `keys` stands for `unique`: the same reads, the same requests.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [brandId, keys, scope]);

  const byWidget: Record<string, ReadState> = {};
  for (const [widgetId, read] of reads) {
    byWidget[widgetId] = (results.scope === scope ? results.byKey[read.key] : undefined) ?? {
      status: 'loading',
    };
  }
  return byWidget;
}
