import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * GET /api/stripe/trial: how the caller's organization can start a plan, so
 * no page promises what Checkout won't give: the free trial, and whether the
 * first-month offer goes with it (or with Monthly once the trial was used).
 */

let org: Record<string, unknown> | null;
let orgId: string | null;

const row = (data: unknown) => {
  const query = { select: () => query, eq: () => query, single: async () => ({ data }) };
  return query;
};

vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: { id: 'u1' } } }) },
    from: (table: string) => row(table === 'profiles' ? { organization_id: orgId } : org),
  }),
}));

const startOfferFor = vi.hoisted(() => vi.fn());
vi.mock('@/lib/billing/first-month-offer', () => ({ startOfferFor }));
vi.mock('@/lib/stripe', () => ({ stripe: {} }));

const { GET } = await import('./route');

beforeEach(() => {
  vi.clearAllMocks();
  orgId = 'org1';
  org = { stripe_customer_id: 'cus_1', stripe_subscription_id: 'sub_old' };
  startOfferFor.mockResolvedValue({ trialAvailable: false, firstMonthOffer: true });
});

describe('GET /api/stripe/trial', () => {
  it('answers the trial and the first-month offer for the organization', async () => {
    const res = await GET();
    expect(await res.json()).toEqual({
      trialAvailable: false,
      firstMonthOffer: true,
      trialDays: 7,
    });
    // The customer, and that the organization had a subscription already.
    expect(startOfferFor).toHaveBeenCalledWith(expect.anything(), 'cus_1', true);
  });

  it('answers for a new person with no organization yet', async () => {
    orgId = null;
    org = null;
    startOfferFor.mockResolvedValue({ trialAvailable: true, firstMonthOffer: true });
    const res = await GET();
    expect(await res.json()).toMatchObject({ trialAvailable: true, firstMonthOffer: true });
    expect(startOfferFor).toHaveBeenCalledWith(expect.anything(), null, false);
  });

  it('says it could not tell when Stripe cannot be read', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    startOfferFor.mockRejectedValue(new Error('down'));
    expect((await GET()).status).toBe(500);
  });
});
