import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/stripe', () => ({ stripe: {} }));
vi.mock('@/lib/supabase/admin', () => ({ supabaseAdmin: {} }));

const { reconciledUpdate } = await import('./no-card-reconcile');

describe('reconciledUpdate', () => {
  it('leaves a trial still running', () => {
    expect(reconciledUpdate({ status: 'trialing', metadata: {} })).toBeNull();
  });

  it('puts a trial read active by its $0 invoice back to trialing', () => {
    expect(reconciledUpdate({ status: 'trialing', metadata: {} }, 'active')).toEqual({
      subscription_status: 'trialing',
    });
  });

  it('ends a canceled one as the webhook would: read-only on Starter', () => {
    expect(reconciledUpdate({ status: 'canceled', metadata: {} })).toEqual({
      subscription_status: 'canceled',
      plan: 'starter',
      cancel_at_period_end: false,
    });
  });

  it('gives a paid one its plan and lifts the trial limits', () => {
    expect(reconciledUpdate({ status: 'active', metadata: { plan_id: 'growth' } })).toEqual({
      subscription_status: 'active',
      plan: 'growth',
      trial_without_card: false,
    });
  });
});
