/**
 * Test fixtures for what AI visits are worth (traffic-ai-value.ts): one
 * value per branch of the first card's switch. Example figures only.
 */

import type { AiFigures, SnippetOrders, TrafficAiValue } from '@/lib/traffic-ai-value';

export const figures = (
  sessions: number,
  revenue: number,
  transactions: number,
  keyEvents = transactions * 2,
  keyEventSessions = transactions,
): AiFigures => ({ sessions, keyEvents, keyEventSessions, transactions, revenue });

const EMPTY = figures(0, 0, 0, 0, 0);

/** Nothing synced, conversions off: the "nothing" branch. */
export const emptyValue = (over: Partial<TrafficAiValue> = {}): TrafficAiValue => ({
  currency: null,
  through: null,
  firstDay: null,
  hasPurchases: false,
  ai: EMPTY,
  prev: null,
  organic: EMPTY,
  days: [],
  pageCount: 0,
  pages: [],
  snippet: null,
  ...over,
});

/** Google Analytics reports purchases: AI revenue from Analytics. */
export const gaRevenueValue = (over: Partial<TrafficAiValue> = {}): TrafficAiValue =>
  emptyValue({
    through: '2026-11-28',
    firstDay: '2026-08-01',
    hasPurchases: true,
    ai: figures(400, 1200, 24, 40, 30),
    prev: { sessions: 300, keyEvents: 30, transactions: 18, revenue: 1000 },
    organic: figures(4000, 2000, 40, 200, 160),
    days: [
      { day: '2026-11-27', platform: 'chatgpt.com', ...figures(200, 800, 14, 20, 15) },
      { day: '2026-11-27', platform: 'perplexity.ai', ...figures(100, 300, 6, 10, 8) },
      { day: '2026-11-28', platform: 'chatgpt.com', ...figures(80, 100, 4, 8, 6) },
      { day: '2026-11-28', platform: 'example-bot.test', ...figures(20, 0, 0, 2, 1) },
    ],
    pageCount: 12,
    pages: [
      { page: '/gifts', ...figures(150, 900, 15) },
      { page: '/shop?ref=x', ...figures(100, 300, 9) },
    ],
    ...over,
  });

const order = (over: Partial<SnippetOrders>): SnippetOrders => ({
  day: '2026-11-28',
  source: 'chatgpt.com',
  via: 'shopify',
  currency: 'EUR',
  orders: 1,
  revenue: 100,
  ...over,
});

type Snippet = NonNullable<TrafficAiValue['snippet']>;
export const snippet = (over: Partial<Snippet> = {}): Snippet => ({
  lastAt: '2026-11-28T09:00:00Z',
  lastOrderAt: { shopify: null, tracking: null },
  conversions: [],
  orders: [],
  pages: [],
  orderPages: [],
  prev: null,
  ordersPrev: null,
  ...over,
});

/** No Analytics revenue; Shopify orders with a value: AI revenue from Shopify. */
export const shopifyValue = (over: Partial<TrafficAiValue> = {}): TrafficAiValue =>
  emptyValue({
    snippet: snippet({
      lastOrderAt: { shopify: '2026-11-28T09:00:00Z', tracking: null },
      orders: [
        order({ day: '2026-11-27', orders: 4, revenue: 400 }),
        order({ day: '2026-11-28', source: 'perplexity.ai', orders: 2, revenue: 150 }),
      ],
      orderPages: [{ page: '/shop', currency: 'EUR', orders: 6, revenue: 550 }],
      ordersPrev: [{ via: 'shopify', currency: 'EUR', orders: 5, revenue: 500 }],
      conversions: [
        { day: '2026-11-27', goal: 'order', source: 'chatgpt.com', conversions: 4 },
        { day: '2026-11-28', goal: 'order', source: 'perplexity.ai', conversions: 2 },
      ],
    }),
    ...over,
  });

/** The site's own tracking, in two currencies: side by side, never summed. */
export const mixedCurrencyValue = (): TrafficAiValue =>
  emptyValue({
    snippet: snippet({
      lastOrderAt: { shopify: null, tracking: '2026-11-28T08:00:00Z' },
      orders: [
        order({ via: 'tracking', currency: 'EUR', orders: 3, revenue: 4210 }),
        order({ via: 'tracking', currency: 'USD', source: 'claude.ai', revenue: 1180 }),
        order({ via: 'tracking', currency: null, source: 'claude.ai', revenue: 0 }),
      ],
    }),
  });

/** No revenue anywhere; Analytics' key events: Demand from AI, from Analytics. */
export const gaDemandValue = (over: Partial<TrafficAiValue> = {}): TrafficAiValue =>
  emptyValue({
    through: '2026-11-28',
    firstDay: '2026-08-01',
    ai: figures(400, 0, 0, 60, 40),
    prev: { sessions: 300, keyEvents: 40, transactions: 0, revenue: 0 },
    organic: figures(4000, 0, 0, 220, 200),
    days: [
      { day: '2026-11-27', platform: 'chatgpt.com', ...figures(300, 0, 0, 50, 34) },
      { day: '2026-11-28', platform: 'claude.ai', ...figures(100, 0, 0, 10, 6) },
    ],
    pageCount: 1,
    pages: [{ page: '/pricing', ...figures(120, 0, 0, 30, 20) }],
    ...over,
  });

/** No revenue; the snippet's conversions on: Demand from AI, its headline the snippet's. */
export const snippetDemandValue = (): TrafficAiValue =>
  gaDemandValue({
    snippet: snippet({
      conversions: [
        { day: '2026-11-27', goal: 'signup', source: 'chatgpt.com', conversions: 38 },
        { day: '2026-11-28', goal: 'demo', source: 'claude.ai', conversions: 12 },
      ],
      pages: [{ page: '/pricing/', conversions: 9 }],
      prev: 40,
    }),
  });
