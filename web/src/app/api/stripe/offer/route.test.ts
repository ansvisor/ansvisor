// @vitest-environment node
import type { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

/** Checkout for a plan staff offered: only what is offered, at the saved price, for an admin. */

const who = vi.hoisted(() => ({ user: { id: 'u1', email: 'a@example.com' } as object | null }));
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: who.user } }) },
    from: () => ({
      select: () => ({
        eq: () => ({ single: async () => ({ data: { organization_id: 'org1', role: 'admin' } }) }),
      }),
    }),
  }),
}));
const db = vi.hoisted(() => ({
  row: {} as Record<string, unknown>,
  read: vi.fn(),
  update: vi.fn(),
}));
vi.mock('@/lib/supabase/admin', () => ({
  supabaseAdmin: {
    from: () => ({
      select: () => ({
        eq: (column: string, value: unknown) => {
          db.read(column, value);
          return { maybeSingle: async () => ({ data: db.row, error: null }) };
        },
      }),
      update: (values: unknown) => ({
        eq: async () => {
          db.update(values);
          return { error: null };
        },
      }),
    }),
  },
}));
const may = vi.hoisted(() => vi.fn());
vi.mock('@/lib/custom-role-permissions', () => ({ mayDoAdminWork: may }));
const stripeApi = vi.hoisted(() => ({ create: vi.fn(), customer: vi.fn() }));
vi.mock('@/lib/stripe', () => ({
  priceIdFor: (plan: string, interval: string) => `price_${plan}_${interval}`,
  stripe: {
    customers: { create: stripeApi.customer },
    checkout: { sessions: { create: stripeApi.create } },
  },
}));
const live = vi.hoisted(() => vi.fn());
const params = vi.hoisted(() => vi.fn((input: unknown) => input));
vi.mock('@/lib/billing/offer-purchase', () => ({
  hasLiveSubscription: live,
  offerCheckoutParams: params,
}));

const { POST } = await import('./route');
const post = (body: unknown) =>
  POST(
    new Request('http://localhost/api/stripe/offer', {
      method: 'POST',
      body: JSON.stringify(body),
    }) as unknown as NextRequest,
  );

const deal = {
  name: 'Example',
  monthlyUsd: 1992,
  yearlyUsd: null,
  prompts: 2500,
  brands: 1,
  platforms: ['chatgpt-web'],
};

beforeEach(() => {
  vi.clearAllMocks();
  who.user = { id: 'u1', email: 'a@example.com' };
  may.mockResolvedValue(true);
  live.mockResolvedValue(false);
  db.row = {
    id: 'org1',
    stripe_customer_id: 'cus1',
    plan_overrides: { offer: { plans: ['growth'], deal, startTracking: true } },
  };
  stripeApi.create.mockResolvedValue({ url: 'https://checkout.stripe.com/c/1' });
  stripeApi.customer.mockResolvedValue({ id: 'cus_new' });
});

describe('POST /api/stripe/offer', () => {
  it('sells the deal as saved, whatever price the request names', async () => {
    const res = await post({
      choice: 'deal',
      interval: 'month',
      monthlyUsd: 1,
      organizationId: 'x',
    });
    expect(await res.json()).toEqual({ url: 'https://checkout.stripe.com/c/1' });
    expect(db.read).toHaveBeenCalledWith('id', 'org1');
    expect(params).toHaveBeenCalledWith(
      expect.objectContaining({ choice: 'deal', deal, organizationId: 'org1', customerId: 'cus1' }),
    );
  });

  it('refuses what isn’t offered', async () => {
    for (const body of [
      { choice: 'starter', interval: 'month' },
      { choice: 'deal', interval: 'year' },
    ]) {
      expect((await post(body)).status).toBe(403);
    }
    db.row.plan_overrides = null;
    expect((await post({ choice: 'growth', interval: 'month' })).status).toBe(403);
    expect((await post({ choice: 'enterprise', interval: 'month' })).status).toBe(400);
    expect(stripeApi.create).not.toHaveBeenCalled();
  });

  it('is for a signed-in admin', async () => {
    may.mockResolvedValue(false);
    expect((await post({ choice: 'growth', interval: 'month' })).status).toBe(403);
    who.user = null;
    expect((await post({ choice: 'growth', interval: 'month' })).status).toBe(401);
    expect(stripeApi.create).not.toHaveBeenCalled();
  });

  it('starts no second subscription beside one that runs or is being paid', async () => {
    live.mockResolvedValue(true);
    const res = await post({ choice: 'growth', interval: 'year' });
    expect(res.status).toBe(409);
    expect(stripeApi.create).not.toHaveBeenCalled();
  });

  it('makes the Stripe customer first for an account without one', async () => {
    db.row.stripe_customer_id = null;
    await post({ choice: 'growth', interval: 'year' });
    expect(db.update).toHaveBeenCalledWith({ stripe_customer_id: 'cus_new' });
    expect(params).toHaveBeenCalledWith(
      expect.objectContaining({ customerId: 'cus_new', priceId: 'price_growth_year' }),
    );
  });
});
