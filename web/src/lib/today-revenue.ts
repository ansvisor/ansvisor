import { hasLedgerData, ledgerSummary, type AiLedger, type LedgerSummary } from '@/lib/ai-ledger';
import { formatMoney } from '@/lib/format';
import { dayIn } from '@/lib/time-zone';

/**
 * Today's AI revenue line (AI Revenue Ledger PR 5; the owner's mockup of 12
 * Dec, §4): "Yesterday AI brought 3 orders, ₺5,630." Read from the Revenue
 * ledger (ai_revenue_ledger, 00612) for yesterday, by the tab's own rules
 * (lib/ai-ledger.ts): each conversion once, the orders' revenue per currency
 * (the main one said, the others counted), forms and HubSpot deals said on
 * their own, never added to the orders. No line when yesterday has nothing.
 *
 * The line and the conversion set-up line (lib/conversion-setup.ts) never
 * show together: with ledger data the brand measures customers, so the
 * set-up line steps aside.
 *
 * A plain module, so the read (actions/today-start.ts), the line and their
 * tests share it.
 */

/** Where the line leads: AI Traffic › Revenue ledger (its address keeps `conversions`). */
export const REVENUE_LEDGER_HREF = '/dashboard/traffic?tab=conversions';

/** Yesterday's figures, each null when there is nothing to say. */
export interface TodayRevenue {
  /** The day read, YYYY-MM-DD: yesterday on the person's clock. */
  day: string;
  /** The orders (or Google Analytics' purchases), with their main currency's revenue. */
  orders: LedgerSummary['orders'];
  /** The tracking snippet's forms. */
  forms: number | null;
  /** Google Analytics' key events beyond purchases, in place of the forms (00614). */
  keyEvents: number | null;
  /** HubSpot deals won, with their main currency's amount. */
  won: LedgerSummary['won'];
  /** HubSpot deals of AI-sourced contacts opened that day and still open, counted only. */
  opened: number | null;
}

const DAY_MS = 86_400_000;

/** Yesterday's calendar date on `timeZone`'s clock, YYYY-MM-DD. */
export function yesterdayIn(timeZone: string, now: number = Date.now()): string {
  const today = dayIn(now, timeZone);
  return new Date(Date.parse(`${today}T00:00:00Z`) - DAY_MS).toISOString().slice(0, 10);
}

/**
 * One day as AI Traffic reads a day (its custom range, UTC), so the line's
 * figures are the Revenue ledger's for that day, Google Analytics' one day
 * included.
 */
export function dayWindow(day: string): { dateFrom: string; dateTo: string } {
  return { dateFrom: `${day}T00:00:00.000Z`, dateTo: day };
}

/** Yesterday's figures from the ledger read for it; null with nothing to say. */
export function todayRevenueOf(ledger: AiLedger | null, day: string): TodayRevenue | null {
  if (!ledger || !hasLedgerData(ledger)) return null;
  const summary = ledgerSummary(ledger);
  const opened = ledger.totals.deals?.openCount || null;
  if (!summary.orders && !summary.forms && !summary.keyEvents && !summary.won && !opened) {
    return null;
  }
  return {
    day,
    orders: summary.orders,
    forms: summary.forms,
    keyEvents: summary.keyEvents,
    won: summary.won,
    opened,
  };
}

/** One part of the line: its message key under actionCenter.today.revenue and its values. */
export interface RevenueFact {
  key:
    | 'orders'
    | 'ordersMoney'
    | 'ordersMoneyMore'
    | 'purchases'
    | 'purchasesMoney'
    | 'forms'
    | 'keyEvents'
    | 'won'
    | 'wonMoney'
    | 'opened';
  values: Record<string, string | number>;
}

/**
 * The line's parts in order: the orders (with the main currency's revenue
 * and how many other currencies, never added up), the forms or Analytics'
 * key events, the deals won (with their main currency's amount) and the
 * deals opened.
 */
export function revenueFacts(
  revenue: TodayRevenue,
  /** Writes the orders' amount; the line says when its currency isn't known. */
  amountOf: (amount: number, currency: string | null) => string = formatMoney,
): RevenueFact[] {
  const facts: RevenueFact[] = [];
  const { orders, won } = revenue;
  if (orders) {
    const ga = orders.via === 'ga4';
    if (!orders.money) {
      facts.push({ key: ga ? 'purchases' : 'orders', values: { count: orders.count } });
    } else {
      const amount = amountOf(orders.money.amount, orders.money.currency);
      facts.push(
        ga
          ? { key: 'purchasesMoney', values: { count: orders.count, amount } }
          : orders.moreCurrencies > 0
            ? {
                key: 'ordersMoneyMore',
                values: { count: orders.count, amount, more: orders.moreCurrencies },
              }
            : { key: 'ordersMoney', values: { count: orders.count, amount } },
      );
    }
  }
  if (revenue.forms) facts.push({ key: 'forms', values: { count: revenue.forms } });
  if (revenue.keyEvents) facts.push({ key: 'keyEvents', values: { count: revenue.keyEvents } });
  if (won) {
    facts.push(
      won.money
        ? {
            key: 'wonMoney',
            values: { count: won.count, amount: formatMoney(won.money.amount, won.money.currency) },
          }
        : { key: 'won', values: { count: won.count } },
    );
  }
  if (revenue.opened) facts.push({ key: 'opened', values: { count: revenue.opened } });
  return facts;
}
