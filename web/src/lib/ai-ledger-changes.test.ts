import { describe, expect, it } from 'vitest';
import {
  afterDaysOf,
  changeProof,
  changeRevenueFor,
  changeRevenueRows,
  hasWindowData,
  parseChangeRevenue,
  proofRevenueTieIn,
  windowFacts,
  type AiChangeRevenue,
} from './ai-ledger-changes';
import {
  AS_OF,
  changeWindow,
  rawChange,
  rawChangeRevenue,
  rawWindow,
} from './__fixtures__/ai-ledger-changes';

/**
 * Revenue ledger › AI revenue on changed pages (00620): each change's page,
 * 30 days before it and 30 days after it (the days so far while it fills),
 * read from ai_revenue_by_change. Currencies stay apart, orders never join
 * deals, and the revenue is only shown beside the proof, never credited.
 */

const parse = (raw: unknown) => parseChangeRevenue(raw)!;
const one = (more: Record<string, unknown>, top: Record<string, unknown> = {}) =>
  parse({ via: 'snippet', as_of: AS_OF, changes: [rawChange(more)], ...top });

describe('parseChangeRevenue', () => {
  it('reads each change, its action’s code, its page and both windows', () => {
    const data = parse(rawChangeRevenue());
    expect(data.via).toBe('snippet');
    expect(data.asOf).toBe(AS_OF);
    expect(data.changes.map((c) => c.change.id)).toEqual(['ship-2', 'ship-1', 'ship-3']);
    const proven = data.changes[1];
    expect(proven.change).toMatchObject({
      actionId: 'action-112',
      actionCode: 'AC-112',
      title: 'FAQ block on the gift guide',
      outcome: 'improved',
      confidence: 'high',
      effect: 7.3,
    });
    expect(proven.page).toBe('/gift-guide');
    expect(proven.before.orders).toEqual({
      count: 9,
      revenue: [{ currency: 'TRY', count: 9, amount: 18400 }],
    });
    expect(proven.after.orders.revenue).toEqual([{ currency: 'TRY', count: 17, amount: 33700 }]);
    expect(proven.before.deals).toBeNull();
  });

  it('is null without an answer (no access), and skips a change without a page', () => {
    expect(parseChangeRevenue(null)).toBeNull();
    expect(one({ page: null }).changes).toEqual([]);
    expect(one({ shipped_at: null }).changes).toEqual([]);
  });

  it('reads Analytics’ purchases as the orders, without a currency', () => {
    const data = one(
      {
        after: rawWindow({ orders: 4, revenue: [{ currency: null, count: 4, amount: 980 }] }),
      },
      { via: 'ga4' },
    );
    expect(data.via).toBe('ga4');
    expect(windowFacts(data.changes[0].after, data.via)).toEqual([
      { kind: 'purchases', count: 4, money: [{ currency: null, count: 4, amount: 980 }] },
    ]);
  });
});

describe('the windows', () => {
  it('has a full after window 30 days on, and the days so far before then', () => {
    expect(afterDaysOf('2026-11-01T09:00:00.000Z', AS_OF)).toBe(30);
    expect(afterDaysOf('2026-12-02T00:00:00.000Z', AS_OF)).toBe(12);
    // The day it went live is day 1.
    expect(afterDaysOf('2026-12-13T11:00:00.000Z', AS_OF)).toBe(1);
    expect(afterDaysOf('2026-11-13T12:00:00.000Z', AS_OF)).toBe(30);

    const [filling, full] = parse(rawChangeRevenue()).changes;
    expect(filling).toMatchObject({ afterDays: 12, partial: true });
    expect(full).toMatchObject({ afterDays: 30, partial: false });
  });

  it('keeps the before window and the after window apart', () => {
    const [, proven] = parse(rawChangeRevenue()).changes;
    expect(windowFacts(proven.before, 'snippet')).toEqual([
      { kind: 'orders', count: 9, money: [{ currency: 'TRY', count: 9, amount: 18400 }] },
    ]);
    expect(windowFacts(proven.after, 'snippet')).toEqual([
      { kind: 'orders', count: 17, money: [{ currency: 'TRY', count: 17, amount: 33700 }] },
    ]);
  });

  it('keeps currencies apart: one amount per currency, never added', () => {
    const data = one({
      after: rawWindow({
        orders: 5,
        revenue: [
          { currency: 'USD', count: 2, amount: 300 },
          { currency: 'TRY', count: 3, amount: 4500 },
        ],
      }),
    });
    const [orders] = windowFacts(data.changes[0].after, 'snippet');
    expect(orders).toEqual({
      kind: 'orders',
      count: 5,
      money: [
        { currency: 'TRY', count: 3, amount: 4500 },
        { currency: 'USD', count: 2, amount: 300 },
      ],
    });
  });

  it('keeps orders, forms, won deals and open deals apart, never summed together', () => {
    const data = one({
      after: rawWindow({
        orders: 2,
        revenue: [{ currency: 'EUR', count: 2, amount: 400 }],
        forms: 3,
        deals: {
          won_count: 1,
          open_count: 2,
          won: [{ currency: 'EUR', count: 1, amount: 9000 }],
          open: [{ currency: 'EUR', count: 2, amount: 5000 }],
        },
      }),
    });
    expect(windowFacts(data.changes[0].after, 'snippet')).toEqual([
      { kind: 'orders', count: 2, money: [{ currency: 'EUR', count: 2, amount: 400 }] },
      { kind: 'forms', count: 3 },
      { kind: 'won', count: 1, money: [{ currency: 'EUR', count: 1, amount: 9000 }] },
      { kind: 'open', count: 2, money: [{ currency: 'EUR', count: 2, amount: 5000 }] },
    ]);
  });

  it('counts an order without a value, and says no amount for it', () => {
    const data = one({ after: rawWindow({ orders: 3 }) });
    expect(windowFacts(data.changes[0].after, 'snippet')).toEqual([
      { kind: 'orders', count: 3, money: [] },
    ]);
  });
});

describe('changeRevenueRows', () => {
  it('lists the changes whose page had a record, before or after', () => {
    const data = parse(
      rawChangeRevenue({
        changes: [
          rawChange({ id: 'empty', before: rawWindow(), after: rawWindow() }),
          rawChange({ id: 'before-only', after: rawWindow() }),
          rawChange({
            id: 'deals-only',
            before: rawWindow(),
            after: rawWindow({ deals: { open_count: 1 } }),
          }),
        ],
      }),
    );
    expect(changeRevenueRows(data).map((c) => c.change.id)).toEqual(['before-only', 'deals-only']);
  });

  it('has none, so no card, without a change with ledger data', () => {
    expect(changeRevenueRows(null)).toEqual([]);
    expect(changeRevenueRows(parse(rawChangeRevenue({ changes: [] })))).toEqual([]);
    expect(hasWindowData(changeWindow())).toBe(false);
    expect(
      hasWindowData(changeWindow({ deals: { wonCount: 0, openCount: 0, won: [], open: [] } })),
    ).toBe(false);
  });
});

describe('changeProof', () => {
  it('uses the existing tags: Proven with confidence, Measuring with its verdict day, No meaningful change', () => {
    const [measuring, proven, flat] = parse(rawChangeRevenue()).changes;
    expect(changeProof(proven.change)).toEqual({
      tag: { kind: 'proven', effect: 7.3 },
      confidence: 'high',
      verdictOn: null,
    });
    // The 14-day verdict after 2 Dec.
    expect(changeProof(measuring.change)).toEqual({
      tag: { kind: 'measuring' },
      confidence: null,
      verdictOn: '2026-12-16',
    });
    expect(changeProof(flat.change)).toEqual({
      tag: { kind: 'noChange' },
      confidence: null,
      verdictOn: null,
    });
  });

  it('has none for a decline, a change that couldn’t be measured, or no measurement', () => {
    for (const outcome of ['declined', 'not_measurable', null]) {
      expect(changeProof(one({ outcome }).changes[0].change)).toBeNull();
    }
    // A Low confidence verdict isn't Proven, as on the Actions list.
    expect(changeProof(one({ confidence: 'low' }).changes[0].change)).toBeNull();
  });
});

describe('changeRevenueFor (the Proof card)', () => {
  const data = parse(rawChangeRevenue());

  it('finds the Proof card’s ship event when its page had a record', () => {
    expect(changeRevenueFor(data, 'ship-1')?.change.id).toBe('ship-1');
  });

  it('is null for another ship event, an empty page, or nothing read', () => {
    expect(changeRevenueFor(data, 'ship-9')).toBeNull();
    expect(changeRevenueFor(null, 'ship-1')).toBeNull();
    const empty = one({ before: rawWindow(), after: rawWindow() });
    expect(changeRevenueFor(empty, 'ship-1')).toBeNull();
  });
});

describe('proofRevenueTieIn (Reports)', () => {
  it('ties the proven change to its orders’ revenue, against the 30 days before', () => {
    expect(proofRevenueTieIn(parse(rawChangeRevenue()))).toEqual({
      page: '/gift-guide',
      kind: 'orders',
      amount: { currency: 'TRY', count: 17, amount: 33700 },
      before: 18400,
      days: 30,
    });
  });

  it('never ties a change that isn’t proven', () => {
    const data = parse(rawChangeRevenue());
    const unproven: AiChangeRevenue = {
      ...data,
      changes: data.changes.filter((c) => c.change.outcome !== 'improved'),
    };
    expect(proofRevenueTieIn(unproven)).toBeNull();
    expect(proofRevenueTieIn(null)).toBeNull();
  });

  it('compares the same currency before, and 0 when there was none', () => {
    const data = one({
      before: rawWindow({ orders: 2, revenue: [{ currency: 'USD', count: 2, amount: 90 }] }),
      after: rawWindow({
        orders: 4,
        revenue: [
          { currency: 'EUR', count: 3, amount: 600 },
          { currency: 'USD', count: 1, amount: 50 },
        ],
      }),
    });
    expect(proofRevenueTieIn(data)).toMatchObject({
      amount: { currency: 'EUR', amount: 600 },
      before: 0,
    });
  });

  it('says won deals when the page had no order revenue, never adding the two', () => {
    const data = one({
      before: rawWindow({
        deals: { won_count: 1, won: [{ currency: 'USD', count: 1, amount: 2000 }] },
      }),
      after: rawWindow({
        orders: 2,
        forms: 1,
        deals: { won_count: 2, won: [{ currency: 'USD', count: 2, amount: 12000 }] },
      }),
    });
    expect(proofRevenueTieIn(data)).toEqual({
      page: '/gift-guide',
      kind: 'deals',
      amount: { currency: 'USD', count: 2, amount: 12000 },
      before: 2000,
      days: 30,
    });
  });

  it('picks the proven change with the most orders, and says the days so far', () => {
    const data = parse({
      via: 'snippet',
      as_of: AS_OF,
      changes: [
        rawChange({
          id: 'new',
          page: '/new',
          shipped_at: '2026-12-02T00:00:00.000Z',
          after: rawWindow({ orders: 30, revenue: [{ currency: 'TRY', count: 30, amount: 9000 }] }),
        }),
        rawChange({ id: 'old', page: '/old' }),
      ],
    });
    expect(proofRevenueTieIn(data)).toMatchObject({ page: '/new', days: 12 });
  });

  it('uses Analytics’ one amount, without a currency, when it is the orders', () => {
    const data = one(
      {
        before: rawWindow({ orders: 1, revenue: [{ currency: null, count: 1, amount: 100 }] }),
        after: rawWindow({ orders: 3, revenue: [{ currency: null, count: 3, amount: 450 }] }),
      },
      { via: 'ga4' },
    );
    expect(proofRevenueTieIn(data)).toMatchObject({
      kind: 'orders',
      amount: { currency: null, amount: 450 },
      before: 100,
    });
  });
});
