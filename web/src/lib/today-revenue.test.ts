import { describe, expect, it } from 'vitest';
import { parseAiLedger, type AiLedger } from '@/lib/ai-ledger';
import {
  REVENUE_LEDGER_HREF,
  dayWindow,
  revenueFacts,
  todayRevenueOf,
  yesterdayIn,
  type TodayRevenue,
} from './today-revenue';

/**
 * Today's AI revenue line (AI Revenue Ledger PR 5): yesterday's figures from
 * the Revenue ledger, by the tab's rules.
 */

/** ai_revenue_ledger's answer for one day, as the function returns it (00612, 00614). */
const ledger = (raw: Record<string, unknown>): AiLedger => parseAiLedger(raw) as AiLedger;

const ORDERS = {
  counts: { order: 4, form: 2 },
  totals: {
    orders: {
      count: 4,
      revenue: [
        { currency: 'TRY', count: 3, amount: 5630 },
        { currency: 'EUR', count: 1, amount: 120 },
      ],
      prev: { count: 1, revenue: [{ currency: 'TRY', count: 1, amount: 900 }] },
    },
    forms: { count: 2, goals: [{ goal: 'signup', count: 2 }], prev: 0 },
  },
};

describe('yesterday on the person’s clock', () => {
  it('is the day before today in their zone', () => {
    // 01:30 in Istanbul on 13 Dec is still 12 Dec in UTC.
    const now = Date.parse('2026-12-12T22:30:00Z');
    expect(yesterdayIn('Europe/Istanbul', now)).toBe('2026-12-12');
    expect(yesterdayIn('UTC', now)).toBe('2026-12-11');
    expect(yesterdayIn('UTC', Date.parse('2027-01-01T08:00:00Z'))).toBe('2026-12-31');
  });

  it('is read as AI Traffic reads a day, so it matches the Revenue ledger', () => {
    expect(dayWindow('2026-12-12')).toEqual({
      dateFrom: '2026-12-12T00:00:00.000Z',
      dateTo: '2026-12-12',
    });
  });
});

describe('yesterday’s figures', () => {
  it('are nothing without ledger data, or the read', () => {
    expect(todayRevenueOf(null, '2026-12-12')).toBeNull();
    expect(todayRevenueOf(ledger({ counts: {}, totals: {} }), '2026-12-12')).toBeNull();
  });

  it('are nothing when only lost deals came in', () => {
    const lost = ledger({
      counts: { deal: 1 },
      totals: {
        deals: { connected: true, won_count: 0, open_count: 0, lost_count: 1, won: [], open: [] },
      },
    });
    expect(todayRevenueOf(lost, '2026-12-12')).toBeNull();
  });

  it('keep the orders’ currencies apart, and the forms on their own', () => {
    const revenue = todayRevenueOf(ledger(ORDERS), '2026-12-12') as TodayRevenue;
    expect(revenue.day).toBe('2026-12-12');
    expect(revenue.orders).toMatchObject({
      count: 4,
      money: { currency: 'TRY', amount: 5630, count: 3 },
      moreCurrencies: 1,
      via: 'snippet',
    });
    expect(revenue.forms).toBe(2);
    expect(revenue.won).toBeNull();
    expect(revenueFacts(revenue)).toEqual([
      { key: 'ordersMoneyMore', values: { count: 4, amount: 'TRY\u00a05,630', more: 1 } },
      { key: 'forms', values: { count: 2 } },
    ]);
  });

  it('say one currency as it is, and orders sent without a value as a count', () => {
    const one = todayRevenueOf(
      ledger({
        counts: { order: 3 },
        totals: { orders: { count: 3, revenue: [{ currency: 'TRY', count: 3, amount: 5630 }] } },
      }),
      '2026-12-12',
    ) as TodayRevenue;
    expect(revenueFacts(one)).toEqual([
      { key: 'ordersMoney', values: { count: 3, amount: 'TRY\u00a05,630' } },
    ]);
    const bare = todayRevenueOf(
      ledger({ counts: { order: 2 }, totals: { orders: { count: 2, revenue: [] } } }),
      '2026-12-12',
    ) as TodayRevenue;
    expect(revenueFacts(bare)).toEqual([{ key: 'orders', values: { count: 2 } }]);
  });

  it('say Google Analytics’ purchases and key events as its own, without a currency', () => {
    const ga = todayRevenueOf(
      ledger({
        counts: { ga_day: 1, ga_key: 1 },
        totals: {
          orders: { count: 0, revenue: [] },
          ga: { purchases: 2, revenue: 840, sessions: null, currency: null, prev: null },
          ga_keys: { key_events: 5, prev: null },
        },
      }),
      '2026-12-12',
    ) as TodayRevenue;
    expect(revenueFacts(ga)).toEqual([
      { key: 'purchasesMoney', values: { count: 2, amount: '840' } },
      { key: 'keyEvents', values: { count: 5 } },
    ]);
  });

  it('say HubSpot’s won and new deals apart from the orders, never added to them', () => {
    const revenue = todayRevenueOf(
      ledger({
        counts: { order: 1, deal: 3 },
        totals: {
          orders: { count: 1, revenue: [{ currency: 'USD', count: 1, amount: 300 }] },
          deals: {
            connected: true,
            won_count: 1,
            open_count: 2,
            lost_count: 0,
            won: [{ currency: 'USD', count: 1, amount: 12000 }],
            open: [{ currency: 'USD', count: 2, amount: 8000 }],
          },
        },
      }),
      '2026-12-12',
    ) as TodayRevenue;
    expect(revenueFacts(revenue)).toEqual([
      { key: 'ordersMoney', values: { count: 1, amount: '$300' } },
      { key: 'wonMoney', values: { count: 1, amount: '$12,000' } },
      { key: 'opened', values: { count: 2 } },
    ]);
    // A deal won without an amount is counted.
    const bare = todayRevenueOf(
      ledger({
        counts: { deal: 1 },
        totals: {
          deals: {
            connected: true,
            won_count: 1,
            open_count: 0,
            lost_count: 0,
            won: [{ currency: null, count: 1, amount: 0 }],
            open: [],
          },
        },
      }),
      '2026-12-12',
    ) as TodayRevenue;
    expect(revenueFacts(bare)).toEqual([{ key: 'won', values: { count: 1 } }]);
  });

  it('lead to AI Traffic › Revenue ledger', () => {
    expect(REVENUE_LEDGER_HREF).toBe('/dashboard/traffic?tab=conversions');
  });
});
