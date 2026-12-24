import { describe, expect, it } from 'vitest';
import {
  OTHER_PLATFORM,
  aiValueMode,
  assistantRows,
  dailySeries,
  demandChange,
  demandSource,
  demandTotal,
  formatCurrencies,
  lastOrderAt,
  orderAssistantRows,
  orderCounts,
  orderPageRows,
  orderRevenue,
  orderRevenueChange,
  orderVia,
  pageRows,
  parseAiValue,
  perSession,
  revenueChange,
  snippetByGoal,
  sparkValues,
} from './traffic-ai-value';
import {
  emptyValue,
  gaDemandValue,
  gaRevenueValue,
  mixedCurrencyValue,
  shopifyValue,
  snippet,
  snippetDemandValue,
} from './__fixtures__/traffic-ai-value';

/**
 * What AI visits are worth (00570): the first KPI card's switch between
 * AI revenue (Google Analytics, or the snippet's and Shopify's orders) and
 * Demand from AI, and the figures its section breaks down.
 */

describe('parseAiValue', () => {
  it("reads ga_ai_value's jsonb, numbers as numbers, and null for no answer", () => {
    expect(parseAiValue(null)).toBeNull();
    const value = parseAiValue({
      through: '2026-11-28',
      first_day: '2026-08-01',
      has_purchases: true,
      ai: {
        sessions: '70',
        key_events: 14,
        key_event_sessions: 7,
        transactions: 7,
        revenue: 143.5,
      },
      prev: null,
      organic: {
        sessions: 700,
        key_events: 42,
        key_event_sessions: 35,
        transactions: 7,
        revenue: 350,
      },
      days: [{ day: '2026-11-28', platform: 'chatgpt.com', sessions: 10, revenue: 20.5 }],
      page_count: 3,
      pages: [{ page: '/p1', sessions: 30, revenue: 61.5, transactions: 3 }],
      snippet: {
        last_at: '2026-11-28T10:00:00+00:00',
        last_order_at: { shopify: '2026-11-27T10:00:00+00:00', tracking: null },
        conversions: [{ day: '2026-11-25', goal: 'signup', source: 'chatgpt.com', conversions: 1 }],
        orders: [
          {
            day: '2026-11-27',
            source: 'chatgpt.com',
            via: 'shopify',
            currency: 'EUR',
            orders: 1,
            revenue: 120,
          },
        ],
        pages: [{ page: '/a', conversions: 2 }],
        order_pages: [{ page: '/shop', currency: 'EUR', orders: 1, revenue: 120 }],
        prev: 0,
        orders_prev: null,
      },
    });
    expect(value).toMatchObject({
      through: '2026-11-28',
      hasPurchases: true,
      ai: { sessions: 70, keyEvents: 14, keyEventSessions: 7, transactions: 7, revenue: 143.5 },
      prev: null,
      days: [{ day: '2026-11-28', platform: 'chatgpt.com', sessions: 10, revenue: 20.5 }],
      pageCount: 3,
      snippet: {
        lastOrderAt: { shopify: '2026-11-27T10:00:00+00:00', tracking: null },
        orders: [{ via: 'shopify', currency: 'EUR', orders: 1, revenue: 120 }],
        orderPages: [{ page: '/shop', currency: 'EUR', orders: 1, revenue: 120 }],
        prev: 0,
        ordersPrev: null,
      },
    });
  });
});

describe('aiValueMode: which figure the first card shows', () => {
  it('shows Analytics revenue when the property has ever reported a purchase', () => {
    expect(aiValueMode(gaRevenueValue())).toBe('gaRevenue');
    // Even with Shopify orders beside it: those become the card's sub-line.
    expect(aiValueMode(gaRevenueValue({ snippet: shopifyValue().snippet }))).toBe('gaRevenue');
  });

  it("shows the snippet's or Shopify's orders without Analytics revenue, or without Analytics", () => {
    expect(aiValueMode(shopifyValue())).toBe('snippetRevenue');
    expect(aiValueMode(mixedCurrencyValue())).toBe('snippetRevenue');
    // An old Analytics connection's purchases don't count while it isn't connected.
    expect(
      aiValueMode(gaRevenueValue({ snippet: shopifyValue().snippet }), { gaConnected: false }),
    ).toBe('snippetRevenue');
  });

  it('shows demand when there is no revenue anywhere, from the snippet when it is on', () => {
    expect(aiValueMode(gaDemandValue())).toBe('demand');
    expect(demandSource(gaDemandValue())).toBe('ga');
    expect(aiValueMode(snippetDemandValue())).toBe('demand');
    expect(demandSource(snippetDemandValue())).toBe('snippet');
    // The snippet's conversions alone, without Analytics.
    expect(aiValueMode(snippetDemandValue(), { gaConnected: false })).toBe('demand');
  });

  it('has nothing to show without Analytics and the snippet', () => {
    expect(aiValueMode(emptyValue(), { gaConnected: false })).toBe('none');
    // Connected Analytics always has demand to show, if only zero.
    expect(aiValueMode(emptyValue())).toBe('demand');
  });
});

describe('revenue figures', () => {
  it('divides revenue by sessions, and nothing without sessions', () => {
    expect(perSession(1200, 400)).toBe(3);
    expect(perSession(5, 0)).toBeNull();
  });

  it("compares revenue with the period before by the page's rules", () => {
    expect(revenueChange(gaRevenueValue())).toEqual({ kind: 'pct', pct: 20 });
    // No period before Analytics covers, or all time.
    expect(revenueChange(gaRevenueValue({ prev: null }))).toEqual({ kind: 'none' });
    // Below 30 AI sessions on either side.
    expect(
      revenueChange(
        gaRevenueValue({ prev: { sessions: 12, keyEvents: 1, transactions: 1, revenue: 90 } }),
      ),
    ).toEqual({ kind: 'low' });
    expect(
      revenueChange(
        gaRevenueValue({ prev: { sessions: 300, keyEvents: 1, transactions: 0, revenue: 0 } }),
      ),
    ).toEqual({ kind: 'new' });
  });

  it('lists assistants by revenue with revenue per session, unnamed sources as Other last', () => {
    const rows = assistantRows(gaRevenueValue(), 'gaRevenue');
    expect(rows.map((r) => [r.platform, r.revenue, r.transactions, r.revenuePerSession])).toEqual([
      ['chatgpt.com', 900, 18, 900 / 280],
      ['perplexity.ai', 300, 6, 3],
      [OTHER_PLATFORM, 0, 0, 0],
    ]);
  });

  it('draws every day of the range up to the latest synced day, quiet days as 0', () => {
    const series = dailySeries(gaRevenueValue(), 'revenue', {
      since: '2026-11-26',
      until: '2026-11-29',
    });
    // Other sent no revenue: no stack for it.
    expect(series.platforms).toEqual(['chatgpt.com', 'perplexity.ai']);
    expect(series.points.map((p) => p.day)).toEqual(['2026-11-26', '2026-11-27', '2026-11-28']);
    expect(sparkValues(series)).toEqual([0, 1100, 100]);
  });

  it('keeps the top four assistants and stacks the rest as Other', () => {
    const platforms = [
      'chatgpt.com',
      'perplexity.ai',
      'claude.ai',
      'gemini.google.com',
      'grok.com',
    ];
    const value = gaRevenueValue({
      days: platforms.map((platform, i) => ({
        day: '2026-11-28',
        platform,
        sessions: 10,
        keyEvents: 0,
        keyEventSessions: 0,
        transactions: 1,
        revenue: 100 - i,
      })),
    });
    const series = dailySeries(value, 'revenue', { since: '2026-11-28', until: '2026-11-28' });
    expect(series.platforms).toEqual([...platforms.slice(0, 4), OTHER_PLATFORM]);
    expect(series.points[0][OTHER_PLATFORM]).toBe(96);
  });

  it('lists landing pages with revenue per session, and the snippet conversions beside them', () => {
    expect(
      pageRows(gaRevenueValue()).map((p) => [p.page, p.revenuePerSession, p.conversions]),
    ).toEqual([
      ['/gifts', 6, null],
      ['/shop?ref=x', 3, null],
    ]);
    // Matched by path, lower case, without a trailing slash.
    expect(pageRows(snippetDemandValue())[0].conversions).toBe(9);
  });
});

describe("orders from the snippet and Shopify's pixel", () => {
  it('adds revenue up per currency, never across currencies', () => {
    expect(orderRevenue(shopifyValue())).toEqual([{ currency: 'EUR', amount: 550 }]);
    expect(orderRevenue(mixedCurrencyValue())).toEqual([
      { currency: 'EUR', amount: 4210 },
      { currency: 'USD', amount: 1180 },
    ]);
    expect(formatCurrencies(orderRevenue(mixedCurrencyValue()), 0)).toBe('€4,210 + $1,180');
  });

  it("counts orders by the way they came in, and today's", () => {
    expect(orderCounts(shopifyValue(), '2026-11-28')).toEqual({
      shopify: { orders: 6, today: 2 },
      tracking: { orders: 0, today: 0 },
    });
    expect(orderVia(shopifyValue())).toBe('shopify');
    expect(orderVia(mixedCurrencyValue())).toBe('tracking');
    expect(
      orderVia(
        emptyValue({
          snippet: snippet({
            lastOrderAt: { shopify: '2026-11-01T00:00:00Z', tracking: '2026-11-02T00:00:00Z' },
          }),
        }),
      ),
    ).toBe('both');
    expect(lastOrderAt(shopifyValue())).toBe('2026-11-28T09:00:00Z');
  });

  it('compares revenue with the period before only in one, same currency', () => {
    expect(orderRevenueChange(shopifyValue())).toEqual({ kind: 'pct', pct: 10 });
    expect(orderRevenueChange(mixedCurrencyValue())).toEqual({ kind: 'none' });
    const fewBefore = shopifyValue();
    fewBefore.snippet!.ordersPrev = [{ via: 'shopify', currency: 'EUR', orders: 2, revenue: 200 }];
    expect(orderRevenueChange(fewBefore)).toEqual({ kind: 'low' });
  });

  it('lists orders by first-touch assistant and by landing page, the most revenue first', () => {
    expect(orderAssistantRows(shopifyValue())).toEqual([
      { key: 'chatgpt.com', orders: 4, revenue: [{ currency: 'EUR', amount: 400 }] },
      { key: 'perplexity.ai', orders: 2, revenue: [{ currency: 'EUR', amount: 150 }] },
    ]);
    // An order without a value counts, and adds no revenue.
    expect(orderAssistantRows(mixedCurrencyValue())).toEqual([
      { key: 'chatgpt.com', orders: 3, revenue: [{ currency: 'EUR', amount: 4210 }] },
      { key: 'claude.ai', orders: 2, revenue: [{ currency: 'USD', amount: 1180 }] },
    ]);
    expect(orderPageRows(shopifyValue())).toEqual([
      { key: '/shop', orders: 6, revenue: [{ currency: 'EUR', amount: 550 }] },
    ]);
  });

  it("charts one currency's revenue by day and assistant", () => {
    const series = dailySeries(mixedCurrencyValue(), 'orderRevenue', {
      since: '2026-11-28',
      until: '2026-11-28',
      currency: 'USD',
    });
    expect(series.platforms).toEqual(['claude.ai']);
    expect(sparkValues(series)).toEqual([1180]);
  });
});

describe('demand figures', () => {
  it("headlines the snippet's conversions when they're on, else Analytics' key events", () => {
    expect(demandTotal(gaDemandValue())).toBe(60);
    expect(demandTotal(snippetDemandValue())).toBe(50);
    expect(snippetByGoal(snippetDemandValue())).toEqual([
      { goal: 'signup', conversions: 38 },
      { goal: 'demo', conversions: 12 },
    ]);
  });

  it('compares the headline count with the period before', () => {
    expect(demandChange(gaDemandValue())).toEqual({ kind: 'pct', pct: 50 });
    expect(demandChange(snippetDemandValue())).toEqual({ kind: 'pct', pct: 25 });
    expect(demandChange(gaDemandValue({ prev: null }))).toEqual({ kind: 'none' });
  });

  it('gives each assistant its key event rate against Google organic once both are large enough', () => {
    const rows = assistantRows(snippetDemandValue(), 'demand');
    expect(rows.map((r) => [r.platform, r.conversions, r.keyEvents])).toEqual([
      ['chatgpt.com', 38, 50],
      ['claude.ai', 12, 10],
    ]);
    // 34 of 300 against organic's 200 of 4,000: 2.3×.
    expect(rows[0].rate).toEqual({ kind: 'rate', pct: 11.3 });
    expect(rows[0].vsOrganic).toBeCloseTo(34 / 300 / 0.05);
    expect(rows[1].vsOrganic).not.toBeNull();
    // Below 30 sessions the rate is a low sample.
    const small = assistantRows(
      gaDemandValue({
        days: [
          {
            day: '2026-11-28',
            platform: 'claude.ai',
            sessions: 12,
            keyEvents: 6,
            keyEventSessions: 4,
            transactions: 0,
            revenue: 0,
          },
        ],
      }),
      'demand',
    );
    expect(small[0].rate).toEqual({ kind: 'low' });
    expect(small[0].vsOrganic).toBeNull();
  });
});
