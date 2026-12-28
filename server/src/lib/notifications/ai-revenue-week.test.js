import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { translator } from '../i18n.js';

// The reads: the organization's plan (organizations) and the ledger (ai_revenue_ledger, 00612).
const db = vi.hoisted(() => ({ org: null, ledger: null, error: null, asked: [] }));
vi.mock('../../config/supabase.js', () => ({
  default: {
    rpc: async (name, args) => (
      db.asked.push(['rpc', name, args]),
      { data: db.ledger, error: db.error }
    ),
    from: (table) => {
      const chain = {
        select: () => chain,
        eq: (column, value) => (db.asked.push([table, column, value]), chain),
        maybeSingle: async () => ({ data: db.org, error: null }),
      };
      return chain;
    },
  },
}));

const { LEDGER_PATH, dealsInPlan, moneyIn, readRevenueWeek, revenueLine, revenueOf } =
  await import('./ai-revenue-week.js');

/** The week, Monday to Sunday (digestWeek): `end` is the next Monday. */
const range = { start: '2026-12-07T00:00:00.000Z', end: '2026-12-14T00:00:00.000Z' };

/** ai_revenue_ledger's answer for a week, as the function returns it. */
const WEEK = {
  counts: { order: 12, form: 4 },
  totals: {
    orders: {
      count: 12,
      revenue: [
        { currency: 'EUR', count: 1, amount: 120 },
        { currency: 'TRY', count: 11, amount: 24900 },
      ],
      prev: {
        count: 9,
        revenue: [
          { currency: 'TRY', count: 8, amount: 19300 },
          { currency: 'EUR', count: 1, amount: 80 },
        ],
      },
    },
    forms: { count: 4, goals: [{ goal: 'demo', count: 4 }], prev: 2 },
    deals: null,
  },
};

const en = (revenue) => revenueLine(revenue, translator('en'), 'en');

beforeEach(() => {
  // Plans differ only in the cloud: a self-hosted install has every feature.
  vi.stubEnv('IS_CLOUD', 'true');
  db.org = { plan: 'growth', plan_overrides: null };
  db.ledger = WEEK;
  db.error = null;
  db.asked = [];
});
afterEach(() => vi.unstubAllEnvs());

describe('the week’s figures', () => {
  it('are nothing without an answer or without anything in the ledger', () => {
    expect(revenueOf(null)).toBeNull();
    expect(revenueOf({ counts: {}, totals: {} })).toBeNull();
  });

  it('are nothing when only lost deals came in', () => {
    expect(
      revenueOf({
        counts: { deal: 2 },
        totals: { deals: { won_count: 0, open_count: 0, lost_count: 2, won: [], open: [] } },
      }),
    ).toBeNull();
  });

  it('say the currency most orders came in, count the others, and compare it with the week before', () => {
    const revenue = revenueOf(WEEK);
    expect(revenue.orders).toEqual({
      via: 'snippet',
      count: 12,
      money: { currency: 'TRY', amount: 24900 },
      more: 1,
      before: { currency: 'TRY', amount: 19300 },
    });
    expect(revenue.forms).toBe(4);
    expect(en(revenue)).toBe(
      'This week AI brought 12 orders, TRY 24,900 plus 1 more currency (last week TRY 19,300) · 4 forms.',
    );
  });

  it('say the amount in the person’s language', () => {
    const one = revenueOf({
      counts: { order: 11 },
      totals: {
        orders: {
          count: 11,
          revenue: [{ currency: 'TRY', count: 11, amount: 24900 }],
          prev: { count: 8, revenue: [{ currency: 'TRY', count: 8, amount: 19300 }] },
        },
      },
    });
    expect(en(one)).toBe('This week AI brought 11 orders, TRY 24,900 (last week TRY 19,300).');
    expect(revenueLine(one, translator('tr'), 'tr')).toBe(
      "Bu hafta AI'dan 11 sipariş, ₺24.900 (geçen hafta ₺19.300).",
    );
  });

  it('say the week before as nothing in that currency when it had none, and leave it out when it isn’t compared', () => {
    const revenue = revenueOf({
      counts: { order: 2 },
      totals: {
        orders: {
          count: 2,
          revenue: [{ currency: 'USD', count: 2, amount: 300 }],
          prev: { count: 1, revenue: [{ currency: 'EUR', count: 1, amount: 50 }] },
        },
      },
    });
    expect(en(revenue)).toBe('This week AI brought 2 orders, $300 (last week $0).');
    const fresh = revenueOf({
      counts: { order: 2 },
      totals: { orders: { count: 2, revenue: [{ currency: 'USD', count: 2, amount: 300 }] } },
    });
    expect(fresh.orders.before).toBeNull();
    expect(en(fresh)).toBe('This week AI brought 2 orders, $300.');
  });

  it('count orders sent without a value, and compare the count', () => {
    const revenue = revenueOf({
      counts: { order: 3 },
      totals: { orders: { count: 3, revenue: [], prev: { count: 1, revenue: [] } } },
    });
    expect(en(revenue)).toBe('This week AI brought 3 orders (last week 1).');
  });

  it('say Google Analytics’ purchases and key events as its own, in its property’s currency', () => {
    const answer = {
      counts: { ga_day: 3, ga_key: 2 },
      totals: {
        orders: { count: 0, revenue: [], prev: null },
        forms: { count: 0, goals: [], prev: null },
        ga: { purchases: 6, revenue: 1840.4, prev: { purchases: 4, revenue: 1200 } },
        ga_keys: { key_events: 9, prev: 7 },
      },
    };
    const revenue = revenueOf(answer, 'TRY');
    expect(revenue.orders.via).toBe('ga4');
    expect(revenue.forms).toBeNull();
    expect(en(revenue)).toBe(
      'This week AI brought 6 purchases in Google Analytics, TRY 1,840 in revenue (last week TRY 1,200) · 9 key events in Google Analytics.'.replace(
        /TRY /g,
        'TRY\u00a0',
      ),
    );
    // Not known yet (00755): the line says so rather than leave a bare number.
    expect(en(revenueOf(answer))).toBe(
      'This week AI brought 6 purchases in Google Analytics, 1,840 (currency not known yet) in revenue (last week 1,200) · 9 key events in Google Analytics.',
    );
  });

  it('say HubSpot’s won and new deals on their own, never added to the orders', () => {
    const revenue = revenueOf({
      counts: { order: 1, deal: 4 },
      totals: {
        orders: { count: 1, revenue: [{ currency: 'USD', count: 1, amount: 300 }], prev: null },
        deals: {
          connected: true,
          won_count: 2,
          open_count: 2,
          lost_count: 0,
          won: [{ currency: 'USD', count: 2, amount: 12000 }],
          open: [{ currency: 'USD', count: 2, amount: 9000 }],
        },
      },
    });
    expect(en(revenue)).toBe(
      'This week AI brought 1 order, $300 · 2 deals won ($12,000) · 2 new deals.',
    );
    const onlyWon = revenueOf({
      counts: { deal: 1 },
      totals: {
        deals: { won_count: 1, open_count: 0, lost_count: 0, won: [], open: [] },
      },
    });
    expect(en(onlyWon)).toBe('This week AI brought 1 deal won.');
  });

  it('format an unknown currency as a number', () => {
    expect(moneyIn('en', { currency: 'XXXX', amount: 1234.6 })).toBe('1,235');
    expect(moneyIn('en', { currency: null, amount: 99.4 })).toBe('99');
  });
});

describe('reading the week', () => {
  it('reads the ledger’s totals for Monday to Sunday, with deals when the plan has HubSpot', async () => {
    db.org = { plan: 'growth', plan_overrides: null };
    const revenue = await readRevenueWeek({ brandId: 'b1', organizationId: 'o1', range });
    expect(revenue.orders.count).toBe(12);
    const [, name, args] = db.asked.find(([kind]) => kind === 'rpc');
    expect(name).toBe('ai_revenue_ledger');
    expect(args).toEqual({
      p_brand_id: 'b1',
      p_since: '2026-12-07T00:00:00.000Z',
      p_until: '2026-12-13T23:59:59.999Z',
      p_deals: true,
      p_limit: 0,
    });
    expect(db.asked).toContainEqual(['organizations', 'id', 'o1']);
  });

  it('asks for no deals for a plan without HubSpot, or an organization that isn’t there', async () => {
    db.org = { plan: 'starter', plan_overrides: null };
    expect(await dealsInPlan('o1')).toBe(false);
    await readRevenueWeek({ brandId: 'b1', organizationId: 'o1', range });
    expect(db.asked.find(([kind]) => kind === 'rpc')[2].p_deals).toBe(false);
    db.org = null;
    expect(await dealsInPlan('o1')).toBe(false);
    // Self-hosted: every plan has HubSpot.
    vi.stubEnv('IS_CLOUD', 'false');
    db.org = { plan: 'starter', plan_overrides: null };
    expect(await dealsInPlan('o1')).toBe(true);
  });

  it('is nothing for a week with nothing in it, and throws when the ledger can’t be read', async () => {
    db.ledger = { counts: {}, totals: {} };
    expect(await readRevenueWeek({ brandId: 'b1', organizationId: 'o1', range })).toBeNull();
    db.error = { message: 'boom' };
    await expect(readRevenueWeek({ brandId: 'b1', organizationId: 'o1', range })).rejects.toThrow(
      'ai_revenue_ledger: boom',
    );
  });

  it('links to AI Traffic › Revenue ledger', () => {
    expect(LEDGER_PATH).toBe('/dashboard/traffic?tab=conversions');
  });
});
