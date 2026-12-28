/**
 * "Sales from AI" on AI Traffic's Overview: the purchases behind the total,
 * the pages they started on, and the assistants that brought them. A plain
 * module, so the cards, the section and their tests share one set of rules.
 */

import type { AiLedger } from '@/lib/ai-ledger';
import {
  assistantRows,
  orderAssistantRows,
  orderRevenue,
  ordersTotal,
  pageRows,
  type AiValueMode,
  type PageRow,
  type TrafficAiValue,
} from '@/lib/traffic-ai-value';

export interface PurchaseRow {
  id: string;
  /** The order's time, or Analytics' day at midnight UTC. */
  at: string;
  aiSource: string | null;
  landing: string | null;
  /** One for an order; Analytics' count for a day, assistant and page. */
  purchases: number;
  value: number | null;
  currency: string | null;
}

/**
 * The ledger's orders, or Analytics' purchase days: never both, as the
 * ledger never lists both. A day that only holds a refund has no purchase,
 * and stays: its amount is part of the total.
 */
export function purchaseList(ledger: AiLedger): {
  rows: PurchaseRow[];
  /** Every purchase in the range. */
  purchases: number;
  /** The purchases in `rows`: fewer when the ledger holds only its newest records. */
  listed: number;
  source: 'ga' | 'orders';
} {
  const ga = ledger.totals.ga;
  const rows = ledger.entries
    .filter((e) => e.kind === (ga ? 'ga_day' : 'order'))
    .map((e) => ({
      id: e.id,
      at: e.occurredAt,
      aiSource: e.aiSource,
      landing: e.landing,
      purchases: e.kind === 'ga_day' ? (e.purchases ?? 0) : 1,
      value: e.value,
      currency: e.currency,
    }));
  return {
    rows,
    purchases: ga ? ga.purchases : ledger.totals.orders.count,
    listed: rows.reduce((sum, r) => sum + r.purchases, 0),
    source: ga ? 'ga' : 'orders',
  };
}

export interface PurchaseFigures {
  purchases: number;
  /** The period before; null with nothing to compare. */
  previous: number | null;
  /** Null without a purchase, and for orders in several currencies or sent without a value. */
  average: { amount: number; currency: string | null } | null;
}

/** The Purchases card: from the same source as the revenue beside it. */
export function purchaseFigures(value: TrafficAiValue, mode: AiValueMode): PurchaseFigures | null {
  if (mode === 'gaRevenue') {
    const { transactions, revenue } = value.ai;
    return {
      purchases: transactions,
      previous: value.prev?.transactions ?? null,
      average:
        transactions > 0 ? { amount: revenue / transactions, currency: value.currency } : null,
    };
  }
  if (mode !== 'snippetRevenue') return null;
  const orders = ordersTotal(value);
  const amounts = orderRevenue(value);
  const valued = (value.snippet?.orders ?? []).every((o) => o.currency !== null);
  const prev = value.snippet?.ordersPrev ?? null;
  return {
    purchases: orders,
    previous: prev ? prev.reduce((sum, o) => sum + o.orders, 0) : null,
    average:
      orders > 0 && valued && amounts.length === 1
        ? { amount: amounts[0].amount / orders, currency: amounts[0].currency }
        : null,
  };
}

/** The assistants with a purchase, the most first. */
export function sellingAssistants(
  value: TrafficAiValue,
  mode: AiValueMode,
): { platform: string; purchases: number }[] {
  const rows =
    mode === 'gaRevenue'
      ? assistantRows(value, mode).map((r) => ({
          platform: r.platform,
          purchases: r.transactions,
        }))
      : mode === 'snippetRevenue'
        ? orderAssistantRows(value).map((r) => ({ platform: r.key, purchases: r.orders }))
        : [];
  return rows
    .filter((r) => r.purchases > 0)
    .sort((a, b) => b.purchases - a.purchases || a.platform.localeCompare(b.platform));
}

export interface SellingPages {
  rows: PageRow[];
  /**
   * Every other landing page in one row, so the table adds up to the total:
   * the pages without a sale, or past the read's list. Null with none.
   */
  rest: { pages: number; sessions: number; purchases: number; revenue: number } | null;
}

/** Analytics' landing pages with a sale; every other page as one row. */
export function sellingPages(value: TrafficAiValue): SellingPages {
  const rows = pageRows(value).filter((p) => p.transactions > 0 || p.revenue !== 0);
  const pages = value.pageCount - rows.length;
  if (pages <= 0) return { rows, rest: null };
  const left = (total: number, of: (p: PageRow) => number) =>
    // Analytics may round the two reads apart: never below zero.
    Math.max(0, total - rows.reduce((sum, p) => sum + of(p), 0));
  return {
    rows,
    rest: {
      pages,
      sessions: left(value.ai.sessions, (p) => p.sessions),
      purchases: left(value.ai.transactions, (p) => p.transactions),
      revenue: left(value.ai.revenue, (p) => p.revenue),
    },
  };
}
