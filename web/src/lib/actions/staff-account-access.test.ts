// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TRIAL_CLOSED, TRIAL_RIGHTS } from '@/lib/staff-account-access';

/** Staff set what an account set up by hand may do: staff only, saved and logged. */

const ORG = '11111111-1111-4111-8111-111111111111';
const state = vi.hoisted(() => ({
  user: null as Record<string, unknown> | null,
  org: null as Record<string, unknown> | null,
  updates: [] as Record<string, unknown>[],
  inserts: [] as Record<string, unknown>[],
}));

vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: state.user } }) },
  }),
}));
vi.mock('@/lib/supabase/admin', () => ({
  supabaseAdmin: {
    from: () => ({
      select: () => ({
        eq: () => ({ maybeSingle: async () => ({ data: state.org, error: null }) }),
      }),
      update: (row: Record<string, unknown>) => ({
        eq: async () => (state.updates.push(row), { error: null }),
      }),
      insert: async (row: Record<string, unknown>) => (state.inserts.push(row), { error: null }),
    }),
  },
}));

const { saveAccountAccess } = await import('./staff-account-access');

const access = (level: string) => ({
  level,
  rights: Object.fromEntries(TRIAL_RIGHTS.map((r) => [r.key, r.preset])),
  closed: [...TRIAL_CLOSED],
  days: 14,
});

beforeEach(() => {
  vi.stubEnv('STAFF_EMAILS', 'staff@ansvisor.example');
  state.user = { email: 'staff@ansvisor.example', email_confirmed_at: '2026-01-01T00:00:00Z' };
  state.org = {
    id: ORG,
    plan: 'enterprise',
    contract_plan: null,
    stripe_subscription_id: null,
    subscription_status: 'canceled',
    staff_stopped_at: '2026-12-31T00:00:00Z',
    staff_stopped_status: 'active',
    plan_overrides: null,
    automation_settings: {},
    prompt_writing: {},
  };
  state.updates = [];
  state.inserts = [];
});
afterEach(() => vi.unstubAllEnvs());

describe('saveAccountAccess', () => {
  it('opens a stopped account on a trial’s rights, and logs it', async () => {
    expect(await saveAccountAccess(ORG, access('trial'))).toEqual({ ok: true });
    expect(state.updates[0]).toMatchObject({
      subscription_status: 'active',
      staff_stopped_at: null,
      plan_overrides: { maxPrompts: 100, trial: { contents: 10 } },
      prompt_writing: { monthly: 100 },
    });
    expect(state.inserts[0]).toMatchObject({
      organization_id: ORG,
      staff_email: 'staff@ansvisor.example',
      action: 'account_access_changed',
      details: { before: { access: 'read_only' }, after: { access: 'trial' } },
    });
  });

  it('says so when the days given are already over, and changes nothing', async () => {
    const handOver = { access: 'trial', days: 14, opened: '2026-01-01T00:00:00Z', until: null };
    state.org = { ...state.org, plan_overrides: { handOver } };
    expect(await saveAccountAccess(ORG, access('trial'))).toEqual({
      ok: false,
      reason: 'days_over',
    });
    expect(state.updates).toEqual([]);
    expect(await saveAccountAccess(ORG, access('closed'))).toEqual({ ok: true });
    expect(state.updates[0]).toMatchObject({ plan_overrides: { handOver: { access: 'closed' } } });
  });

  it('makes a running account read only, as staff’s stop does', async () => {
    state.org = { ...state.org, subscription_status: 'active', staff_stopped_at: null };
    expect(await saveAccountAccess(ORG, access('read_only'))).toEqual({ ok: true });
    expect(state.updates[0]).toMatchObject({
      subscription_status: 'canceled',
      staff_stopped_status: 'active',
    });
    expect(state.updates[0].staff_stopped_at).toEqual(expect.any(String));
  });

  it('leaves an account on a contract plan, a Stripe plan or another plan alone', async () => {
    for (const over of [
      { contract_plan: 'agency_10' },
      { stripe_subscription_id: 'sub_1' },
      { plan: 'growth' },
    ]) {
      const org = state.org;
      state.org = { ...org, ...over };
      expect(await saveAccountAccess(ORG, access('trial'))).toEqual({
        ok: false,
        reason: 'not_by_hand',
      });
      state.org = org;
    }
    expect(state.updates).toEqual([]);
  });

  it('refuses a bad request, and tells anyone else nothing is there', async () => {
    expect(await saveAccountAccess(ORG, { level: 'trial' })).toEqual({
      ok: false,
      reason: 'invalid',
    });
    state.user = { email: 'owner@example.com', email_confirmed_at: '2026-01-01T00:00:00Z' };
    await expect(saveAccountAccess(ORG, access('trial'))).rejects.toThrow('Not found');
    expect(state.updates).toEqual([]);
  });
});
