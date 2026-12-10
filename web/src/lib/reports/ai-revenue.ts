/**
 * A report's AI revenue section (growth plan item 17): what visits from AI
 * assistants bought in the report's period and the period before, from
 * Google Analytics' daily rows (ga_traffic_totals, as AI Traffic reads them).
 * Analytics keeps no currency code, so the amount is shown without one.
 */

export interface ReportAiRevenue {
  /** AI sessions' purchase revenue in the period, in the property's currency. */
  revenue: number;
  /** The same over the period of the same length just before. */
  revenuePrev: number;
  /** AI sessions in the period, as Analytics counts them. */
  sessions: number;
}

export interface DayWindow {
  since: string;
  until: string;
}

const DAY_MS = 86_400_000;
const day = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/**
 * The period's whole days (Analytics stores days), its last day included,
 * and the same number of days just before it.
 */
export function revenueDays(
  dateFrom: string,
  dateTo: string,
): {
  current: DayWindow;
  previous: DayWindow;
} {
  const since = Date.parse(`${dateFrom.slice(0, 10)}T00:00:00Z`);
  const until = Date.parse(`${dateTo.slice(0, 10)}T00:00:00Z`);
  const days = Math.max(1, Math.round((until - since) / DAY_MS) + 1);
  return {
    current: { since: day(since), until: day(until) },
    previous: { since: day(since - days * DAY_MS), until: day(since - DAY_MS) },
  };
}

/** Cents at most: summed floats can carry noise past them. */
const cents = (value: number) => Math.round(value * 100) / 100;

/**
 * The section, or null when Analytics recorded no purchases from AI in
 * either period: a report says nothing rather than "0" for a brand that
 * doesn't sell online.
 */
export function aiRevenueSection(
  current: { revenue: number; sessions: number },
  previous: { revenue: number },
): ReportAiRevenue | null {
  if (current.revenue <= 0 && previous.revenue <= 0) return null;
  return {
    revenue: cents(current.revenue),
    revenuePrev: cents(previous.revenue),
    sessions: current.sessions,
  };
}
