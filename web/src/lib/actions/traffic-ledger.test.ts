import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PLANS } from '@/config/plans';

/**
 * AI Traffic › Revenue ledger (00612): the action reads the brand's plan,
 * which decides whether HubSpot's deals are read (crm_integrations, as the
 * AI-sourced pipeline), and the page's range as timestamps.
 */

const rpc = vi.fn();
const brandRow = vi.fn();
const from = vi.fn(() => ({
  select: () => ({ eq: () => ({ maybeSingle: brandRow }) }),
}));
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({ rpc, from }),
}));
vi.mock('@/config/api', () => ({ API_BASE_URL: 'http://api.test' }));
const { getOrgPlan } = vi.hoisted(() => ({ getOrgPlan: vi.fn() }));
vi.mock('@/lib/guards/plan-guard', () => ({ getOrgPlan }));

import { getTrafficLedger } from './traffic';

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
});
