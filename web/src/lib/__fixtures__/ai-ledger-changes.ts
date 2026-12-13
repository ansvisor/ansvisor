import type { ChangeWindow } from '@/lib/ai-ledger-changes';

/**
 * ai_revenue_by_change's answers (00620) for the tests: changes on a gift
 * guide, a category page and a corporate page, in the shape the function
 * returns them (snake case, amounts per currency).
 */

/** When the fixtures' after windows end. */
export const AS_OF = '2026-12-13T12:00:00.000Z';

type RawMoney = { currency: string | null; count: number; amount: number };

/** A window as the function returns it. */
export function rawWindow({
  orders = 0,
  revenue = [] as RawMoney[],
  forms = 0,
  deals = null as null | {
    won_count?: number;
    open_count?: number;
    won?: RawMoney[];
    open?: RawMoney[];
  },
} = {}) {
  return {
    orders: { count: orders, revenue },
    forms,
    deals: deals
      ? {
          won_count: deals.won_count ?? 0,
          open_count: deals.open_count ?? 0,
          won: deals.won ?? [],
          open: deals.open ?? [],
        }
      : null,
  };
}

/** A change as the function returns it, with its measurement. */
export function rawChange(more: Record<string, unknown> = {}) {
  return {
    id: 'ship-1',
    action_id: 'action-112',
    action_no: 112,
    brand_no: null,
    title: 'FAQ block on the gift guide',
    shipped_at: '2026-11-01T09:00:00.000Z',
    page: '/gift-guide',
    outcome: 'improved',
    confidence: 'high',
    effect: 7.3,
    checkpoint: 'd30',
    before: rawWindow({ orders: 9, revenue: [{ currency: 'TRY', count: 9, amount: 18400 }] }),
    after: rawWindow({ orders: 17, revenue: [{ currency: 'TRY', count: 17, amount: 33700 }] }),
    ...more,
  };
}

/** The owner's mockup's three rows: proven, measuring (12 days so far), no meaningful change. */
export function rawChangeRevenue(more: Record<string, unknown> = {}) {
  return {
    via: 'snippet',
    as_of: AS_OF,
    changes: [
      rawChange({
        id: 'ship-2',
        action_id: 'action-118',
        action_no: 118,
        title: 'Home textiles category copy',
        // 11.5 days before AS_OF: the 12th day so far.
        shipped_at: '2026-12-02T00:00:00.000Z',
        page: '/category/home-textiles',
        outcome: 'pending',
        confidence: null,
        effect: null,
        checkpoint: 'd7',
        before: rawWindow({ orders: 5, revenue: [{ currency: 'TRY', count: 5, amount: 6100 }] }),
        after: rawWindow({ orders: 6, revenue: [{ currency: 'TRY', count: 6, amount: 7050 }] }),
      }),
      rawChange(),
      rawChange({
        id: 'ship-3',
        action_id: 'action-97',
        action_no: 97,
        title: 'Corporate gifts page rewritten',
        shipped_at: '2026-10-20T09:00:00.000Z',
        page: '/corporate-gifts',
        outcome: 'no_meaningful_change',
        confidence: 'medium',
        effect: 0.4,
        before: rawWindow({ forms: 2, deals: {} }),
        after: rawWindow({
          forms: 3,
          deals: { won_count: 1, won: [{ currency: 'TRY', count: 1, amount: 28000 }] },
        }),
      }),
    ],
    ...more,
  };
}

/** A parsed window, for the parts that take one. */
export function changeWindow(more: Partial<ChangeWindow> = {}): ChangeWindow {
  return { orders: { count: 0, revenue: [] }, forms: 0, deals: null, ...more };
}
