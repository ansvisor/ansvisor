/**
 * Visibility › Overview's "What we earned you" card (Plan v3 item 5): the
 * brand's visibility from the day it started with Ansvisor to today, the
 * months it gained in, its rank among competitors then and now, and the AI
 * visits its site got. Pure: the card reads what the Overview already reads
 * (getInsightsSections' trend, trend markers and competitors; AI Traffic's
 * sources and trend) and these turn it into the card's figures. Nothing is
 * estimated here: every number is one of those reads, averaged or summed.
 */

import type { DailyTrendPoint } from '@/lib/insights-trend-daily';
import { trendMarkers, type CompletedAction, type TrendMarkerData } from '@/lib/insights-trend';
import { rankSummary } from '@/lib/insights-summary';
import { googleSourceStatus, snippetStateOf } from '@/lib/traffic-sources';
import type { TrafficSources, TrafficTrendPoint } from '@/lib/actions/traffic';

export type EarnedPeriod = 'since' | 'month';

/** The longest period the card covers: past it, "Since you started" becomes "Last 12 months". */
export const EARNED_MAX_DAYS = 365;
/** Days averaged at each end of the visibility line, so one day's answers never make the change. */
export const EDGE_DAYS = 7;
/** Days at each end of the period the AI visits compare, at most. */
export const TRAFFIC_COMPARE_DAYS = 30;
/** Fewer days than this at each end and the visits aren't compared. */
const TRAFFIC_COMPARE_MIN_DAYS = 7;

const DAY_MS = 86_400_000;
const dayMs = (day: string) => Date.parse(`${day}T00:00:00Z`);
const isoDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const round1 = (n: number) => Math.round(n * 10) / 10;

/** Today as a UTC day, as the daily rollups date their rows. */
export function utcDay(now: Date): string {
  return now.toISOString().slice(0, 10);
}

/** The brand's first day (its creation, as isFirstDays reads it), never after today. */
export function startDayOf(createdAt: string | null | undefined, today: string): string {
  const ms = createdAt ? Date.parse(createdAt) : NaN;
  if (!Number.isFinite(ms)) return today;
  const day = isoDay(ms);
  return day > today ? today : day;
}

export interface EarnedWindow {
  from: string;
  to: string;
  /** Calendar days, both ends counted. */
  days: number;
  /** The brand started more than EARNED_MAX_DAYS ago: the window is the last 12 months. */
  capped: boolean;
}

/**
 * The days a period covers. Since you started: the start day to today, or
 * the last 12 months once the brand is older. This month: the first of the
 * month (UTC) to today, or the start day when the brand began this month.
 */
export function earnedWindow(period: EarnedPeriod, startDay: string, today: string): EarnedWindow {
  const earliest = isoDay(dayMs(today) - (EARNED_MAX_DAYS - 1) * DAY_MS);
  let from: string;
  let capped = false;
  if (period === 'month') {
    const first = `${today.slice(0, 7)}-01`;
    from = startDay > first ? startDay : first;
  } else {
    capped = startDay < earliest;
    from = capped ? earliest : startDay;
  }
  return { from, to: today, days: Math.round((dayMs(today) - dayMs(from)) / DAY_MS) + 1, capped };
}

/** The pill's length: "30 days" up to six weeks, then whole months, or "Last 12 months". */
export type PeriodLength =
  | { unit: 'days'; count: number }
  | { unit: 'months'; count: number }
  | { unit: 'last12' };

export function periodLength(window: Pick<EarnedWindow, 'days' | 'capped'>): PeriodLength {
  if (window.capped) return { unit: 'last12' };
  if (window.days <= 45) return { unit: 'days', count: window.days };
  return { unit: 'months', count: Math.max(2, Math.round(window.days / 30.44)) };
}

/** The default period: Since you started (which reads "Last 12 months" once the brand is older). */
export const DEFAULT_EARNED_PERIOD: EarnedPeriod = 'since';

/** The brand's own score on each day that had answers, in day order. */
export function scoreDays(daily: DailyTrendPoint[], key = 'you'): { day: string; value: number }[] {
  return daily
    .filter((p) => typeof p.values?.[key] === 'number' && Number.isFinite(p.values[key]))
    .map((p) => ({ day: p.day, value: p.values[key] }))
    .sort((a, b) => a.day.localeCompare(b.day));
}

const mean = (values: number[]) => values.reduce((a, v) => a + v, 0) / values.length;

/**
 * Where visibility started and where it is: the average of the first and the
 * last days with answers (EDGE_DAYS at most each, fewer on a short period so
 * the two never share a day), and the change between them. Null with fewer
 * than two days to compare.
 */
export function visibilityChange(
  days: { day: string; value: number }[],
): { start: number; now: number; change: number } | null {
  if (days.length < 2) return null;
  const k = Math.min(EDGE_DAYS, Math.floor(days.length / 2));
  const start = round1(mean(days.slice(0, k).map((d) => d.value)));
  const now = round1(mean(days.slice(-k).map((d) => d.value)));
  return { start, now, change: round1(now - start) };
}

/**
 * Each calendar month's gain: its average score less the month before's (the
 * first month's, less the start value), for the strip under the chart.
 */
export function monthlyGains(
  days: { day: string; value: number }[],
  start: number,
): { month: string; gain: number }[] {
  const byMonth = new Map<string, number[]>();
  for (const d of days) {
    const month = d.day.slice(0, 7);
    byMonth.set(month, [...(byMonth.get(month) ?? []), d.value]);
  }
  let before = start;
  return [...byMonth.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([month, values]) => {
      const avg = round1(mean(values));
      const gain = round1(avg - before);
      before = avg;
      return { month, gain };
    });
}

/** A completed action drawn on the chart: its day and the actions done that day. */
export interface EarnedMarker {
  day: string;
  actions: CompletedAction[];
}

/** The latest days actions were completed (three at most), as the trend card marks them. */
export function earnedMarkers(
  data: TrendMarkerData | null | undefined,
  daily: DailyTrendPoint[],
): EarnedMarker[] {
  if (!data?.actionsCompleted?.length) return [];
  return trendMarkers({ ...data, promptsAdded: [], notes: [] }, daily)
    .filter((m): m is Extract<typeof m, { kind: 'actions' }> => m.kind === 'actions')
    .filter((m) => m.date !== null)
    .map((m) => ({ day: m.day, actions: m.actions }));
}

/** The chart's line and area as SVG paths, in a `width` × `height` box with `pad` above. */
export function chartPaths(
  days: { day: string; value: number }[],
  from: string,
  to: string,
  width: number,
  height: number,
  pad = 8,
): {
  line: string;
  area: string;
  x: (day: string) => number;
  y: (value: number) => number;
  /** The values at the bottom and top of the drawing, for its axis. */
  low: number;
  high: number;
} {
  const span = Math.max(1, dayMs(to) - dayMs(from));
  const max = Math.max(1, ...days.map((d) => d.value));
  const min = Math.min(max, ...days.map((d) => d.value));
  const low = Math.max(0, min - (max - min) * 0.25);
  const range = Math.max(1, max - low);
  const x = (day: string) => round1(((dayMs(day) - dayMs(from)) / span) * width);
  const y = (value: number) => round1(pad + (1 - (value - low) / range) * (height - pad));
  const points = days.map((d) => `${x(d.day)},${y(d.value)}`);
  const line = points.length ? `M${points.join(' L')}` : '';
  const area = points.length
    ? `${line} L${x(days[days.length - 1].day)},${height} L${x(days[0].day)},${height} Z`
    : '';
  return { line, area, x, y, low, high: low + range };
}

/**
 * The values the chart's axis names, top to bottom: the top and bottom of
 * the drawing and the middle, each rounded to a whole point so the labels
 * read cleanly. Rounding can make two meet on a flat line: they're named once.
 */
export function axisTicks(low: number, high: number): number[] {
  const ticks = [high, (high + low) / 2, low].map((v) => Math.round(v));
  return ticks.filter((v, i) => ticks.indexOf(v) === i);
}

/** The brand's rank among the competitors read for a window; null when it isn't on the board. */
export function rankOf(
  brands: { name: string; score: number | null; isOwnBrand: boolean }[] | null | undefined,
): { rank: number; count: number } | null {
  const summary = brands ? rankSummary(brands) : null;
  return summary ? { rank: summary.rank, count: summary.count } : null;
}

/**
 * The rank ladder: where the brand ranked in its first week, mid-period (on
 * a period of three weeks or more) and now, each read on its own window;
 * null without a start and a now. A middle rung equal to both ends is left out.
 */
export function rankLadder(
  start: { rank: number; count: number } | null,
  middle: { rank: number; count: number } | null,
  now: { rank: number; count: number } | null,
): { ranks: number[]; count: number } | null {
  if (!start || !now) return null;
  const ranks = [start.rank];
  if (middle && !(middle.rank === start.rank && middle.rank === now.rank)) ranks.push(middle.rank);
  ranks.push(now.rank);
  return { ranks, count: now.count };
}

/** The 7-day windows the ladder reads: the first week, the middle one and the last. */
export function ladderWindows(window: EarnedWindow): {
  start: { from: string; to: string };
  middle: { from: string; to: string } | null;
  now: { from: string; to: string };
} {
  const week = (fromMs: number) => ({
    from: isoDay(fromMs),
    to: isoDay(Math.min(fromMs + (EDGE_DAYS - 1) * DAY_MS, dayMs(window.to))),
  });
  const startMs = dayMs(window.from);
  const endMs = dayMs(window.to);
  const nowFrom = Math.max(startMs, endMs - (EDGE_DAYS - 1) * DAY_MS);
  const middle =
    window.days >= EDGE_DAYS * 3
      ? week(startMs + Math.floor((window.days - EDGE_DAYS) / 2) * DAY_MS)
      : null;
  return { start: week(startMs), middle, now: week(nowFrom) };
}

/** Whether AI traffic reaches Ansvisor: the snippet was ever seen, or Google Analytics is connected. */
export function trafficConnected(sources: TrafficSources | null | undefined): boolean {
  if (!sources) return false;
  if (snippetStateOf(sources) !== 'not_detected') return true;
  return googleSourceStatus(sources.ga) === 'connected';
}

export interface EarnedTraffic {
  /** Visits in the period. */
  total: number;
  /** The last days' visits against the period's first days of the same length; null on a short period. */
  compare: { days: number; current: number; baseline: number; percent: number | null } | null;
  /** Each calendar month's visits; `partial` for a month the period starts or ends inside. */
  months: { month: string; visits: number; partial: boolean }[];
  /** Visits by platform in the period, most first. */
  platforms: { platform: string; visits: number }[];
}

/**
 * The AI visits card from AI Traffic's daily trend (getTrafficTrend): the
 * period's total, its last days against its first ones (TRAFFIC_COMPARE_DAYS
 * at most, never overlapping), its months and its platforms.
 */
export function earnedTraffic(points: TrafficTrendPoint[], window: EarnedWindow): EarnedTraffic {
  const byDay = new Map<string, number>();
  const byPlatform = new Map<string, number>();
  for (const point of points) {
    const day = String(point.date).slice(0, 10);
    if (day < window.from || day > window.to) continue;
    for (const [key, value] of Object.entries(point)) {
      if (key === 'date' || typeof value !== 'number' || !Number.isFinite(value)) continue;
      byDay.set(day, (byDay.get(day) ?? 0) + value);
      byPlatform.set(key, (byPlatform.get(key) ?? 0) + value);
    }
  }
  const total = [...byDay.values()].reduce((a, v) => a + v, 0);

  const k = Math.min(TRAFFIC_COMPARE_DAYS, Math.floor(window.days / 2));
  let compare: EarnedTraffic['compare'] = null;
  if (k >= TRAFFIC_COMPARE_MIN_DAYS) {
    const firstEnd = isoDay(dayMs(window.from) + (k - 1) * DAY_MS);
    const lastStart = isoDay(dayMs(window.to) - (k - 1) * DAY_MS);
    let baseline = 0;
    let current = 0;
    for (const [day, visits] of byDay) {
      if (day <= firstEnd) baseline += visits;
      if (day >= lastStart) current += visits;
    }
    compare = {
      days: k,
      current,
      baseline,
      percent: baseline > 0 ? Math.round(((current - baseline) / baseline) * 100) : null,
    };
  }

  const months: EarnedTraffic['months'] = [];
  for (
    let cursor = `${window.from.slice(0, 7)}-01`;
    cursor <= window.to;
    cursor = isoDay(Date.UTC(Number(cursor.slice(0, 4)), Number(cursor.slice(5, 7)), 1))
  ) {
    const month = cursor.slice(0, 7);
    let visits = 0;
    for (const [day, v] of byDay) if (day.startsWith(month)) visits += v;
    const lastDay = isoDay(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0));
    months.push({
      month,
      visits,
      partial: window.from > `${month}-01` || window.to < lastDay,
    });
  }

  return {
    total,
    compare,
    months,
    platforms: [...byPlatform.entries()]
      .filter(([, visits]) => visits > 0)
      .sort((a, b) => b[1] - a[1])
      .map(([platform, visits]) => ({ platform, visits })),
  };
}

/** The platforms the split bar names, the rest summed as "other". */
export function platformSplit(
  platforms: { platform: string; visits: number }[],
  shown = 3,
): { platform: string | null; visits: number; share: number }[] {
  const total = platforms.reduce((a, p) => a + p.visits, 0);
  if (total <= 0) return [];
  const top = platforms.slice(0, shown);
  const rest = platforms.slice(shown).reduce((a, p) => a + p.visits, 0);
  const parts = top.map((p) => ({ platform: p.platform as string | null, visits: p.visits }));
  if (rest > 0) parts.push({ platform: null, visits: rest });
  return parts.map((p) => ({ ...p, share: p.visits / total }));
}
