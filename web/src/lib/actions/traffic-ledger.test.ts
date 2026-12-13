import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PLANS } from '@/config/plans';

/**
 * AI Traffic › Revenue ledger (00612): the action reads the brand's plan,
 * which decides whether HubSpot's deals are read (crm_integrations, as the
 * AI-sourced pipeline), and the page's range as timestamps. The strip's
 * first step reads the brand's AI visibility score over the range's days.
 */

const rpc = vi.fn();
const brandRow = vi.fn();
/** The thank-you pages' records read (00616): its calls, and its answer. */
let pageCalls: unknown[][];
const pageRows = vi.fn();
const pageChain = () => {
  const chain: Record<string, unknown> = {};
  for (const method of ['select', 'eq', 'gte', 'lt', 'order']) {
    chain[method] = (...args: unknown[]) => {
      pageCalls.push([method, ...args]);
      return chain;
    };
  }
  chain.limit = (...args: unknown[]) => {
    pageCalls.push(['limit', ...args]);
    return pageRows();
  };
  return chain;
};
const from = vi.fn((table: string) =>
  table === 'ai_traffic_events'
    ? pageChain()
    : { select: () => ({ eq: () => ({ maybeSingle: brandRow }) }) },
);
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({ rpc, from }),
}));
vi.mock('@/config/api', () => ({ API_BASE_URL: 'http://api.test' }));
const { getOrgPlan } = vi.hoisted(() => ({ getOrgPlan: vi.fn() }));
vi.mock('@/lib/guards/plan-guard', () => ({ getOrgPlan }));

import { getTrafficChangeRevenue, getTrafficLedger, getTrafficVisibility } from './traffic';
import { rawChangeRevenue } from '@/lib/__fixtures__/ai-ledger-changes';

const ANSWER = {
  entries: [
    {
      id: 'e1',
      occurred_at: '2026-10-17T14:02:00+00:00',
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
    },
  ],
  counts: { order: 1, form: 0, deal: 0, ga_day: 0 },
  sources: [{ source: 'chatgpt.com', count: 1 }],
  totals: {
    orders: { count: 1, revenue: [{ currency: 'EUR', count: 1, amount: 34.8 }], prev: null },
    forms: { count: 0, goals: [], prev: null },
    deals: null,
    ga: null,
    top_page: null,
  },
};

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-10-18T12:30:00.000Z'));
  rpc.mockReset();
  rpc.mockResolvedValue({ data: ANSWER, error: null });
  brandRow.mockReset();
  brandRow.mockResolvedValue({ data: { organization_id: 'org-1' }, error: null });
  getOrgPlan.mockReset();
  from.mockClear();
  pageCalls = [];
  pageRows.mockReset();
  pageRows.mockResolvedValue({ data: [], error: null });
});

afterEach(() => {
  vi.useRealTimers();
});

describe('getTrafficLedger', () => {
  it('reads HubSpot deals on a plan with crm_integrations, over the range as it is', async () => {
    getOrgPlan.mockResolvedValue(PLANS.growth);
    const ledger = await getTrafficLedger('b1', {
      dateFrom: '2026-09-18T12:30:00.000Z',
      dateTo: '2026-10-18',
    });

    expect(getOrgPlan).toHaveBeenCalledWith('org-1', expect.anything());
    expect(rpc).toHaveBeenCalledWith('ai_revenue_ledger', {
      p_brand_id: 'b1',
      p_since: '2026-09-18T12:30:00.000Z',
      p_until: '2026-10-18T23:59:59.999Z',
      p_deals: true,
      p_limit: 500,
    });
    expect(ledger?.entries).toHaveLength(1);
    expect(ledger?.totals.orders.revenue).toEqual([{ currency: 'EUR', amount: 34.8, count: 1 }]);
  });

  it('leaves the deals out on a plan without them', async () => {
    getOrgPlan.mockResolvedValue(PLANS.starter);
    await getTrafficLedger('b1', { dateFrom: '2026-10-11T12:30:00.000Z' });
    expect(rpc).toHaveBeenCalledWith(
      'ai_revenue_ledger',
      expect.objectContaining({
        p_since: '2026-10-11T12:30:00.000Z',
        p_until: '2026-10-18T12:30:00.000Z',
        p_deals: false,
      }),
    );
  });

  it('reads all time with neither end, and the limit asked for', async () => {
    getOrgPlan.mockResolvedValue(PLANS.growth);
    await getTrafficLedger('b1', {}, { limit: 50 });
    expect(rpc).toHaveBeenCalledWith(
      'ai_revenue_ledger',
      expect.objectContaining({ p_since: null, p_until: null, p_limit: 50 }),
    );
  });

  it('is null for a brand the person can’t see, without reading the ledger', async () => {
    brandRow.mockResolvedValue({ data: null, error: null });
    expect(await getTrafficLedger('b1', {})).toBeNull();
    expect(getOrgPlan).not.toHaveBeenCalled();
    expect(rpc).not.toHaveBeenCalled();
  });

  it('is null when the function answers null (no access), and throws on its error', async () => {
    getOrgPlan.mockResolvedValue(PLANS.growth);
    rpc.mockResolvedValueOnce({ data: null, error: null });
    expect(await getTrafficLedger('b1', {})).toBeNull();
    rpc.mockResolvedValueOnce({ data: null, error: { message: 'boom' } });
    await expect(getTrafficLedger('b1', {})).rejects.toThrow('boom');
  });

  it('reads no thank-you page records without a snippet record', async () => {
    getOrgPlan.mockResolvedValue(PLANS.growth);
    await getTrafficLedger('b1', {});
    expect(from).not.toHaveBeenCalledWith('ai_traffic_events');
  });

  it('names the snippet’s records thank-you pages counted, by their ids in the range (00616)', async () => {
    getOrgPlan.mockResolvedValue(PLANS.growth);
    const snippet = (id: string) => ({ ...ANSWER.entries[0], id, source: 'snippet' });
    rpc.mockResolvedValue({
      data: { ...ANSWER, entries: [snippet('e1'), snippet('e2'), ANSWER.entries[0]] },
      error: null,
    });
    pageRows.mockResolvedValue({ data: [{ id: 'e2' }], error: null });
    const ledger = await getTrafficLedger('b1', {
      dateFrom: '2026-09-18T12:30:00.000Z',
      dateTo: '2026-10-18',
    });

    expect(ledger?.entries.map((e) => e.source)).toEqual(['snippet', 'page', 'shopify']);
    expect(pageCalls).toEqual([
      ['select', 'id'],
      ['eq', 'brand_id', 'b1'],
      ['eq', 'kind', 'conversion'],
      ['eq', 'origin', 'page'],
      ['gte', 'occurred_at', '2026-09-18T12:30:00.000Z'],
      ['lt', 'occurred_at', '2026-10-18T23:59:59.999Z'],
      ['order', 'occurred_at', { ascending: false }],
      ['limit', 500],
    ]);

    // Unread, they stay the snippet's.
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    pageRows.mockResolvedValue({ data: null, error: { message: 'boom' } });
    const unmarked = await getTrafficLedger('b1', {});
    expect(unmarked?.entries.map((e) => e.source)).toEqual(['snippet', 'snippet', 'shopify']);
    error.mockRestore();
  });
});

describe('getTrafficVisibility', () => {
  /** The daily rollups' answer for a window, by its first day. */
  const rollups = (byDayFrom: Record<string, Record<string, number | null>>) =>
    rpc.mockImplementation(async (_name: string, args: { p_day_from?: string }) => ({
      data: byDayFrom[args.p_day_from ?? 'all'] ?? { answers: 0 },
      error: null,
    }));

  it('scores the range’s whole days, with its change against as many days before', async () => {
    rollups({
      // 100 × (0.6 × 40% mentioned + 0.25 × 20% cited) = 29.
      '2026-10-12': {
        answers: 50,
        mention_answers: 20,
        citation_answers: 10,
        position_factor: null,
      },
      // 100 × (0.6 × 20% + 0.25 × 10%) = 14.5.
      '2026-10-05': { answers: 40, mention_answers: 8, citation_answers: 4, position_factor: null },
    });
    const visibility = await getTrafficVisibility('b1', {
      dateFrom: '2026-10-12T12:30:00.000Z',
      dateTo: '2026-10-18',
    });

    expect(rpc).toHaveBeenCalledWith('ai_visibility_aggregates_daily', {
      p_brand_id: 'b1',
      p_day_from: '2026-10-12',
      p_day_to: '2026-10-18',
    });
    expect(rpc).toHaveBeenCalledWith('ai_visibility_aggregates_daily', {
      p_brand_id: 'b1',
      p_day_from: '2026-10-05',
      p_day_to: '2026-10-11',
    });
    expect(visibility).toEqual({ score: 29, change: 14.5 });
  });

  it('has no change for all time, or without answers before', async () => {
    rollups({
      all: { answers: 10, mention_answers: 5, citation_answers: 0, position_factor: null },
    });
    expect(await getTrafficVisibility('b1', {})).toEqual({ score: 30, change: null });
    expect(rpc).toHaveBeenCalledTimes(1);

    rollups({ '2026-10-12': { answers: 10, mention_answers: 5, citation_answers: 0 } });
    const fresh = await getTrafficVisibility('b1', {
      dateFrom: '2026-10-12',
      dateTo: '2026-10-18',
    });
    expect(fresh).toEqual({ score: 30, change: null });
  });

  it('is null without answers in the range, and throws on the read’s error', async () => {
    rollups({});
    expect(
      await getTrafficVisibility('b1', { dateFrom: '2026-10-12', dateTo: '2026-10-18' }),
    ).toBeNull();
    rpc.mockReset();
    rpc.mockResolvedValue({ data: null, error: { message: 'boom' } });
    await expect(
      getTrafficVisibility('b1', { dateFrom: '2026-10-12', dateTo: '2026-10-18' }),
    ).rejects.toThrow('boom');
  });
});

describe('getTrafficChangeRevenue (00620)', () => {
  it('reads the changes of the last 90 days, the deals with crm_integrations, whatever the range', async () => {
    getOrgPlan.mockResolvedValue(PLANS.growth);
    rpc.mockResolvedValue({ data: rawChangeRevenue(), error: null });
    const data = await getTrafficChangeRevenue('b1');
    expect(getOrgPlan).toHaveBeenCalledWith('org-1', expect.anything());
    expect(rpc).toHaveBeenCalledWith('ai_revenue_by_change', {
      p_brand_id: 'b1',
      p_shipped_from: '2026-07-20T12:30:00.000Z',
      p_deals: true,
      p_limit: 50,
    });
    expect(data?.changes.map((c) => c.change.id)).toEqual(['ship-2', 'ship-1', 'ship-3']);
  });

  it('leaves the deals out on a plan without them', async () => {
    getOrgPlan.mockResolvedValue(PLANS.starter);
    rpc.mockResolvedValue({ data: rawChangeRevenue(), error: null });
    await getTrafficChangeRevenue('b1');
    expect(rpc).toHaveBeenCalledWith(
      'ai_revenue_by_change',
      expect.objectContaining({ p_deals: false }),
    );
  });

  it('is null for a brand the person can’t see, and throws on the read’s error', async () => {
    brandRow.mockResolvedValue({ data: null, error: null });
    expect(await getTrafficChangeRevenue('b1')).toBeNull();
    expect(rpc).not.toHaveBeenCalled();
    brandRow.mockResolvedValue({ data: { organization_id: 'org-1' }, error: null });
    getOrgPlan.mockResolvedValue(PLANS.growth);
    rpc.mockResolvedValue({ data: null, error: { message: 'boom' } });
    await expect(getTrafficChangeRevenue('b1')).rejects.toThrow('boom');
  });
});
