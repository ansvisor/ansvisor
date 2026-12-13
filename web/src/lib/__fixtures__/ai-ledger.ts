/**
 * Test fixtures for the Revenue ledger (ai-ledger.ts): a range with orders in
 * two currencies, a form, a won and an open deal; a range of Google
 * Analytics' key events (00614); and the empty range. Example figures only.
 */

import type { AiLedger, LedgerChange, LedgerEntry } from '@/lib/ai-ledger';

export const ledgerChange = (over: Partial<LedgerChange> = {}): LedgerChange => ({
  id: 'ship-1',
  actionId: 'action-1',
  actionCode: 'AC-03',
  title: 'Add a comparison table',
  shippedAt: '2026-12-01T09:00:00Z',
  outcome: 'improved',
  confidence: 'high',
  effect: 7.34,
  ...over,
});

export const ledgerEntry = (over: Partial<LedgerEntry> = {}): LedgerEntry => ({
  id: 'order-1',
  occurredAt: '2026-12-10T14:32:00Z',
  kind: 'order',
  status: null,
  aiSource: 'chatgpt.com',
  landing: '/gift-guide',
  value: 120.5,
  currency: 'EUR',
  source: 'snippet',
  goal: 'order',
  label: null,
  purchases: null,
  keyEvents: null,
  change: null,
  ...over,
});

/** Nothing in the range. */
export const emptyLedger = (over: Partial<AiLedger> = {}): AiLedger => ({
  entries: [],
  counts: { order: 0, form: 0, deal: 0, ga_day: 0, ga_key: 0 },
  sources: [],
  totals: {
    orders: { count: 0, revenue: [], prev: null },
    forms: { count: 0, goals: [], prev: null },
    deals: null,
    ga: null,
    gaKeys: null,
    topPage: null,
  },
  ...over,
});

/** Orders in EUR and USD, a demo form, a won and an open HubSpot deal. */
export const fullLedger = (over: Partial<AiLedger> = {}): AiLedger =>
  emptyLedger({
    entries: [
      ledgerEntry({ change: ledgerChange() }),
      ledgerEntry({
        id: 'order-2',
        occurredAt: '2026-12-09T10:00:00Z',
        aiSource: 'perplexity.ai',
        landing: '/pricing',
        value: 40,
        currency: 'USD',
        source: 'shopify',
        change: ledgerChange({ id: 'ship-2', outcome: 'pending', confidence: null, effect: null }),
      }),
      ledgerEntry({
        id: 'form-1',
        occurredAt: '2026-12-08T08:15:00Z',
        kind: 'form',
        aiSource: 'gemini.google.com',
        landing: '/demo',
        value: null,
        currency: null,
        goal: 'demo',
        label: 'pricing-demo',
      }),
      ledgerEntry({
        id: 'deal-1',
        occurredAt: '2026-12-07T00:00:00Z',
        kind: 'deal',
        status: 'won',
        landing: '/pricing',
        value: 5000,
        currency: 'EUR',
        source: 'hubspot',
        goal: null,
      }),
      ledgerEntry({
        id: 'deal-2',
        occurredAt: '2026-12-06T00:00:00Z',
        kind: 'deal',
        status: 'open',
        aiSource: 'claude.ai',
        landing: '/enterprise',
        value: 9000,
        currency: 'EUR',
        source: 'hubspot',
        goal: null,
      }),
    ],
    counts: { order: 2, form: 1, deal: 2, ga_day: 0, ga_key: 0 },
    sources: [
      { source: 'chatgpt.com', count: 2 },
      { source: 'perplexity.ai', count: 1 },
      { source: 'gemini.google.com', count: 1 },
      { source: 'claude.ai', count: 1 },
    ],
    totals: {
      orders: {
        count: 2,
        revenue: [
          { currency: 'EUR', amount: 120.5, count: 1 },
          { currency: 'USD', amount: 40, count: 1 },
        ],
        prev: { count: 1, revenue: [{ currency: 'EUR', amount: 100, count: 1 }] },
      },
      forms: { count: 1, goals: [{ goal: 'demo', count: 1 }], prev: 0 },
      deals: {
        connected: true,
        wonCount: 1,
        openCount: 1,
        lostCount: 0,
        won: [{ currency: 'EUR', amount: 5000, count: 1 }],
        open: [{ currency: 'EUR', amount: 9000, count: 1 }],
      },
      ga: null,
      gaKeys: null,
      topPage: { page: '/gift-guide', currency: 'EUR', revenue: 120.5, orders: 1 },
    },
    ...over,
  });

/** A day of Google Analytics' key events from one AI platform, less its purchases (00614). */
export const gaKeyEntry = (over: Partial<LedgerEntry> = {}): LedgerEntry =>
  ledgerEntry({
    id: 'ga4-key:2026-12-10:chatgpt.com',
    occurredAt: '2026-12-10T00:00:00Z',
    kind: 'ga_key',
    landing: null,
    value: null,
    currency: null,
    source: 'ga4',
    goal: null,
    keyEvents: 3,
    ...over,
  });

/**
 * No conversion from the snippet in the range: Google Analytics' key events
 * from ChatGPT and Perplexity on two days, 5 in all, against 4 before.
 */
export const gaKeysLedger = (over: Partial<AiLedger> = {}): AiLedger =>
  emptyLedger({
    entries: [
      gaKeyEntry(),
      gaKeyEntry({
        id: 'ga4-key:2026-12-09:perplexity.ai',
        occurredAt: '2026-12-09T00:00:00Z',
        aiSource: 'perplexity.ai',
        keyEvents: 2,
      }),
    ],
    counts: { order: 0, form: 0, deal: 0, ga_day: 0, ga_key: 2 },
    sources: [
      { source: 'chatgpt.com', count: 1 },
      { source: 'perplexity.ai', count: 1 },
    ],
    totals: { ...emptyLedger().totals, gaKeys: { keyEvents: 5, prev: 4 } },
    ...over,
  });
