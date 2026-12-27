/**
 * Competitors' date range, kept in step with Visibility › Overview's (the
 * owner, 2 Dec 2026): the same presets in the same order, the same default
 * (the latest run) and the same window for each, so the two pages never set
 * a different next goal for the same period. The range carries between them
 * in the address, as it does between Visibility's tabs.
 */

import { ALL_DATE_PRESETS, type DateRangePreset } from '@/config/date-presets';
import { OVERVIEW_DEFAULT_RANGE } from '@/lib/brand-visibility';
import { getDateRange, type DateRangeWindow } from '@/lib/date-range';

/** Competitors offers what the Overview offers: 24h, 7d, 30d, 90d, All, Custom. */
export const COMPETITOR_DATE_PRESETS: readonly DateRangePreset[] = ALL_DATE_PRESETS;

/** Competitors' range when its address names none: the Overview's, the latest run. */
export const COMPETITORS_DEFAULT_RANGE: DateRangePreset = OVERVIEW_DEFAULT_RANGE;

/** `?view=comparison`: open at the head-to-head, read once and dropped from the address. */
export const VIEW_PARAM = 'view';
export const VIEW_COMPARISON = 'comparison';

/** A UTC day window, as the daily rollups take it. */
export interface DayBounds {
  dayFrom?: string;
  dayTo?: string;
}

/**
 * A fixed preset's or a custom range's window, as the Overview reads it.
 * Always with days, so competitor_aggregates_daily answers it, even for all
 * time and a half-set custom range. Not for 24h: that one is the latest run's
 * window, which the server resolves (latestRunWindow).
 */
export function competitorComparisonWindow(
  preset: DateRangePreset,
  custom: { from: string; to: string },
): DateRangeWindow & { days: DayBounds } {
  const range = getDateRange(preset, custom);
  return { ...range, days: range.days ?? {} };
}

/**
 * The 24h preset's window once the read resolved it, as the Overview's:
 * the latest completed run's UTC days (the rollups' window) and its
 * timestamps; before a brand's first completed run, the last 24 hours.
 */
export function latestRunWindow(
  trackingWindow: {
    anchored: { dateFrom: string; dateTo: string } | null;
    runDays?: DayBounds | null;
  } | null,
  now: Date = new Date(),
): { days: DayBounds; dateFrom?: string; dateTo?: string } {
  const anchored = trackingWindow?.anchored ?? null;
  const rolling = getDateRange('24h', { from: '', to: '' }, now);
  const dateFrom = anchored?.dateFrom ?? rolling.dateFrom;
  const dateTo = anchored?.dateTo ?? rolling.dateTo;
  const days = trackingWindow?.runDays ?? {
    dayFrom: dateFrom?.slice(0, 10),
    dayTo: (dateTo ?? now.toISOString()).slice(0, 10),
  };
  return { days, dateFrom, dateTo };
}

/**
 * Competitors' address on a range picked elsewhere (the Overview's): its
 * `?preset=`, a custom range's `?from=`/`?to=`, and the competitor to open.
 * The default range is left out; one Competitors doesn't offer opens it.
 * With `atComparison` the page goes to that competitor's head-to-head once it
 * is loaded (VIEW_COMPARISON), else it opens at its top.
 */
export function competitorsHref(
  range: { range: string; from?: string; to?: string },
  competitorId?: string,
  { atComparison = false }: { atComparison?: boolean } = {},
): string {
  const params = new URLSearchParams();
  if (competitorId) params.set('competitor', competitorId);
  const preset = (COMPETITOR_DATE_PRESETS as readonly string[]).includes(range.range)
    ? range.range
    : COMPETITORS_DEFAULT_RANGE;
  if (preset !== COMPETITORS_DEFAULT_RANGE) params.set('preset', preset);
  if (preset === 'custom') {
    if (range.from) params.set('from', range.from);
    if (range.to) params.set('to', range.to);
  }
  if (atComparison && competitorId) params.set(VIEW_PARAM, VIEW_COMPARISON);
  const query = params.toString();
  return query ? `/dashboard/competitors?${query}` : '/dashboard/competitors';
}
