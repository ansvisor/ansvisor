// @vitest-environment node
import { beforeEach, expect, it, vi } from 'vitest';

/** Whose workspace is asked about, and that a read that failed opens nothing. */

const state = vi.hoisted(() => ({
  cloud: true,
  user: { id: 'u1' } as { id: string } | null,
  rows: {} as Record<string, object | null>,
  error: null as { message: string } | null,
  asked: [] as string[][],
  used: vi.fn(),
}));
vi.mock('@/config/plans', () => ({ isCloud: () => state.cloud }));
const from = (table: string) => ({
  select: () => ({
    eq: (column: string, id: string) => ({
      maybeSingle: async () => {
        state.asked.push([table, column, id]);
        return { data: state.rows[table] ?? null, error: state.error };
      },
    }),
  }),
});
vi.mock('@/lib/supabase/admin', () => ({ supabaseAdmin: { from, rpc: state.used } }));
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: state.user } }) },
    from,
  }),
}));
vi.mock('@/lib/simulation/access', async (original) =>
  (await import('@/lib/simulation/without-early-access.test-util')).withoutEarlyAccess(original),
);
const { simulationClosed, simulationOpen, simulationStoppedFor } = await import('./read-access');

const byHand = {
  plan: 'enterprise',
  contract_plan: null,
  subscription_status: 'active',
  trial_without_card: null,
};
const free = (days: number) => ({
  monthly_prompts: 10,
  free_from: new Date(Date.now() - days * 86_400_000).toISOString(),
});
beforeEach(() => {
  Object.assign(state, { cloud: true, user: { id: 'u1' }, error: null, asked: [] });
  state.rows = { profiles: { organization_id: 'o1' }, organizations: byHand };
});

it("asks about the signed-in person's own workspace", async () => {
  expect(await simulationOpen()).toBe(true);
  expect(state.asked).toEqual([
    ['profiles', 'id', 'u1'],
    ['organizations', 'id', 'o1'],
    ['simulation_allowances', 'organization_id', 'o1'],
  ]);
  state.rows.simulation_allowances = { monthly_prompts: 0, free_from: null };
  expect(await simulationOpen()).toBe(false);
  state.rows.simulation_allowances = { monthly_prompts: 300, free_from: null };
  expect(await simulationOpen()).toBe(true);
});

it('stops what starts or is saved once the 5 to try it are used, and stays open', async () => {
  state.used.mockResolvedValue({ data: [{ prompts: '4' }], error: null });
  expect(await simulationStoppedFor('o1')).toBeNull();
  state.used.mockResolvedValue({ data: [{ prompts: '5' }], error: null });
  expect(await simulationStoppedFor('o1')).toBe('used_up');
  expect(state.used).toHaveBeenCalledWith('simulation_prompts_used', {
    p_organization_id: 'o1',
    p_since: '1970-01-01T00:00:00.000Z',
  });
  // A pack bought before goes on.
  state.used.mockImplementation(async (name: string) => ({
    data: name === 'simulation_packs_left' ? [{ prompts_left: 3 }] : [{ prompts: '5' }],
    error: null,
  }));
  expect(await simulationStoppedFor('o1')).toBeNull();
  expect(await simulationClosed()).toBeNull();
  state.used.mockResolvedValue({ data: null, error: { message: 'down' } });
  await expect(simulationStoppedFor('o1')).rejects.toThrow('down');
  // Any other number keeps back a start alone.
  state.rows.simulation_allowances = { monthly_prompts: 1, free_from: null };
  expect(await simulationStoppedFor('o1')).toBeNull();
  state.rows.simulation_allowances = { monthly_prompts: 0, free_from: null };
  expect(await simulationStoppedFor('o1')).toBe('not_open');
});

it('has a paid deal’s number a month, closed with 0, until staff set one or it ends', async () => {
  state.used.mockResolvedValue({ data: [{ prompts: '5' }], error: null });
  const paid = (simulatedPrompts: number) => ({ ...byHand, plan_overrides: { simulatedPrompts } });
  state.rows.organizations = paid(40);
  expect(await simulationStoppedFor('o1')).toBeNull();
  state.rows.organizations = paid(0);
  expect(await simulationClosed()).toBe('not_open');
  expect(await simulationStoppedFor('o1')).toBe('not_open');
  state.rows.simulation_allowances = { monthly_prompts: 30, free_from: null };
  expect(await simulationOpen()).toBe(true);
  // Cancelled, the webhook leaves it Starter: the deal's 0 says nothing any more.
  state.rows = { ...state.rows, simulation_allowances: null };
  state.rows.organizations = { ...paid(0), plan: 'starter', subscription_status: 'canceled' };
  expect(await simulationOpen()).toBe(true);
});

it('is open for 14 free days and closes by itself', async () => {
  state.rows.simulation_allowances = free(13.9);
  expect(await simulationOpen()).toBe(true);
  state.rows.simulation_allowances = free(14.01);
  expect(await simulationOpen()).toBe(false);
  // It says that they ended, unlike an account never opened.
  expect(await simulationClosed()).toBe('free_ended');
  state.rows.simulation_allowances = { monthly_prompts: 0, free_from: null };
  expect(await simulationClosed()).toBe('not_open');
});

it('stays open on plans, trials and self-hosted servers', async () => {
  for (const org of [
    { ...byHand, plan: 'growth' },
    { ...byHand, plan: 'starter', subscription_status: 'trialing' },
    { ...byHand, contract_plan: 'agency_10' },
  ]) {
    state.rows.organizations = org;
    expect(await simulationOpen()).toBe(true);
  }
  Object.assign(state, { cloud: false, rows: {}, asked: [] });
  expect(await simulationOpen()).toBe(true);
  expect(state.asked).toEqual([]);
});

it('opens nothing for no one signed in, or when it could not be read', async () => {
  state.user = null;
  expect(await simulationOpen()).toBe(false);
  state.user = { id: 'u1' };
  state.error = { message: 'down' };
  await expect(simulationOpen()).rejects.toThrow('down');
});
