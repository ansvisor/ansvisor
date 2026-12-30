import { describe, expect, it } from 'vitest';
import { emptyLedger, fullLedger, ledgerEntry } from '@/lib/__fixtures__/ai-ledger';
import {
  figures,
  gaDemandValue,
  gaRevenueValue,
  mixedCurrencyValue,
  shopifyValue,
} from '@/lib/__fixtures__/traffic-ai-value';
import {
  purchaseFigures,
  purchaseList,
  sellingAssistants,
  sellingPages,
} from './traffic-purchases';

describe('purchaseList', () => {
  it('lists the ledger’s orders, one purchase each, and no form or deal', () => {
    const list = purchaseList(fullLedger());
    expect(list.source).toBe('orders');
    expect(list.rows).toHaveLength(2);
    expect(list.rows.every((r) => r.purchases === 1)).toBe(true);
    expect(list.purchases).toBe(2);
    expect(list.listed).toBe(2);
  });

  it('lists Analytics’ days with their purchases, and says when some are past the list', () => {
    const list = purchaseList(
      emptyLedger({
        entries: [
          ledgerEntry({ id: 'a', kind: 'ga_day', source: 'ga4', value: 90, purchases: 2 }),
          ledgerEntry({ id: 'b', kind: 'ga_day', source: 'ga4', value: 40, purchases: 1 }),
        ],
        totals: {
          ...emptyLedger().totals,
          ga: { purchases: 5, revenue: 300, sessions: 90, currency: 'EUR', prev: null },
        },
      }),
    );
    expect(list).toMatchObject({ source: 'ga', purchases: 5, listed: 3 });
  });
});

describe('purchaseFigures', () => {
  it('counts Analytics’ purchases, with the period before and the average', () => {
    expect(purchaseFigures(gaRevenueValue({ currency: 'EUR' }), 'gaRevenue')).toEqual({
      purchases: 24,
      previous: 18,
      average: { amount: 50, currency: 'EUR' },
    });
    expect(
      purchaseFigures(gaRevenueValue({ ai: figures(40, 0, 0), prev: null }), 'gaRevenue'),
    ).toEqual({ purchases: 0, previous: null, average: null });
  });

  it('counts orders, with an average in one currency only', () => {
    expect(purchaseFigures(shopifyValue(), 'snippetRevenue')).toMatchObject({
      purchases: 6,
      previous: 5,
      average: { currency: 'EUR' },
    });
    expect(purchaseFigures(mixedCurrencyValue(), 'snippetRevenue')?.average).toBeNull();
    expect(purchaseFigures(gaDemandValue(), 'demand')).toBeNull();
  });
});

it('names the assistants with a purchase only, the most first', () => {
  expect(sellingAssistants(gaRevenueValue(), 'gaRevenue')).toEqual([
    { platform: 'chatgpt.com', purchases: 18 },
    { platform: 'perplexity.ai', purchases: 6 },
  ]);
  expect(sellingAssistants(gaDemandValue(), 'demand')).toEqual([]);
});

describe('sellingPages', () => {
  it('adds every other page in one row, so the table meets the total', () => {
    const value = gaRevenueValue();
    const { rows, rest } = sellingPages(value);
    expect(rows.map((r) => r.page)).toEqual(['/gifts', '/shop?ref=x']);
    expect(rest).toEqual({ pages: 10, sessions: 150, purchases: 0, revenue: 0 });
    const sum = rows.reduce((s, r) => s + r.sessions, 0) + rest!.sessions;
    expect(sum).toBe(value.ai.sessions);
  });

  it('has no such row when every page sold, and never goes below zero', () => {
    expect(sellingPages(gaRevenueValue({ pageCount: 2 })).rest).toBeNull();
    expect(sellingPages(gaRevenueValue({ ai: figures(200, 1200, 24) })).rest?.sessions).toBe(0);
  });
});
