import type { SupabaseClient } from '@supabase/supabase-js';

/**
 * One order behind the AI revenue: with a few purchases a month, a single
 * large order can make the revenue, or its change, on its own. Google
 * Analytics' stored rows are a day, a source and a landing page; a row with
 * exactly one purchase is one order, so its amount is known. A row with more
 * is never split into guesses.
 */

/** The share of a period's revenue from which one order is worth a sentence. */
export const ONE_ORDER_SHARE = 0.25;

export interface SingleOrder {
  /** Its UTC day, YYYY-MM-DD. */
  day: string;
  amount: number;
}

export interface OrderNote extends SingleOrder {
  period: 'current' | 'previous';
  /** Its part of that period's revenue, 0 to 1. */
  share: number;
}

interface PeriodFigures {
  revenue: number;
  purchases: number;
}

const DAY_MS = 86_400_000;
const shift = (day: string, days: number) =>
  new Date(Date.parse(`${day}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);

/** The days just before a range, as long, as ga_ai_value (00570) compares them; null for all time. */
export function daysBefore(
  since: string | null,
  until: string,
): { since: string; until: string } | null {
  if (!since) return null;
  const length = Math.round((Date.parse(until) - Date.parse(since)) / DAY_MS) + 1;
  return length > 0 ? { since: shift(since, -length), until: shift(since, -1) } : null;
}

/**
 * The order the sentence names, or null. Revenue that fell is explained by a
 * large order in the period before; otherwise the range's own counts. The
 * only purchase of a range is no news beside "1 purchase".
 */
export function orderNote(
  orders: { current: SingleOrder | null; previous: SingleOrder | null },
  current: PeriodFigures,
  previous: PeriodFigures | null,
): OrderNote | null {
  const noteOf = (
    order: SingleOrder | null,
    figures: PeriodFigures | null,
    period: OrderNote['period'],
  ): OrderNote | null => {
    if (!order || !figures || figures.revenue <= 0) return null;
    const share = order.amount / figures.revenue;
    // Above 1 when a refund took the rest: no share to state.
    return share >= ONE_ORDER_SHARE && share <= 1 ? { ...order, period, share } : null;
  };
  const fell = previous !== null && current.revenue < previous.revenue;
  const before = fell ? noteOf(orders.previous, previous, 'previous') : null;
  if (before) return before;
  return current.purchases > 1 ? noteOf(orders.current, current, 'current') : null;
}

/**
 * The largest single order Analytics credited to an AI session in the range
 * and in the days before it. Extra: a failed read says nothing.
 */
export async function readLargestOrders(
  supabase: Pick<SupabaseClient, 'from'>,
  brandId: string,
  since: string | null,
  until: string,
): Promise<{ current: SingleOrder | null; previous: SingleOrder | null }> {
  const largest = async (range: { since: string | null; until: string } | null) => {
    if (!range) return null;
    let query = supabase
      .from('ga_ai_traffic_stats')
      .select('date, purchase_revenue')
      .eq('brand_id', brandId)
      .eq('transactions', 1)
      .gt('purchase_revenue', 0)
      .lte('date', range.until);
    if (range.since) query = query.gte('date', range.since);
    const { data, error } = await query.order('purchase_revenue', { ascending: false }).limit(1);
    if (error) throw new Error(error.message);
    const row = data?.[0];
    return row ? { day: String(row.date), amount: Number(row.purchase_revenue) || 0 } : null;
  };
  try {
    const [current, previous] = await Promise.all([
      largest({ since, until }),
      largest(daysBefore(since, until)),
    ]);
    return { current, previous };
  } catch (err) {
    console.error('[one-order] read failed', err instanceof Error ? err.message : err);
    return { current: null, previous: null };
  }
}
