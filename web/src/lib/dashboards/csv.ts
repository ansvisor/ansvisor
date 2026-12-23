import { csvLine } from '@/lib/csv';
import { inSourceScope } from '@/lib/citations/scope';
import { mentionTrend, type MentionsOverview } from '@/lib/mentions-overview';
import type { CitationsOverview } from '@/lib/actions/citations';
import type { InsightsData } from '@/lib/actions/tracking';
import type { TrafficTrendPoint } from '@/lib/actions/traffic';
import type { KpiSeriesDay } from '@/lib/insights-kpis';
import type { DashboardWidget } from './schema';

/**
 * Custom dashboards (#3643): a widget's raw data as CSV, built in the
 * browser from what the widget already read: no request of its own. The
 * columns are stable machine names (a sheet or a script reads them), the
 * rows what the card shows.
 */

export interface WidgetTable {
  headers: string[];
  rows: Record<string, unknown>[];
}

const SERIES_METRICS = [
  'mentions',
  'citations',
  'netSentiment',
  'coverage',
  'shareOfVoice',
  'avgPosition',
  'citationRate',
  'firstPlace',
  'citationShare',
] as const satisfies readonly (keyof KpiSeriesDay)[];

const isSeriesMetric = (metric: string): metric is (typeof SERIES_METRICS)[number] =>
  (SERIES_METRICS as readonly string[]).includes(metric);

/** The widget's rows, or null for one without data (a note, or nothing read). */
export function widgetTable(widget: DashboardWidget, data: unknown): WidgetTable | null {
  if (widget.type === 'note' || data == null) return null;
  switch (widget.type) {
    case 'kpi': {
      const insights = data as InsightsData;
      const metric = widget.settings.metric;
      if (metric === 'visibility') {
        const you = insights.trend?.entities.find((e) => e.isOwnBrand)?.key ?? 'you';
        return {
          headers: ['day', 'visibility'],
          rows: (insights.trend?.points ?? []).map((p) => ({
            day: p.day,
            visibility: p.values[you] ?? null,
          })),
        };
      }
      if (isSeriesMetric(metric)) {
        return {
          headers: ['day', metric],
          rows: (insights.kpiSeries ?? []).map((d) => ({ day: d.day, [metric]: d[metric] })),
        };
      }
      const value =
        metric === 'trackedPrompts'
          ? insights.trackedPrompts.activeInPeriod
          : insights.summary.totalResults;
      return { headers: [metric], rows: [{ [metric]: value }] };
    }
    case 'visibility-trend': {
      const trend = (data as InsightsData).trend;
      if (!trend) return null;
      const entities = trend.entities;
      const headers = ['day', 'answers', ...entities.map((e) => e.name)];
      return {
        headers,
        rows: trend.points.map((p) => ({
          day: p.day,
          answers: p.answers,
          ...Object.fromEntries(entities.map((e) => [e.name, p.values[e.key] ?? null])),
        })),
      };
    }
    case 'share-of-voice': {
      const brands = (data as InsightsData).competitors.brands;
      return {
        headers: ['brand', 'visibility_rate', 'visible_prompts', 'prompts', 'change'],
        rows: brands.map((b) => ({
          brand: b.name,
          visibility_rate: b.visibilityRate,
          visible_prompts: b.visiblePrompts,
          prompts: b.promptCount,
          change: b.change,
        })),
      };
    }
    case 'platform-breakdown': {
      const rows = (data as InsightsData).platforms ?? [];
      return {
        headers: [
          'platform',
          'answers',
          'visibility',
          'change',
          'coverage',
          'share_of_voice',
          'avg_position',
        ],
        rows: rows.map((r) => ({
          platform: r.name,
          answers: r.runs,
          visibility: r.visibility,
          change: r.change,
          coverage: r.coverage,
          share_of_voice: r.shareOfVoice,
          avg_position: r.avgPosition,
        })),
      };
    }
    case 'cited-domains': {
      const scope = widget.settings.scope ?? 'all';
      const rows = (data as CitationsOverview).rows
        .filter((row) => inSourceScope(row.category, scope))
        .slice(0, widget.settings.rows ?? 10);
      return {
        headers: ['domain', 'category', 'citations', 'answers_citing', 'usage_pct'],
        rows: rows.map((r) => ({
          domain: r.domain,
          category: r.category,
          citations: r.totalCitations,
          answers_citing: r.resultsCiting,
          usage_pct: r.usagePct,
        })),
      };
    }
    case 'mentions-trend':
      return {
        headers: [
          'day',
          'answers',
          'answers_mentioning',
          'mentions',
          'mention_rate',
          'net_sentiment',
        ],
        rows: mentionTrend(data as MentionsOverview).map((d) => ({
          day: d.day,
          answers: d.answers,
          answers_mentioning: d.mentions,
          mentions: d.occurrences,
          mention_rate: d.rate,
          net_sentiment: d.net,
        })),
      };
    case 'ai-traffic': {
      const points = data as TrafficTrendPoint[];
      const platforms = [
        ...new Set(points.flatMap((p) => Object.keys(p).filter((k) => k !== 'date'))),
      ].sort();
      return {
        headers: ['date', ...platforms],
        rows: points.map((p) => ({
          date: p.date,
          ...Object.fromEntries(platforms.map((k) => [k, p[k] ?? 0])),
        })),
      };
    }
  }
}

export function widgetCsv(widget: DashboardWidget, data: unknown): string | null {
  const table = widgetTable(widget, data);
  if (!table) return null;
  // Headers escaped too: a column named after a brand may hold a comma.
  return [
    csvLine(table.headers),
    ...table.rows.map((row) => csvLine(table.headers.map((header) => row[header]))),
  ].join('\n');
}

/** A file name from the dashboard's and the widget's names, and the day. */
export function widgetCsvName(dashboard: string, widget: string, day: string): string {
  const slug = (s: string) =>
    s
      .replace(/ı/g, 'i')
      .normalize('NFKD')
      .replace(/[̀-ͯ]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40);
  return [slug(dashboard), slug(widget), day].filter(Boolean).join('-') + '.csv';
}
