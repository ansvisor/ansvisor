// @vitest-environment node
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

/** Staff's number of prompts a workspace may simulate (00823): staff only, saved and logged. */

const ORG = '11111111-1111-4111-8111-111111111111';
const state = vi.hoisted(() => ({
  user: null as Record<string, unknown> | null,
  org: null as Record<string, unknown> | null,
  writes: [] as unknown[][],
}));

vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: state.user } }) },
  }),
}));
vi.mock('@/lib/supabase/admin', () => {
  const write =
    (table: string, kind: string) =>
    async (...row: unknown[]) => (state.writes.push([kind, table, ...row]), { error: null });
  return {
    supabaseAdmin: {
      from: (table: string) => ({
        select: () => ({
          eq: () => ({ maybeSingle: async () => ({ data: state.org, error: null }) }),
        }),
        delete: () => ({ eq: write(table, 'delete') }),
        upsert: write(table, 'upsert'),
        insert: write(table, 'insert'),
      }),
    },
  };
});

const { saveSimulationAllowance } = await import('./staff-simulation');

beforeEach(() => {
  vi.stubEnv('STAFF_EMAILS', 'staff@ansvisor.example');
  state.user = { email: 'staff@ansvisor.example', email_confirmed_at: '2026-01-01T00:00:00Z' };
  state.org = { id: ORG, plan: 'growth', contract_plan: null, simulation_allowances: null };
  state.writes = [];
});
afterEach(() => vi.unstubAllEnvs());

it('sets a number, or gives the plan’s back, and logs who did it', async () => {
  expect(await saveSimulationAllowance(ORG, 0)).toEqual({ ok: true });
  expect(state.writes).toEqual([
    [
      'upsert',
      'simulation_allowances',
      expect.objectContaining({ organization_id: ORG, monthly_prompts: 0, free_from: null }),
    ],
    [
      'insert',
      'staff_account_changes',
      {
        organization_id: ORG,
        staff_email: 'staff@ansvisor.example',
        action: 'simulation_allowance_changed',
        details: {
          before: { monthly_prompts: null, free_from: null },
          after: { monthly_prompts: 0, free_from: null, by_hand: false },
        },
      },
    ],
  ]);
  state.writes = [];
  state.org = { id: ORG, simulation_allowances: { monthly_prompts: 300 } };
  expect(await saveSimulationAllowance(ORG, null)).toEqual({ ok: true });
  expect(state.writes[0]).toEqual(['delete', 'simulation_allowances', 'organization_id', ORG]);
});

it('writes nothing for anyone but staff, for a wrong number, or without a change', async () => {
  expect(await saveSimulationAllowance(ORG, null)).toEqual({ ok: true });
  for (const wrong of [-1, 1.5, 1_000_001, '5' as never])
    expect(await saveSimulationAllowance(ORG, wrong)).toEqual({ ok: false, reason: 'invalid' });
  expect(await saveSimulationAllowance('x', 5)).toEqual({ ok: false, reason: 'invalid' });
  state.org = null;
  expect(await saveSimulationAllowance(ORG, 5)).toEqual({ ok: false, reason: 'not_found' });
  state.user = { email: 'someone@shop.example', email_confirmed_at: '2026-01-01T00:00:00Z' };
  await expect(saveSimulationAllowance(ORG, 5)).rejects.toThrow('Not found');
  expect(state.writes).toEqual([]);
});

it('opens an account made by hand for free from now, and keeps its end while it runs', async () => {
  const DAY = 86_400_000;
  const org = (own: object | null) =>
    (state.org = {
      id: ORG,
      plan: 'enterprise',
      contract_plan: null,
      simulation_allowances: own,
    });
  const saved = () => state.writes[0]?.[2] as { monthly_prompts: number; free_from: string | null };
  org(null);
  expect(await saveSimulationAllowance(ORG, 10, true)).toEqual({ ok: true });
  expect(Math.abs(Date.parse(saved().free_from!) - Date.now())).toBeLessThan(5000);
  expect(state.writes[1][2]).toMatchObject({ details: { after: { by_hand: true } } });

  const running = new Date(Date.now() - 3 * DAY).toISOString();
  org({ monthly_prompts: 10, free_from: running });
  state.writes = [];
  await saveSimulationAllowance(ORG, 25, true);
  expect(saved()).toMatchObject({ monthly_prompts: 25, free_from: running });

  // They ended: the same number again starts them anew.
  const ended = new Date(Date.now() - 20 * DAY).toISOString();
  org({ monthly_prompts: 10, free_from: ended });
  state.writes = [];
  await saveSimulationAllowance(ORG, 10, true);
  expect(Date.parse(saved().free_from!)).toBeGreaterThan(Date.parse(ended));

  // It pays now, is closed, or has its few to try again.
  for (const number of [10, 0]) {
    state.writes = [];
    await saveSimulationAllowance(ORG, number);
    expect(saved()).toMatchObject({ monthly_prompts: number, free_from: null });
  }
  state.writes = [];
  await saveSimulationAllowance(ORG, null);
  expect(state.writes[0]).toEqual(['delete', 'simulation_allowances', 'organization_id', ORG]);
});

it('logs that a paid deal’s number counts again', async () => {
  state.org = {
    id: ORG,
    plan: 'enterprise',
    contract_plan: null,
    plan_overrides: { simulatedPrompts: 40 },
    simulation_allowances: { monthly_prompts: 300, free_from: null },
  };
  await saveSimulationAllowance(ORG, null);
  expect(state.writes[1][2]).toMatchObject({ details: { after: { by_hand: true, deal: 40 } } });
});

it('logs that its trial rights’ number counts again', async () => {
  state.org = {
    id: ORG,
    plan: 'enterprise',
    contract_plan: null,
    plan_overrides: { trial: { since: '2027-01-05T09:00:00Z' } },
    simulation_allowances: { monthly_prompts: 300, free_from: null },
  };
  await saveSimulationAllowance(ORG, null);
  expect(state.writes[1][2]).toMatchObject({ details: { after: { by_hand: true, trial: 20 } } });
});

it('gives free days to no account that has a plan, and none without a number', async () => {
  expect(await saveSimulationAllowance(ORG, 10, true)).toEqual({ ok: false, reason: 'invalid' });
  expect(await saveSimulationAllowance(ORG, null, true)).toEqual({ ok: false, reason: 'invalid' });
  expect(await saveSimulationAllowance(ORG, 0, true)).toEqual({ ok: false, reason: 'invalid' });
  expect(state.writes).toEqual([]);
});
