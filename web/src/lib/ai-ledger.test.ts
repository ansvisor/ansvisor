import { describe, expect, it } from 'vitest';
import {
  changeProofTag,
  filterKindCount,
  filterLedger,
  formFigures,
  hasLedgerData,
  isFixedValue,
  isLedgerCapped,
  ledgerProofTag,
  ledgerSummary,
  ledgerTotal,
  mainMoney,
  markThankYouPages,
  moneyChange,
  orderFigures,
  parseAiLedger,
  sumByCurrency,
  type AiLedger,
  ledgerDays,
} from './ai-ledger';
import { ledgerEntry } from '@/lib/__fixtures__/ai-ledger';

/**
 * AI Traffic › Revenue ledger (00612): the function's answer as the tab
 * reads it, and its rules: currencies never added together, orders never
 * with deals, Analytics' purchases only when the snippet counted no order
 * with a value, and its other key events (00614) only when it counted no
 * conversion at all.
 */

const order = (over: Record<string, unknown> = {}) => ({
  id: 'o1',
  occurred_at: '2026-12-12T14:02:00+00:00',
  kind: 'order',
  status: null,
  ai_source: 'chatgpt.com',
  landing: '/gift-guide',
  value: 34.8,
  currency: 'EUR',
  source: 'shopify',
  goal: 'order',
  label: null,
  purchases: null,
  change: null,
  ...over,
});

const RAW = {
  entries: [
    order({
      change: {
        id: 's1',
        action_id: 'a1',
        action_no: 1497,
        brand_no: 12,
        title: 'FAQ block on the gift guide',
        shipped_at: '2026-11-21T10:00:00+00:00',
        outcome: 'improved',
        confidence: 'high',
        effect: 7.3,
      },
    }),
    order({
      id: 'f1',
      kind: 'form',
      goal: 'custom',
      label: 'wholesale',
      value: null,
      currency: null,
      source: 'snippet',
      ai_source: 'gemini.google.com',
      landing: '/corporate',
    }),
    order({
      id: 'hubspot:101',
      kind: 'deal',
      status: 'won',
      goal: null,
      source: 'hubspot',
      value: '280.00',
      currency: 'EUR',
      landing: '/corporate',
    }),
    order({ id: 'bad', kind: 'nonsense' }),
  ],
  counts: { order: 3, form: 1, deal: 2, ga_day: 0 },
  sources: [
    { source: 'chatgpt.com', count: 4 },
    { source: 'gemini.google.com', count: 1 },
  ],
  totals: {
    orders: {
      count: 3,
      revenue: [
        { currency: 'EUR', count: 2, amount: '100.50' },
        { currency: 'USD', count: 1, amount: 50 },
      ],
      prev: { count: 1, revenue: [{ currency: 'EUR', count: 1, amount: 80.4 }] },
    },
    forms: { count: 1, goals: [{ goal: 'custom', count: 1 }], prev: 0 },
    deals: {
      connected: true,
      won_count: 1,
      open_count: 1,
      lost_count: 0,
      won: [{ currency: 'EUR', count: 1, amount: 280 }],
      open: [
        { currency: 'EUR', count: 1, amount: 400 },
        { currency: null, count: 1, amount: 0 },
      ],
    },
    ga: null,
    top_page: { page: '/gift-guide', currency: 'EUR', revenue: 70, orders: 1 },
  },
};

const ledger = () => parseAiLedger(RAW) as AiLedger;

describe('parseAiLedger', () => {
  it('reads the records, the counts and the totals, and drops what it can’t read', () => {
    const l = ledger();
    expect(l.entries.map((e) => e.id)).toEqual(['o1', 'f1', 'hubspot:101']);
    expect(l.entries[2]).toMatchObject({ kind: 'deal', status: 'won', value: 280 });
    expect(l.entries[1]).toMatchObject({
      kind: 'form',
      status: null,
      value: null,
      label: 'wholesale',
    });
    expect(l.counts).toEqual({ order: 3, form: 1, deal: 2, ga_day: 0, ga_key: 0 });
    // A 00612 answer has no key events: none read.
    expect(l.totals.gaKeys).toBeNull();
    expect(l.entries.every((e) => e.keyEvents === null)).toBe(true);
    expect(l.totals.orders.revenue).toEqual([
      { currency: 'EUR', amount: 100.5, count: 2 },
      { currency: 'USD', amount: 50, count: 1 },
    ]);
    expect(l.totals.deals?.open).toEqual([
      { currency: 'EUR', amount: 400, count: 1 },
      { currency: null, amount: 0, count: 1 },
    ]);
    expect(l.totals.topPage).toEqual({
      page: '/gift-guide',
      currency: 'EUR',
      revenue: 70,
      orders: 1,
    });
  });

  it('reads the change with its action’s code and its measurement', () => {
    expect(ledger().entries[0].change).toEqual({
      id: 's1',
      actionId: 'a1',
      actionCode: 'AC-12',
      title: 'FAQ block on the gift guide',
      shippedAt: '2026-11-21T10:00:00+00:00',
      outcome: 'improved',
      confidence: 'high',
      effect: 7.3,
    });
  });

  it('is null without an answer (no access), and empty for an empty one', () => {
    expect(parseAiLedger(null)).toBeNull();
    expect(parseAiLedger('x')).toBeNull();
    const empty = parseAiLedger({}) as AiLedger;
    expect(empty.entries).toEqual([]);
    expect(empty.totals.deals).toBeNull();
    expect(empty.totals.orders.prev).toBeNull();
    expect(hasLedgerData(empty)).toBe(false);
  });
});

describe('money', () => {
  it('adds amounts per currency, never across, and counts those without one', () => {
    expect(
      sumByCurrency([
        { currency: 'EUR', amount: 10 },
        { currency: 'USD', amount: 99 },
        { currency: 'EUR', amount: 5.5 },
        { currency: null, amount: 1000 },
      ]),
    ).toEqual([
      { currency: 'EUR', amount: 15.5, count: 2 },
      { currency: 'USD', amount: 99, count: 1 },
      { currency: null, amount: 0, count: 1 },
    ]);
  });

  it('names the currency most records came in, and its change against the period before', () => {
    const l = ledger();
    expect(mainMoney(l.totals.orders.revenue)).toEqual({
      currency: 'EUR',
      amount: 100.5,
      count: 2,
    });
    expect(moneyChange(mainMoney(l.totals.orders.revenue), l.totals.orders.prev!.revenue)).toBe(25);
    // Nothing to compare: no period before, or nothing in that currency then.
    expect(moneyChange({ currency: 'EUR', amount: 5, count: 1 }, null)).toBeNull();
    expect(
      moneyChange({ currency: 'USD', amount: 5, count: 1 }, l.totals.orders.prev!.revenue),
    ).toBe(null);
  });
});

describe('what the tab says', () => {
  it('counts the snippet’s orders, with the main currency and the rest named', () => {
    const summary = ledgerSummary(ledger());
    expect(summary.orders).toEqual({
      count: 3,
      money: { currency: 'EUR', amount: 100.5, count: 2 },
      moreCurrencies: 1,
      change: 25,
      via: 'snippet',
    });
    expect(summary.forms).toBe(1);
    // Won deals apart from the orders, never added to them.
    expect(summary.won).toEqual({ count: 1, money: { currency: 'EUR', amount: 280, count: 1 } });
    expect(summary.topPage).toBe('/gift-guide');
  });

  it('counts Analytics’ purchases when the list holds its days, without a currency', () => {
    const l = parseAiLedger({
      ...RAW,
      totals: {
        ...RAW.totals,
        orders: { count: 1, revenue: [], prev: null },
        deals: null,
        ga: { purchases: 4, revenue: 420.5, prev: { purchases: 2, revenue: 210.25 } },
      },
    }) as AiLedger;
    expect(orderFigures(l)).toEqual({
      via: 'ga4',
      count: 4,
      revenue: [{ currency: null, amount: 420.5, count: 4 }],
      prevCount: 2,
      revenueChange: 100,
    });
    const summary = ledgerSummary(l);
    expect(summary.orders).toMatchObject({ count: 4, moreCurrencies: 0, change: 100, via: 'ga4' });
    expect(summary.won).toBeNull();
  });

  it('says Analytics’ amounts in its property’s currency when it’s known (00755)', () => {
    const raw = {
      entries: [
        {
          id: 'ga4:2026-12-11:chatgpt.com',
          kind: 'ga_day',
          source: 'ga4',
          occurred_at: '2026-12-11T00:00:00+00:00',
          value: 120,
          currency: null,
          purchases: 2,
        },
      ],
      totals: {
        ga: { purchases: 2, revenue: 120, prev: null },
        top_page: { page: '/gifts', currency: null, revenue: 120, orders: 2 },
      },
    };
    const l = parseAiLedger(raw, 'TRY') as AiLedger;
    expect(l.entries[0].currency).toBe('TRY');
    expect(orderFigures(l).revenue).toEqual([{ currency: 'TRY', amount: 120, count: 2 }]);
    expect(l.totals.topPage?.currency).toBe('TRY');
    expect(ledgerSummary(l).orders).toMatchObject({
      money: { currency: 'TRY' },
      moreCurrencies: 0,
    });
    // Not known: none is guessed.
    expect((parseAiLedger(raw) as AiLedger).entries[0].currency).toBeNull();
  });

  it('says nothing of a part without records', () => {
    const l = parseAiLedger({ counts: { form: 2 }, totals: { forms: { count: 2 } } }) as AiLedger;
    expect(ledgerSummary(l)).toEqual({
      orders: null,
      forms: 2,
      keyEvents: null,
      won: null,
      topPage: null,
    });
  });
});

describe('Google Analytics key events (00614)', () => {
  const KEYS = {
    entries: [
      order({
        id: 'ga4-key:2026-12-11:chatgpt.com',
        occurred_at: '2026-12-11T00:00:00+00:00',
        kind: 'ga_key',
        source: 'ga4',
        landing: null,
        value: null,
        currency: null,
        goal: null,
        key_events: 3,
      }),
      order({
        id: 'ga4:2026-12-11:chatgpt.com',
        occurred_at: '2026-12-11T00:00:00+00:00',
        kind: 'ga_day',
        source: 'ga4',
        landing: null,
        value: 120,
        currency: null,
        goal: null,
        purchases: 2,
      }),
    ],
    counts: { order: 0, form: 0, deal: 0, ga_day: 1, ga_key: 1 },
    sources: [{ source: 'chatgpt.com', count: 2 }],
    totals: {
      orders: { count: 0, revenue: [], prev: null },
      forms: { count: 0, goals: [], prev: null },
      deals: null,
      ga: { purchases: 2, revenue: 120, prev: null },
      ga_keys: { key_events: '3', prev: 1 },
      top_page: null,
    },
  };
  const keys = () => parseAiLedger(KEYS) as AiLedger;

  it('reads a day of key events: its count, Google Analytics as its source, no amount', () => {
    const [day] = keys().entries;
    expect(day).toMatchObject({
      kind: 'ga_key',
      source: 'ga4',
      keyEvents: 3,
      purchases: null,
      value: null,
      currency: null,
      landing: null,
    });
    expect(keys().entries[1]).toMatchObject({ kind: 'ga_day', purchases: 2, keyEvents: null });
    expect(keys().counts.ga_key).toBe(1);
    expect(keys().totals.gaKeys).toEqual({ keyEvents: 3, prev: 1 });
  });

  it('has no period before when Analytics doesn’t cover it', () => {
    const l = parseAiLedger({
      ...KEYS,
      totals: { ...KEYS.totals, ga_keys: { key_events: 3, prev: null } },
    }) as AiLedger;
    expect(l.totals.gaKeys).toEqual({ keyEvents: 3, prev: null });
    expect(formFigures(l).prevCount).toBeNull();
  });

  it('counts the key events in the forms’ place, against the period before', () => {
    expect(formFigures(keys())).toEqual({ via: 'ga4', count: 3, prevCount: 1 });
    // The snippet's forms otherwise.
    expect(formFigures(ledger())).toEqual({ via: 'snippet', count: 1, prevCount: 0 });
  });

  it('says the key events apart from the forms, next to Analytics’ purchases', () => {
    const summary = ledgerSummary(keys());
    expect(summary.forms).toBeNull();
    expect(summary.keyEvents).toBe(3);
    expect(summary.orders).toMatchObject({ count: 2, via: 'ga4' });
    expect(ledgerSummary(ledger()).keyEvents).toBeNull();
    // Listed but none in the range: nothing to say.
    const none = parseAiLedger({
      ...KEYS,
      entries: [],
      counts: {},
      totals: { ...KEYS.totals, ga: null, ga_keys: { key_events: 0, prev: 2 } },
    }) as AiLedger;
    expect(ledgerSummary(none)).toMatchObject({ forms: null, keyEvents: null });
    expect(formFigures(none)).toEqual({ via: 'ga4', count: 0, prevCount: 2 });
  });

  it('files the key-event days under forms, and counts them in every total', () => {
    const l = keys();
    expect(ledgerTotal(l)).toBe(2);
    expect(hasLedgerData(l)).toBe(true);
    expect(isLedgerCapped(l)).toBe(false);
    expect(filterKindCount(l, 'form')).toBe(1);
    expect(filterKindCount(l, 'order')).toBe(1);
    const ids = (kind: 'form' | 'order') =>
      filterLedger(l.entries, { kind, aiSource: '', search: '' }).map((e) => e.id);
    expect(ids('form')).toEqual(['ga4-key:2026-12-11:chatgpt.com']);
    expect(ids('order')).toEqual(['ga4:2026-12-11:chatgpt.com']);
    // A range with nothing but key events has data.
    expect(hasLedgerData(parseAiLedger({ counts: { ga_key: 4 }, totals: {} }) as AiLedger)).toBe(
      true,
    );
  });
});

describe('the list', () => {
  it('counts every record, past the ones read', () => {
    const l = ledger();
    expect(ledgerTotal(l)).toBe(6);
    expect(isLedgerCapped(l)).toBe(true);
    expect(filterKindCount(l, 'all')).toBe(6);
    expect(filterKindCount(l, 'order')).toBe(3);
    expect(filterKindCount(l, 'deal')).toBe(2);
  });

  it('keeps a kind, an AI source and a search', () => {
    const { entries } = ledger();
    const ids = (f: Parameters<typeof filterLedger>[1]) =>
      filterLedger(entries, f).map((e) => e.id);
    expect(ids({ kind: 'all', aiSource: '', search: '' })).toEqual(['o1', 'f1', 'hubspot:101']);
    expect(ids({ kind: 'form', aiSource: '', search: '' })).toEqual(['f1']);
    expect(ids({ kind: 'all', aiSource: 'gemini.google.com', search: '' })).toEqual(['f1']);
    expect(ids({ kind: 'all', aiSource: '', search: 'CORPORATE' })).toEqual(['f1', 'hubspot:101']);
    // The platform's name, the change's title and its action's code are searched too.
    expect(ids({ kind: 'all', aiSource: '', search: 'gemini' })).toEqual(['f1']);
    expect(ids({ kind: 'all', aiSource: '', search: 'faq block' })).toEqual(['o1']);
    expect(ids({ kind: 'all', aiSource: '', search: 'ac-12' })).toEqual(['o1']);
  });

  it('files Analytics’ days under orders', () => {
    const l = parseAiLedger({
      entries: [order({ id: 'ga4:2026-12-11:chatgpt.com', kind: 'ga_day', source: 'ga4' })],
      counts: { ga_day: 1, order: 2 },
    }) as AiLedger;
    expect(filterLedger(l.entries, { kind: 'order', aiSource: '', search: '' })).toHaveLength(1);
    expect(filterKindCount(l, 'order')).toBe(3);
  });

  it('tags a change as the Actions list does: Proven, Measuring, or nothing', () => {
    const change = ledger().entries[0].change;
    expect(changeProofTag(change)).toEqual({ kind: 'proven', effect: 7.3 });
    expect(changeProofTag({ ...change!, outcome: 'pending', confidence: null })).toEqual({
      kind: 'measuring',
    });
    expect(changeProofTag({ ...change!, outcome: 'no_meaningful_change' })).toBeNull();
    expect(changeProofTag({ ...change!, confidence: 'low' })).toBeNull();
    expect(changeProofTag(null)).toBeNull();
  });

  it('adds the ledger’s own No meaningful change, and still nothing for a decline', () => {
    const change = ledger().entries[0].change!;
    expect(ledgerProofTag({ ...change, outcome: 'no_meaningful_change' })).toEqual({
      kind: 'noChange',
    });
    // The rest as the Actions list tags them.
    expect(ledgerProofTag(change)).toEqual({ kind: 'proven', effect: 7.3 });
    expect(ledgerProofTag({ ...change, outcome: 'pending', confidence: null })).toEqual({
      kind: 'measuring',
    });
    expect(ledgerProofTag({ ...change, outcome: 'declined' })).toBeNull();
    expect(ledgerProofTag({ ...change, outcome: 'not_measurable' })).toBeNull();
    expect(ledgerProofTag({ ...change, outcome: null })).toBeNull();
    expect(ledgerProofTag(null)).toBeNull();
  });
});

describe('thank-you pages (00616)', () => {
  it('tells the snippet’s records thank-you pages counted apart by their ids', () => {
    const l = parseAiLedger({
      ...RAW,
      entries: [
        order({ id: 'o1', source: 'snippet', value: 49, currency: 'EUR' }),
        order({ id: 'o2', source: 'snippet', value: null, currency: null }),
        order({ id: 'o3', source: 'shopify' }),
        { ...RAW.entries[1], id: 'f1' },
      ],
    }) as AiLedger;
    const marked = markThankYouPages(l, new Set(['o1', 'o2', 'o3', 'f1']));
    expect(marked.entries.map((e) => e.source)).toEqual(['page', 'page', 'shopify', 'page']);
    // Nothing else changes, and no ids leave the ledger as it is.
    expect(marked.totals).toBe(l.totals);
    expect(markThankYouPages(l, new Set())).toBe(l);
  });

  it('marks a thank-you page’s amount as its fixed value', () => {
    expect(isFixedValue({ source: 'page', value: 49 })).toBe(true);
    expect(isFixedValue({ source: 'page', value: null })).toBe(false);
    expect(isFixedValue({ source: 'snippet', value: 49 })).toBe(false);
  });
});

describe('ledgerDays', () => {
  const at = (id: string, day: string, over = {}) =>
    ledgerEntry({
      id,
      occurredAt: `2026-12-${day}T09:00:00Z`,
      value: 10,
      currency: 'EUR',
      ...over,
    });
  const all = [
    at('a', '10'),
    at('b', '10', { currency: 'USD' }),
    at('c', '10', { kind: 'deal', status: 'won', value: 900 }),
    at('d', '10', { value: 5 }),
    at('e', '09', { kind: 'form', value: 50 }),
  ];
  const dayOf = (e: { occurredAt: string }) => e.occurredAt.slice(0, 10);

  it('gives each day its orders per currency, without deals or forms', () => {
    const days = ledgerDays(all, all, dayOf);
    expect(days.map((d) => [d.day, d.entries.length])).toEqual([
      ['2026-12-10', 4],
      ['2026-12-09', 1],
    ]);
    expect(days[0].revenue).toEqual([
      { currency: 'EUR', amount: 15 },
      { currency: 'USD', amount: 10 },
    ]);
    expect(days[1].revenue).toEqual([]);
  });

  it('gives no total to a day the list holds only part of', () => {
    const days = ledgerDays(all, all, dayOf, '2026-12-10');
    expect(days[0].entries).toHaveLength(4);
    expect(days[0].revenue).toEqual([]);
  });

  it('keeps a day’s whole total when the page holds part of it', () => {
    const [day] = ledgerDays(all.slice(0, 1), all, dayOf);
    expect(day.entries).toHaveLength(1);
    expect(day.revenue[0].amount).toBe(15);
  });
});
