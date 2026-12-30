import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * AT-017 (spec §3.2): the KPI cards' Google totals come from two database
 * functions, asked for only when their source has data, with Search
 * Console's short ranges ending on its latest reported day.
 */

const rpc = vi.fn();
/** Each table's rows and the filters asked of it: the brand, and HubSpot's won deals. */
const tables: Record<string, unknown> = {};
const filters: [string, string, unknown][] = [];
function from(table: string) {
  const query = {
    select: () => query,
    eq: (col: string, v: unknown) => (filters.push([table, `eq.${col}`, v]), query),
    gte: (col: string, v: unknown) => (filters.push([table, `gte.${col}`, v]), query),
    lt: (col: string, v: unknown) => (filters.push([table, `lt.${col}`, v]), query),
    lte: (col: string, v: unknown) => (filters.push([table, `lte.${col}`, v]), query),
    gt: (col: string, v: unknown) => (filters.push([table, `gt.${col}`, v]), query),
    order: () => query,
    limit: async () => ({ data: tables[table] ?? [], error: null }),
    maybeSingle: async () => ({ data: tables[table] ?? null, error: null }),
  };
  return query;
}
const plan = { crm: true };
vi.mock('@/lib/guards/plan-guard', () => ({ getOrgPlan: async () => ({ crm: plan.crm }) }));
vi.mock('@/config/plans', async (orig) => ({
  ...(await orig<typeof import('@/config/plans')>()),
  hasFeature: (p: { crm: boolean }, feature: string) => feature === 'crm_integrations' && p.crm,
}));
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    from,
    // .single() for the totals; awaited as it is for ga_ai_value's one jsonb.
    rpc: (fn: string, args: Record<string, unknown>) => ({
      single: () => rpc(fn, args),
      maybeSingle: () => rpc(fn, args),
      then: (resolve: (v: unknown) => unknown, reject: (e: unknown) => unknown) =>
        rpc(fn, args).then(resolve, reject),
    }),
  }),
}));
vi.mock('@/config/api', () => ({ API_BASE_URL: 'http://api.test' }));

import { getTrafficGoogleTotals } from './traffic';

const GA_ROW = {
  sessions: 812,
  ai_sessions: 4,
  ai_engaged_sessions: 3,
  ai_key_events: 1,
  ai_key_event_sessions: 1,
  ai_revenue: 149.9,
  organic_sessions: 1000,
  organic_engaged_sessions: 580,
  organic_key_events: 60,
  organic_key_event_sessions: 50,
};
const GSC_ROW = {
  since: '2026-10-16',
  until: '2026-10-16',
  clicks: 36,
  prev_clicks: 30,
  last_date: '2026-10-16',
};

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-10-18T12:30:00.000Z'));
  rpc.mockReset();
  for (const k of Object.keys(tables)) delete tables[k];
  filters.length = 0;
  plan.crm = true;
  tables.brands = { ga_currency: 'TRY', organization_id: 'org-1' };
  rpc.mockImplementation(async (fn: string) => ({
    data: fn === 'ga_traffic_totals' ? GA_ROW : fn === 'gsc_hourly_totals' ? null : GSC_ROW,
    error: null,
  }));
});

afterEach(() => {
  vi.useRealTimers();
});

const DAY = { dateFrom: '2026-10-17T12:30:00.000Z' };

describe('getTrafficGoogleTotals', () => {
  it("reads the range's days, and Search Console's latest reported day for 24 hours", async () => {
    const totals = await getTrafficGoogleTotals('b1', DAY, {
      ga: true,
      gsc: true,
      gscLatestDays: 1,
    });

    expect(rpc).toHaveBeenCalledWith('ga_traffic_totals', {
      p_brand_id: 'b1',
      p_since: '2026-10-17',
      p_until: '2026-10-18',
    });
    expect(rpc).toHaveBeenCalledWith('gsc_click_totals', {
      p_brand_id: 'b1',
      p_since: '2026-10-18',
      p_until: '2026-10-18',
      p_latest: true,
    });
    expect(totals).toEqual({
      ga: {
        sessions: 812,
        aiSessions: 4,
        aiEngagedSessions: 3,
        aiKeyEvents: 1,
        aiKeyEventSessions: 1,
        aiRevenue: 149.9,
        currency: 'TRY',
        // Google organic, the page's comparison (AT-005).
        organic: { sessions: 1000, engagedSessions: 580, keyEvents: 60, keyEventSessions: 50 },
      },
      gsc: {
        since: '2026-10-16',
        until: '2026-10-16',
        clicks: 36,
        prevClicks: 30,
        provisionalFrom: null,
        hourly: false,
      },
    });
    // Without hourly rows the 24 hours read the latest day (00685).
    expect(rpc).toHaveBeenCalledWith('gsc_hourly_totals', { p_brand_id: 'b1' });
  });

  it("reads Google's latest 24 hours when it has them (00685)", async () => {
    rpc.mockImplementation(async (fn: string) => ({
      data:
        fn === 'gsc_hourly_totals'
          ? {
              since: '2026-10-17T10:00:00+00:00',
              until: '2026-10-18T09:00:00+00:00',
              clicks: 41,
              prev_clicks: 33,
            }
          : GSC_ROW,
      error: null,
    }));
    const totals = await getTrafficGoogleTotals('b1', DAY, {
      ga: false,
      gsc: true,
      gscLatestDays: 1,
    });
    expect(totals.gsc).toEqual({
      since: '2026-10-17',
      until: '2026-10-18',
      clicks: 41,
      prevClicks: 33,
      provisionalFrom: '2026-10-17',
      hourly: true,
    });
  });

  it('reads the latest day when the hours stopped, or their read failed (00685)', async () => {
    const hours = { since: '2026-10-14T10:00:00Z', until: '2026-10-15T09:00:00Z', clicks: 9 };
    rpc.mockImplementation(async (fn: string) =>
      fn === 'gsc_hourly_totals'
        ? { data: { ...hours, prev_clicks: null }, error: null }
        : { data: { ...GSC_ROW, provisional_from: '2026-10-16' }, error: null },
    );
    const opts = { ga: false, gsc: true, gscLatestDays: 1 };
    expect((await getTrafficGoogleTotals('b1', DAY, opts)).gsc).toMatchObject({
      clicks: 36,
      provisionalFrom: '2026-10-16',
      hourly: false,
    });

    rpc.mockImplementation(async (fn: string) =>
      fn === 'gsc_hourly_totals'
        ? { data: null, error: { message: 'function does not exist' } }
        : { data: GSC_ROW, error: null },
    );
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect((await getTrafficGoogleTotals('b1', DAY, opts)).gsc).toMatchObject({ hourly: false });
    error.mockRestore();
  });

  it('asks for hours only for the 24-hour range', async () => {
    await getTrafficGoogleTotals('b1', DAY, { ga: false, gsc: true, gscLatestDays: 7 });
    expect(rpc.mock.calls.map((c) => c[0])).toEqual(['gsc_click_totals']);
  });

  it("asks for a week's worth of Search Console's latest days", async () => {
    await getTrafficGoogleTotals(
      'b1',
      { dateFrom: '2026-10-11T12:30:00.000Z' },
      { ga: false, gsc: true, gscLatestDays: 7 },
    );
    expect(rpc).toHaveBeenCalledWith('gsc_click_totals', {
      p_brand_id: 'b1',
      p_since: '2026-10-12',
      p_until: '2026-10-18',
      p_latest: true,
    });
  });

  it('reads a custom range as it is, and all time from the start', async () => {
    await getTrafficGoogleTotals(
      'b1',
      { dateFrom: '2026-09-01', dateTo: '2026-09-30T23:59:59.999Z' },
      { ga: true, gsc: true, gscLatestDays: null },
    );
    expect(rpc).toHaveBeenCalledWith('gsc_click_totals', {
      p_brand_id: 'b1',
      p_since: '2026-09-01',
      p_until: '2026-09-30',
      p_latest: false,
    });

    rpc.mockClear();
    await getTrafficGoogleTotals('b1', {}, { ga: true, gsc: false, gscLatestDays: null });
    expect(rpc).toHaveBeenCalledWith('ga_traffic_totals', {
      p_brand_id: 'b1',
      p_since: null,
      p_until: '2026-10-18',
    });
  });

  it("doesn't ask a source without data", async () => {
    const totals = await getTrafficGoogleTotals('b1', DAY, {
      ga: false,
      gsc: false,
      gscLatestDays: 1,
    });
    expect(rpc).not.toHaveBeenCalled();
    expect(totals).toEqual({ ga: null, gsc: null });
  });

  it('keeps no previous period for all time', async () => {
    rpc.mockResolvedValue({
      data: { ...GSC_ROW, since: null, prev_clicks: null },
      error: null,
    });
    const totals = await getTrafficGoogleTotals(
      'b1',
      {},
      {
        ga: false,
        gsc: true,
        gscLatestDays: null,
      },
    );
    expect(totals.gsc).toMatchObject({ since: null, prevClicks: null });
  });

  it('still loads the Google totals when the AI value read fails, as before 00570 is applied', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    rpc.mockImplementation(async (fn: string) =>
      fn === 'ga_ai_value'
        ? {
            data: null,
            error: { message: 'Could not find the function public.ga_ai_value', code: 'PGRST202' },
          }
        : { data: fn === 'ga_traffic_totals' ? GA_ROW : GSC_ROW, error: null },
    );
    const totals = await getTrafficGoogleTotals('b1', DAY, {
      ga: true,
      gsc: false,
      gscLatestDays: 1,
      value: true,
    });
    expect(totals.ga).not.toBeNull();
    expect(totals.value).toBeNull();
    expect(err).toHaveBeenCalledWith('[traffic] ga_ai_value read failed', expect.any(String));
    err.mockRestore();
  });

  it('reads what AI visits are worth in the same call, with or without Analytics (00570)', async () => {
    rpc.mockImplementation(async (fn: string) => ({
      data:
        fn === 'ga_ai_value'
          ? {
              through: '2026-10-17',
              has_purchases: true,
              ai: { sessions: 4, revenue: 149.9, transactions: 2 },
              days: [],
              pages: [],
              snippet: null,
            }
          : fn === 'ga_traffic_totals'
            ? GA_ROW
            : GSC_ROW,
      error: null,
    }));
    tables.ga_ai_traffic_stats = [{ date: '2026-10-17', purchase_revenue: 120 }];
    const totals = await getTrafficGoogleTotals('b1', DAY, {
      ga: true,
      gsc: false,
      gscLatestDays: 1,
      value: true,
    });
    // One of the two purchases makes most of the revenue.
    expect(totals.value?.oneOrder).toMatchObject({ day: '2026-10-17', period: 'current' });
    expect(rpc).toHaveBeenCalledWith('ga_ai_value', {
      p_brand_id: 'b1',
      p_since: '2026-10-17',
      p_until: '2026-10-18',
      p_limit: 10,
    });
    expect(totals.value).toMatchObject({
      through: '2026-10-17',
      hasPurchases: true,
      ai: { sessions: 4, revenue: 149.9, transactions: 2 },
    });

    // Without Analytics: the snippet's and Shopify's orders still count.
    rpc.mockClear();
    const snippetOnly = await getTrafficGoogleTotals('b1', DAY, {
      ga: false,
      gsc: false,
      gscLatestDays: 1,
      value: true,
      valuePages: 0,
    });
    expect(rpc.mock.calls.map((c) => c[0])).toEqual(['ga_ai_value']);
    expect(rpc).toHaveBeenCalledWith('ga_ai_value', expect.objectContaining({ p_limit: 0 }));
    expect(snippetOnly.ga).toBeNull();
    expect(snippetOnly.value).not.toBeNull();
  });

  it("reads HubSpot's AI deals won in the range with the value, on a plan with the CRM (owner, 22 Dec 2026)", async () => {
    rpc.mockResolvedValue({ data: null, error: null });
    tables.brands = { organization_id: 'o1' };
    tables.hubspot_ai_deals = [
      { amount: '1200.50', currency: 'USD' },
      { amount: 300, currency: 'EUR' },
      { amount: null, currency: null },
    ];
    const opts = { ga: false, gsc: false, gscLatestDays: 1, value: true };
    const totals = await getTrafficGoogleTotals('b1', DAY, opts);
    expect(totals.wonDeals).toEqual({
      count: 3,
      amounts: [
        { currency: 'USD', amount: 1200.5 },
        { currency: 'EUR', amount: 300 },
      ],
    });
    expect(filters).toEqual(
      expect.arrayContaining([
        ['hubspot_ai_deals', 'eq.brand_id', 'b1'],
        ['hubspot_ai_deals', 'eq.is_won', true],
        ['hubspot_ai_deals', 'gte.close_date', '2026-10-17T00:00:00.000Z'],
        ['hubspot_ai_deals', 'lt.close_date', '2026-10-19T00:00:00.000Z'],
      ]),
    );

    // None won, or a plan without the CRM: no line.
    tables.hubspot_ai_deals = [];
    expect((await getTrafficGoogleTotals('b1', DAY, opts)).wonDeals).toBeNull();
    tables.hubspot_ai_deals = [{ amount: 5, currency: 'USD' }];
    plan.crm = false;
    expect((await getTrafficGoogleTotals('b1', DAY, opts)).wonDeals).toBeNull();
    // Not read at all without the value.
    expect('wonDeals' in (await getTrafficGoogleTotals('b1', DAY, { ...opts, value: false }))).toBe(
      false,
    );
  });

  it('fails loudly when a read fails', async () => {
    rpc.mockResolvedValue({ data: null, error: { message: 'permission denied' } });
    await expect(
      getTrafficGoogleTotals('b1', DAY, { ga: true, gsc: false, gscLatestDays: 1 }),
    ).rejects.toThrow('permission denied');
  });
});
