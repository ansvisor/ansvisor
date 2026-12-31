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
  state.org = { id: ORG, simulation_allowances: null };
  state.writes = [];
});
afterEach(() => vi.unstubAllEnvs());

it('sets a number, or gives the plan’s back, and logs who did it', async () => {
  expect(await saveSimulationAllowance(ORG, 0)).toEqual({ ok: true });
  expect(state.writes).toEqual([
    [
      'upsert',
      'simulation_allowances',
      expect.objectContaining({ organization_id: ORG, monthly_prompts: 0 }),
    ],
    [
      'insert',
      'staff_account_changes',
      {
        organization_id: ORG,
        staff_email: 'staff@ansvisor.example',
        action: 'simulation_allowance_changed',
        details: { before: { monthly_prompts: null }, after: { monthly_prompts: 0 } },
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
