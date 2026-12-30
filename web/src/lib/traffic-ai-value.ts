/**
 * What AI visits are worth, for the AI Traffic page's first KPI card and the
 * section under the cards (ga_ai_value, 00570): Google Analytics' purchase
 * revenue from AI sessions when the property reports purchases ("AI
 * revenue", "Revenue from AI"), otherwise conversions from AI visits
 * ("Demand from AI"): the tracking snippet's conversions when the brand has
 * them on, else Google Analytics' key events. The two are different
 * measurements and are never added together.
 *
 * A plain module, so the cards, the section, the export and their tests
 * share one set of rules.
 */

import { getFormatLocale } from '@/lib/format';
import type { OrderNote } from '@/lib/one-order';
import { LOW_SAMPLE_VISITS, visitChange, type VisitChange } from '@/lib/traffic-change';
import { conversionRate, type ConversionRate } from '@/lib/traffic-conversions';
import { COMPARISON_MIN_KEY_EVENTS, organicRatio } from '@/lib/traffic-kpis';
import { isNamedPlatform } from '@/lib/traffic-platforms';

/** Google Analytics' figures for a group of sessions. Revenue is in the property's currency. */
export interface AiFigures {
  sessions: number;
  keyEvents: number;
  /** Sessions with at least one key event: the key event rate is this over sessions. */
  keyEventSessions: number;
  /** Purchases. */
  transactions: number;
  revenue: number;
}

export interface AiValueDay extends AiFigures {
  /** YYYY-MM-DD, a UTC day. */
  day: string;
  /** The AI platform's key (chatgpt.com), or the raw source for one the list doesn't name. */
  platform: string;
}

export interface AiValuePage extends AiFigures {
  page: string;
}

/** The snippet's conversions on one day, of one goal, first sent by one AI source. */
export interface SnippetConversions {
  day: string;
  goal: string;
  source: string;
  conversions: number;
}

/** Orders and bookings on one day, first sent by one AI source, by one way in, in one currency. */
export interface SnippetOrders {
  day: string;
  source: string;
  /** The Shopify pixel, or the site's own tracking (its calls and forms). */
  via: OrderVia;
  /** Null for orders sent without a value or a currency: counted, never summed. */
  currency: string | null;
  orders: number;
  revenue: number;
}

export type OrderVia = 'shopify' | 'tracking';

export interface TrafficAiValue {
  /** The currency Google Analytics' revenue is in (00755); null while it isn't known. */
  currency: string | null;
  /** The latest day Google Analytics has been synced for; null before the first sync. */
  through: string | null;
  firstDay: string | null;
  /** The property has reported a purchase on some synced day, in any channel. */
  hasPurchases: boolean;
  ai: AiFigures;
  /** The same-length period before; null for all time or when Analytics doesn't cover it. */
  prev: Omit<AiFigures, 'keyEventSessions'> | null;
  /** One Analytics order that makes much of the revenue or its change (one-order.ts). */
  oneOrder?: OrderNote | null;
  /** Google organic (the Organic Search channel) on the same days: the comparison. */
  organic: AiFigures;
  days: AiValueDay[];
  pageCount: number;
  pages: AiValuePage[];
  /** With conversions from AI visits on (00286); null when they're off. */
  snippet: {
    lastAt: string | null;
    /** The latest order with a value from each way in, at any time. */
    lastOrderAt: Record<OrderVia, string | null>;
    conversions: SnippetConversions[];
    orders: SnippetOrders[];
    pages: { page: string; conversions: number }[];
    orderPages: { page: string; currency: string | null; orders: number; revenue: number }[];
    /** Conversions in the period before; null when there's none to compare with. */
    prev: number | null;
    /** Orders in the period before, by way in and currency; null as `prev`. */
    ordersPrev:
      | { via: OrderVia; currency: string | null; orders: number; revenue: number }[]
      | null;
  } | null;
}

const num = (v: unknown) => Number(v) || 0;
const str = (v: unknown) => (typeof v === 'string' ? v : null);
const list = (v: unknown) => (Array.isArray(v) ? (v as Record<string, unknown>[]) : []);
const obj = (v: unknown) =>
  v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null;

function figuresOf(v: unknown): AiFigures {
  const r = obj(v) ?? {};
  return {
    sessions: num(r.sessions),
    keyEvents: num(r.key_events),
    keyEventSessions: num(r.key_event_sessions),
    transactions: num(r.transactions),
    revenue: num(r.revenue),
  };
}

/**
 * ga_ai_value's jsonb as the page reads it; null for an answer without one.
 * `currency` is the property's (brands.ga_currency).
 */
export function parseAiValue(raw: unknown, currency: string | null = null): TrafficAiValue | null {
  const r = obj(raw);
  if (!r) return null;
  const prev = obj(r.prev);
  const snippet = obj(r.snippet);
  const lastOrder = obj(snippet?.last_order_at) ?? {};
  const via = (v: unknown): OrderVia => (v === 'shopify' ? 'shopify' : 'tracking');
  return {
    currency,
    through: str(r.through),
    firstDay: str(r.first_day),
    hasPurchases: r.has_purchases === true,
    ai: figuresOf(r.ai),
    prev: prev
      ? {
          sessions: num(prev.sessions),
          keyEvents: num(prev.key_events),
          transactions: num(prev.transactions),
          revenue: num(prev.revenue),
        }
      : null,
    organic: figuresOf(r.organic),
    days: list(r.days).map((d) => ({
      day: String(d.day),
      platform: String(d.platform ?? ''),
      ...figuresOf(d),
    })),
    pageCount: num(r.page_count),
    pages: list(r.pages).map((p) => ({ page: String(p.page ?? ''), ...figuresOf(p) })),
    snippet: snippet
      ? {
          lastAt: str(snippet.last_at),
          lastOrderAt: { shopify: str(lastOrder.shopify), tracking: str(lastOrder.tracking) },
          orders: list(snippet.orders).map((o) => ({
            day: String(o.day),
            source: String(o.source ?? ''),
            via: via(o.via),
            currency: str(o.currency),
            orders: num(o.orders),
            revenue: num(o.revenue),
          })),
          orderPages: list(snippet.order_pages).map((p) => ({
            page: String(p.page ?? ''),
            currency: str(p.currency),
            orders: num(p.orders),
            revenue: num(p.revenue),
          })),
          ordersPrev: Array.isArray(snippet.orders_prev)
            ? list(snippet.orders_prev).map((o) => ({
                via: via(o.via),
                currency: str(o.currency),
                orders: num(o.orders),
                revenue: num(o.revenue),
              }))
            : null,
          conversions: list(snippet.conversions).map((c) => ({
            day: String(c.day),
            goal: String(c.goal),
            source: String(c.source ?? ''),
            conversions: num(c.conversions),
          })),
          pages: list(snippet.pages).map((p) => ({
            page: String(p.page ?? ''),
            conversions: num(p.conversions),
          })),
          prev: snippet.prev === null || snippet.prev === undefined ? null : num(snippet.prev),
        }
      : null,
  };
}

// ─── Which card ───────────────────────────────────────────────────────────────

/**
 * Which figure the first card and the section show, in this order:
 *
 * 1. gaRevenue: the Google Analytics property has reported a purchase on
 *    some synced day, so a range without one is a real zero;
 * 2. snippetRevenue: no Analytics revenue (or no Analytics), but the
 *    snippet or the Shopify pixel has credited an order with a value to an
 *    AI visit;
 * 3. demand: no revenue anywhere, but conversions to count: the snippet's,
 *    or Analytics' key events (Demand from AI);
 * 4. none: neither Analytics nor the snippet's conversions.
 *
 * Without a purchase ever, a revenue of 0 would only mean "not sent".
 */
export type AiValueMode = 'gaRevenue' | 'snippetRevenue' | 'demand' | 'none';

export function aiValueMode(
  value: TrafficAiValue,
  { gaConnected = true }: { gaConnected?: boolean } = {},
): AiValueMode {
  if (gaConnected && value.hasPurchases) return 'gaRevenue';
  const s = value.snippet;
  if (s && (s.lastOrderAt.shopify || s.lastOrderAt.tracking || hasValuedOrders(value))) {
    return 'snippetRevenue';
  }
  if (gaConnected || s) return 'demand';
  return 'none';
}

/** Whether a mode shows revenue. */
export const isRevenueMode = (mode: AiValueMode) =>
  mode === 'gaRevenue' || mode === 'snippetRevenue';

const hasValuedOrders = (value: TrafficAiValue) =>
  (value.snippet?.orders ?? []).some((o) => o.currency !== null);

/** Demand's headline: the snippet's conversions when they're on, else Analytics' key events. */
export type DemandSource = 'snippet' | 'ga';

export function demandSource(value: TrafficAiValue): DemandSource {
  return value.snippet ? 'snippet' : 'ga';
}

/** The snippet's conversions in the range. */
export function snippetTotal(value: TrafficAiValue): number {
  return (value.snippet?.conversions ?? []).reduce((sum, c) => sum + c.conversions, 0);
}

/** The snippet's conversions by goal, the most first. */
export function snippetByGoal(value: TrafficAiValue): { goal: string; conversions: number }[] {
  const byGoal = new Map<string, number>();
  for (const c of value.snippet?.conversions ?? []) {
    byGoal.set(c.goal, (byGoal.get(c.goal) ?? 0) + c.conversions);
  }
  return [...byGoal]
    .map(([goal, conversions]) => ({ goal, conversions }))
    .sort((a, b) => b.conversions - a.conversions || a.goal.localeCompare(b.goal));
}

// ─── Figures ──────────────────────────────────────────────────────────────────

/** An amount per session, or null without sessions to divide by. */
export function perSession(amount: number, sessions: number): number | null {
  return sessions > 0 ? amount / sessions : null;
}

/**
 * AI revenue against the period before, by the page's rules: nothing to
 * compare for all time or when Analytics doesn't cover the period before;
 * "Low sample" below 30 AI sessions in either period, as the other
 * Analytics cards do; "new" when the period before had no revenue.
 */
export function revenueChange(value: TrafficAiValue): VisitChange {
  const prev = value.prev;
  if (!prev) return { kind: 'none' };
  const now = value.ai.revenue;
  if (now === 0 && prev.revenue === 0) return { kind: 'none' };
  if (prev.revenue === 0) return { kind: 'new' };
  if (value.ai.sessions < LOW_SAMPLE_VISITS || prev.sessions < LOW_SAMPLE_VISITS) {
    return { kind: 'low' };
  }
  const pct = Math.round(((now - prev.revenue) / prev.revenue) * 100);
  return pct === 0 ? { kind: 'none' } : { kind: 'pct', pct };
}

/** Demand's headline count in the range. */
export function demandTotal(value: TrafficAiValue): number {
  return demandSource(value) === 'snippet' ? snippetTotal(value) : value.ai.keyEvents;
}

/** Demand's headline count against the period before, as the visit counts compare. */
export function demandChange(value: TrafficAiValue): VisitChange {
  if (demandSource(value) === 'snippet') {
    const prev = value.snippet?.prev ?? null;
    return visitChange(snippetTotal(value), prev ?? 0, { comparable: prev !== null });
  }
  return visitChange(value.ai.keyEvents, value.prev?.keyEvents ?? 0, {
    comparable: value.prev !== null,
  });
}

/** AI sessions' key event rate against Google organic's, by the Key events card's rules. */
export function demandVsOrganic(figures: AiFigures, organic: AiFigures): number | null {
  return organicRatio(figures, organic);
}

// ─── By assistant ─────────────────────────────────────────────────────────────

/** Sources the AI list doesn't name are one row, last. */
export const OTHER_PLATFORM = 'other';

export interface AssistantRow extends AiFigures {
  platform: string;
  /** The snippet's conversions it first sent; 0 with conversions off. */
  conversions: number;
  /** Revenue per AI session; null without sessions. */
  revenuePerSession: number | null;
  /** The key event rate: low below 30 sessions. */
  rate: ConversionRate;
  /** Its key event rate against Google organic's; null when either side is too small. */
  vsOrganic: number | null;
}

const platformKey = (platform: string) =>
  platform && isNamedPlatform(platform) ? platform : OTHER_PLATFORM;

const zero = (): AiFigures => ({
  sessions: 0,
  keyEvents: 0,
  keyEventSessions: 0,
  transactions: 0,
  revenue: 0,
});

/**
 * The range by assistant: revenue first in revenue mode; the headline count
 * first in demand mode (the snippet's conversions, or key events). Rows with
 * nothing to show are left out; Other last.
 */
export function assistantRows(value: TrafficAiValue, mode: AiValueMode): AssistantRow[] {
  const sums = new Map<string, AiFigures & { conversions: number }>();
  const row = (platform: string) => {
    const key = platformKey(platform);
    let r = sums.get(key);
    if (!r) {
      r = { ...zero(), conversions: 0 };
      sums.set(key, r);
    }
    return r;
  };
  for (const d of value.days) {
    const r = row(d.platform);
    r.sessions += d.sessions;
    r.keyEvents += d.keyEvents;
    r.keyEventSessions += d.keyEventSessions;
    r.transactions += d.transactions;
    r.revenue += d.revenue;
  }
  for (const c of value.snippet?.conversions ?? []) row(c.source).conversions += c.conversions;

  const snippet = demandSource(value) === 'snippet';
  const rank = (r: AssistantRow) =>
    mode === 'gaRevenue'
      ? [r.revenue, r.transactions, r.sessions]
      : snippet
        ? [r.conversions, r.keyEvents, r.sessions]
        : [r.keyEvents, r.sessions, 0];
  return [...sums]
    .map(([platform, r]) => ({
      platform,
      ...r,
      revenuePerSession: perSession(r.revenue, r.sessions),
      rate: conversionRate({
        aiVisits: r.sessions,
        keyEvents: r.keyEvents,
        keyEventSessions: r.keyEventSessions,
      }),
      vsOrganic: demandVsOrganic(r, value.organic),
    }))
    .filter((r) => r.sessions > 0 || r.revenue > 0 || r.conversions > 0 || r.keyEvents > 0)
    .sort((a, b) => {
      const other = Number(a.platform === OTHER_PLATFORM) - Number(b.platform === OTHER_PLATFORM);
      if (other !== 0) return other;
      const [ra, rb] = [rank(a), rank(b)];
      for (let i = 0; i < ra.length; i += 1) if (rb[i] !== ra[i]) return rb[i] - ra[i];
      return a.platform.localeCompare(b.platform);
    });
}

// ─── By day ───────────────────────────────────────────────────────────────────

export type DailyMetric = 'revenue' | 'keyEvents' | 'conversions' | 'orderRevenue';

/** The chart's metric: revenue, or the demand headline. */
export function dailyMetric(value: TrafficAiValue, mode: AiValueMode): DailyMetric {
  if (mode === 'gaRevenue') return 'revenue';
  if (mode === 'snippetRevenue') return 'orderRevenue';
  return demandSource(value) === 'snippet' ? 'conversions' : 'keyEvents';
}

const DAY_MS = 86_400_000;
/** The most days a chart draws: storage keeps about 13 months. */
const MAX_DAYS = 400;

function daysBetween(from: string, to: string): string[] {
  const out: string[] = [];
  const end = Date.parse(`${to}T00:00:00Z`);
  for (let t = Date.parse(`${from}T00:00:00Z`); t <= end && out.length < MAX_DAYS; t += DAY_MS) {
    out.push(new Date(t).toISOString().slice(0, 10));
  }
  return out;
}

/** The most assistants a chart colors; the rest stack as Other. */
export const CHART_PLATFORMS = 4;

export interface DailySeries {
  /** The stacks, in order: the top assistants, then Other when any. */
  platforms: string[];
  /** One point per day, every day of the range up to the latest synced day. */
  points: ({ day: string } & Record<string, number | string>)[];
}

/**
 * The metric by day and assistant, every day from the range's first (the
 * first day with data for all time) to its last or the latest synced day,
 * whichever is earlier, so a quiet day reads as 0 rather than missing.
 */
export function dailySeries(
  value: TrafficAiValue,
  metric: DailyMetric,
  range: { since: string | null; until: string; currency?: string | null },
): DailySeries {
  const entries: { day: string; platform: string; amount: number }[] =
    metric === 'orderRevenue'
      ? (value.snippet?.orders ?? [])
          // One currency per chart: amounts in two are never stacked.
          .filter((o) => o.currency !== null && o.currency === range.currency)
          .map((o) => ({ day: o.day, platform: platformKey(o.source), amount: o.revenue }))
      : metric === 'conversions'
        ? (value.snippet?.conversions ?? []).map((c) => ({
            day: c.day,
            platform: platformKey(c.source),
            amount: c.conversions,
          }))
        : value.days.map((d) => ({
            day: d.day,
            platform: platformKey(d.platform),
            amount: metric === 'revenue' ? d.revenue : d.keyEvents,
          }));

  const totals = new Map<string, number>();
  for (const e of entries) totals.set(e.platform, (totals.get(e.platform) ?? 0) + e.amount);
  const ranked = [...totals]
    .filter(([p, total]) => p !== OTHER_PLATFORM && total > 0)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([p]) => p);
  const shown = ranked.slice(0, CHART_PLATFORMS);
  const hasOther = ranked.length > shown.length || (totals.get(OTHER_PLATFORM) ?? 0) > 0;
  const platforms = hasOther ? [...shown, OTHER_PLATFORM] : shown;
  const stackOf = (p: string) => (shown.includes(p) ? p : OTHER_PLATFORM);

  // The snippet's figures are live: they run to the range's end, not Analytics' last day.
  const live = metric === 'conversions' || metric === 'orderRevenue';
  const last = !live && value.through && value.through < range.until ? value.through : range.until;
  const first = range.since ?? entries.map((e) => e.day).sort()[0] ?? last;
  const byDay = new Map<string, Record<string, number>>();
  for (const e of entries) {
    const day = byDay.get(e.day) ?? {};
    const stack = stackOf(e.platform);
    day[stack] = (day[stack] ?? 0) + e.amount;
    byDay.set(e.day, day);
  }
  const points = daysBetween(first, last).map((day) => {
    const amounts = byDay.get(day) ?? {};
    const point: { day: string } & Record<string, number | string> = { day };
    for (const p of platforms) point[p] = amounts[p] ?? 0;
    return point;
  });
  return { platforms, points };
}

/** The card's sparkline: the metric's daily total. */
export function sparkValues(series: DailySeries): number[] {
  return series.points.map((p) =>
    series.platforms.reduce((sum, platform) => sum + (Number(p[platform]) || 0), 0),
  );
}

// ─── Orders from the snippet and the Shopify pixel ─────────────────────────────

/** An amount in one currency. */
export interface CurrencyAmount {
  currency: string;
  amount: number;
}

function byCurrency(rows: { currency: string | null; revenue: number }[]): CurrencyAmount[] {
  const sums = new Map<string, number>();
  for (const r of rows) {
    if (r.currency) sums.set(r.currency, (sums.get(r.currency) ?? 0) + r.revenue);
  }
  return [...sums]
    .map(([currency, amount]) => ({ currency, amount }))
    .sort((a, b) => b.amount - a.amount || a.currency.localeCompare(b.currency));
}

/** The orders' revenue in the range, per currency, the most first: never one sum. */
export function orderRevenue(value: TrafficAiValue): CurrencyAmount[] {
  return byCurrency(value.snippet?.orders ?? []);
}

/**
 * HubSpot's AI-sourced deals won in the range (00520), for a line on the
 * first card (owner, 22 Dec 2026): counted, with their amounts per
 * currency, the most first. Deals are never added to orders or to
 * Analytics' revenue: the line says them apart.
 */
export interface WonDeals {
  count: number;
  amounts: CurrencyAmount[];
}

/** The won deals' rows (hubspot_ai_deals) summed; null with none. */
export function wonDealsOf(
  rows: { amount: number | string | null; currency: string | null }[],
): WonDeals | null {
  if (!rows.length) return null;
  return {
    count: rows.length,
    amounts: byCurrency(
      rows.map((r) => ({ currency: r.currency, revenue: Number(r.amount) || 0 })),
    ),
  };
}

/** Orders and bookings in the range, valued or not. */
export function ordersTotal(value: TrafficAiValue): number {
  return (value.snippet?.orders ?? []).reduce((sum, o) => sum + o.orders, 0);
}

/** Orders in the range and on `today` (a UTC day), by the way they came in. */
export function orderCounts(
  value: TrafficAiValue,
  today: string,
): Record<OrderVia, { orders: number; today: number }> {
  const counts = { shopify: { orders: 0, today: 0 }, tracking: { orders: 0, today: 0 } };
  for (const o of value.snippet?.orders ?? []) {
    counts[o.via].orders += o.orders;
    if (o.day === today) counts[o.via].today += o.orders;
  }
  return counts;
}

/**
 * Where the orders came from, for the card's tag: the Shopify pixel, the
 * site's own tracking, or both; from the range's orders, else the latest
 * valued order of each.
 */
export function orderVia(value: TrafficAiValue): OrderVia | 'both' | null {
  const s = value.snippet;
  if (!s) return null;
  const inRange = new Set(s.orders.map((o) => o.via));
  const seen = inRange.size
    ? inRange
    : new Set((['shopify', 'tracking'] as const).filter((via) => s.lastOrderAt[via] !== null));
  if (seen.size === 2) return 'both';
  return seen.has('shopify') ? 'shopify' : seen.has('tracking') ? 'tracking' : null;
}

/** The latest valued order's time, from either way in. */
export function lastOrderAt(value: TrafficAiValue): string | null {
  const { shopify = null, tracking = null } = value.snippet?.lastOrderAt ?? {};
  if (!shopify || !tracking) return shopify ?? tracking;
  return shopify > tracking ? shopify : tracking;
}

/** The fewest orders on each side for a % change (spec §5.4's key event floor). */
export const ORDER_MIN_SAMPLE = COMPARISON_MIN_KEY_EVENTS;

/**
 * The orders' revenue against the period before: only in one currency, the
 * same both times; "Low sample" below five orders on either side; nothing
 * to compare for all time or before the snippet's first conversion.
 */
export function orderRevenueChange(value: TrafficAiValue): VisitChange {
  const prevRows = value.snippet?.ordersPrev ?? null;
  if (!prevRows) return { kind: 'none' };
  const now = orderRevenue(value);
  const prev = byCurrency(prevRows);
  if (now.length > 1 || prev.length > 1) return { kind: 'none' };
  if (now.length === 1 && prev.length === 1 && now[0].currency !== prev[0].currency) {
    return { kind: 'none' };
  }
  const amountNow = now[0]?.amount ?? 0;
  const amountPrev = prev[0]?.amount ?? 0;
  if (amountNow === 0 && amountPrev === 0) return { kind: 'none' };
  if (amountPrev === 0) return { kind: 'new' };
  const ordersPrev = prevRows.reduce((sum, o) => sum + o.orders, 0);
  if (ordersTotal(value) < ORDER_MIN_SAMPLE || ordersPrev < ORDER_MIN_SAMPLE) {
    return { kind: 'low' };
  }
  const pct = Math.round(((amountNow - amountPrev) / amountPrev) * 100);
  return pct === 0 ? { kind: 'none' } : { kind: 'pct', pct };
}

export interface OrderRow {
  /** An assistant's key (first touch), or a landing page. */
  key: string;
  orders: number;
  revenue: CurrencyAmount[];
}

/** Orders by the AI assistant that first sent the visitor, the most revenue first; Other last. */
export function orderAssistantRows(value: TrafficAiValue): OrderRow[] {
  const groups = new Map<string, SnippetOrders[]>();
  for (const o of value.snippet?.orders ?? []) {
    const key = platformKey(o.source);
    groups.set(key, [...(groups.get(key) ?? []), o]);
  }
  return orderRowsOf(groups).sort(
    (a, b) => Number(a.key === OTHER_PLATFORM) - Number(b.key === OTHER_PLATFORM),
  );
}

/** Orders by the page the AI visit landed on, the most revenue first. */
export function orderPageRows(value: TrafficAiValue): OrderRow[] {
  const groups = new Map<string, { currency: string | null; orders: number; revenue: number }[]>();
  for (const p of value.snippet?.orderPages ?? []) {
    groups.set(p.page, [...(groups.get(p.page) ?? []), p]);
  }
  return orderRowsOf(groups);
}

function orderRowsOf(
  groups: Map<string, { currency: string | null; orders: number; revenue: number }[]>,
): OrderRow[] {
  return [...groups]
    .map(([key, rows]) => ({
      key,
      orders: rows.reduce((sum, r) => sum + r.orders, 0),
      revenue: byCurrency(rows),
    }))
    .sort(
      (a, b) =>
        (b.revenue[0]?.amount ?? 0) - (a.revenue[0]?.amount ?? 0) ||
        b.orders - a.orders ||
        a.key.localeCompare(b.key),
    );
}

// ─── By landing page ──────────────────────────────────────────────────────────

export interface PageRow extends AiFigures {
  page: string;
  revenuePerSession: number | null;
  rate: ConversionRate;
  /** The snippet's conversions that started on the page; null with conversions off. */
  conversions: number | null;
}

/**
 * Landing pages: Analytics' AI landing pages, the most revenue (or key
 * events) first, as the read returns them; with the snippet's conversions,
 * the conversions that started on each page beside them. Pages are matched
 * by their path, lower case and without a trailing slash, as the snippet
 * keys them.
 */
export function pageRows(value: TrafficAiValue): PageRow[] {
  const key = (page: string) => (page.split('?')[0].replace(/\/+$/, '') || '/').toLowerCase();
  const snippet = value.snippet
    ? new Map(value.snippet.pages.map((p) => [key(p.page), p.conversions]))
    : null;
  return value.pages.map((p) => ({
    ...p,
    revenuePerSession: perSession(p.revenue, p.sessions),
    rate: conversionRate({
      aiVisits: p.sessions,
      keyEvents: p.keyEvents,
      keyEventSessions: p.keyEventSessions,
    }),
    conversions: snippet ? (snippet.get(key(p.page)) ?? 0) : null,
  }));
}

// ─── Formatting ───────────────────────────────────────────────────────────────

/**
 * An amount as a plain number, for one whose currency isn't known: none is
 * guessed. Whole by default; per-session amounts take two decimals.
 */
export function formatAmount(value: number, decimals = 0, locale = getFormatLocale()): string {
  return value.toLocaleString(locale, {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

/** Amounts in several currencies side by side ("€4,210 + $1,180"), never summed. */
export function formatCurrencies(amounts: CurrencyAmount[], decimals = 0): string {
  return amounts.map((a) => formatMoneyIn(a.amount, a.currency, decimals)).join(' + ');
}

/** An amount in a currency; the number alone without one, or for a code Intl doesn't know. */
export function formatMoneyIn(
  value: number,
  currency: string | null,
  decimals = 0,
  locale = getFormatLocale(),
): string {
  if (!currency) return formatAmount(value, decimals, locale);
  try {
    return new Intl.NumberFormat(locale, {
      style: 'currency',
      currency,
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    }).format(value);
  } catch {
    return formatAmount(value, decimals, locale);
  }
}
