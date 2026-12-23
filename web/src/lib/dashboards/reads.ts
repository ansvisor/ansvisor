import { getDateRange } from '@/lib/date-range';
import { mentionsQuery, type MentionsQuery } from '@/lib/mentions-filters';
import { mentionsPlatformOf } from '@/lib/brand-visibility';
import type { CitationsFilters } from '@/lib/actions/citations';
import type { TrafficDateWindow } from '@/lib/actions/traffic';
import type { DashboardFilters, DashboardRange, DashboardWidget, WidgetType } from './schema';

/**
 * Custom dashboards (#3643): what each widget reads, worked out from its
 * filters. Every widget reads through one of the existing page reads, with
 * the arguments its page would send for the same filters; widgets whose
 * reads match share one request (readKeyOf).
 */

/** The range a dashboard opens on when it has none of its own. */
export const DEFAULT_DASHBOARD_RANGE: DashboardRange = '30d';

export type DashboardReadKind = 'insights' | 'citations' | 'mentions' | 'traffic';

/** The read behind each widget type; a note reads nothing. */
export const WIDGET_READ: Record<WidgetType, DashboardReadKind | null> = {
  kpi: 'insights',
  'visibility-trend': 'insights',
  'share-of-voice': 'insights',
  'platform-breakdown': 'insights',
  'cited-domains': 'citations',
  'mentions-trend': 'mentions',
  'ai-traffic': 'traffic',
  note: null,
};

/**
 * The filters a widget reads with: its own when it has them, else the
 * dashboard's. A traffic widget only ever takes a range: its read has no
 * other filter.
 */
export function widgetFilters(widget: DashboardWidget, bar: DashboardFilters): DashboardFilters {
  if (widget.type === 'note') return {};
  const own = widget.settings.filters;
  const chosen: DashboardFilters = own ?? bar;
  if (widget.type === 'ai-traffic') return { range: chosen.range };
  return chosen;
}

/** Whether the widget keeps its own filters rather than the dashboard's. */
export const hasOwnFilters = (widget: DashboardWidget): boolean =>
  widget.type !== 'note' && widget.settings.filters !== undefined;

const DAY_MS = 86_400_000;
const day = (d: Date) => d.toISOString().slice(0, 10);

/** The last 12 months as a custom range's first and last UTC day. */
function lastYear(now: Date): { from: string; to: string } {
  return { from: day(new Date(now.getTime() - 364 * DAY_MS)), to: day(now) };
}

/** Insights' options (getInsightsData) for these filters, as the Overview sends them. */
export function insightsArgs(f: DashboardFilters, now: Date = new Date()) {
  const range = f.range ?? DEFAULT_DASHBOARD_RANGE;
  const window =
    range === '12m'
      ? getDateRange('custom', lastYear(now), now)
      : getDateRange(range, { from: '', to: '' }, now);
  return {
    model: f.platform || undefined,
    region: f.region || undefined,
    topicId: f.topicId || undefined,
    stage: f.stage || undefined,
    dateFrom: window.dateFrom,
    dateTo: window.dateTo,
    days: window.days,
    samePrompts: true,
  };
}

/** Citations' filters (getCitationsOverview) for these filters, as the Citations tab sends them. */
export function citationsArgs(f: DashboardFilters, now: Date = new Date()): CitationsFilters {
  const range = f.range ?? DEFAULT_DASHBOARD_RANGE;
  const base: CitationsFilters =
    range === '12m'
      ? (() => {
          const { from, to } = lastYear(now);
          return { datePreset: 'custom', dateFrom: from, dateTo: `${to}T23:59:59.999Z` };
        })()
      : {
          datePreset: range,
          dateFrom: new Date(
            now.getTime() - (range === '7d' ? 7 : range === '30d' ? 30 : 90) * DAY_MS,
          ).toISOString(),
        };
  return {
    ...base,
    platforms: f.platform ? [f.platform] : undefined,
    regions: f.region ? [f.region] : undefined,
    topicIds: f.topicId ? [f.topicId] : undefined,
  };
}

/** Mentions' query (getMentionsOverview) for these filters; Mentions has no stage filter. */
export function mentionsArgs(f: DashboardFilters, now: Date = new Date()): MentionsQuery | null {
  const range = f.range ?? DEFAULT_DASHBOARD_RANGE;
  const custom = range === '12m' ? lastYear(now) : { from: '', to: '' };
  return mentionsQuery({
    range: range === '12m' ? 'custom' : range,
    from: custom.from,
    to: custom.to,
    platform: f.platform ? mentionsPlatformOf(f.platform) : '',
    region: f.region ?? '',
    topic: f.topicId ?? '',
    q: '',
  });
}

/** AI traffic's window (getTrafficTrend) for a range. */
export function trafficArgs(f: DashboardFilters, now: Date = new Date()): TrafficDateWindow {
  const range = f.range ?? DEFAULT_DASHBOARD_RANGE;
  const days = range === '7d' ? 7 : range === '30d' ? 30 : range === '90d' ? 90 : 365;
  return { dateFrom: day(new Date(now.getTime() - (days - 1) * DAY_MS)), dateTo: day(now) };
}

export interface DashboardRead {
  kind: DashboardReadKind;
  args: unknown;
  /** The same kind and arguments share one key, and one request. */
  key: string;
}

/** The read a widget needs, or null for one that reads nothing. */
export function widgetRead(
  widget: DashboardWidget,
  bar: DashboardFilters,
  now: Date = new Date(),
): DashboardRead | null {
  const kind = WIDGET_READ[widget.type];
  if (!kind) return null;
  const f = widgetFilters(widget, bar);
  const args =
    kind === 'insights'
      ? insightsArgs(f, now)
      : kind === 'citations'
        ? citationsArgs(f, now)
        : kind === 'mentions'
          ? mentionsArgs(f, now)
          : trafficArgs(f, now);
  // Keyed by the filters, not the arguments: a window worked out from the
  // clock moves by milliseconds between widgets of one render.
  return { kind, args, key: `${kind}:${JSON.stringify(f)}` };
}
