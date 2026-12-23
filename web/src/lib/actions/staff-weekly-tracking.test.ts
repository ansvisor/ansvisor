// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * A workspace's weekly tracking, the staff's action (00659, 00661): staff
 * only, the override saved with the admin client, weekly prompts moved back
 * to daily where the workspace no longer has it, and one log row. Supabase
 * is a stand-in.
 */

const ORG = '11111111-1111-4111-8111-111111111111';

type Row = Record<string, unknown>;

const state = vi.hoisted(() => ({
  user: null as Record<string, unknown> | null,
  tables: {} as Record<string, Record<string, unknown>[]>,
  updates: [] as { table: string; payload: Record<string, unknown>; filters: string[] }[],
  inserts: [] as { table: string; payload: Record<string, unknown> }[],
}));

vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: state.user } }) },
  }),
}));

function from(table: string) {
  const filters: [string, unknown, 'eq' | 'in'][] = [];
  let update: Row | null = null;
  const rows = () =>
    (state.tables[table] ?? []).filter((row) =>
      filters.every(([column, value, op]) =>
        op === 'in' ? (value as unknown[]).includes(row[column]) : row[column] === value,
      ),
    );
  const builder = {
    select: () => builder,
    eq: (column: string, value: unknown) => (filters.push([column, value, 'eq']), builder),
    in: (column: string, value: unknown[]) => (filters.push([column, value, 'in']), builder),
    update: (payload: Row) => ((update = payload), builder),
    insert: async (payload: Row) => {
      state.inserts.push({ table, payload });
      return { error: null };
    },
    maybeSingle: async () => ({ data: rows()[0] ? { ...rows()[0] } : null, error: null }),
    then: (resolve: (value: unknown) => unknown) => {
      if (update) {
        state.updates.push({ table, payload: update, filters: filters.map(([c]) => c) });
        for (const row of rows()) Object.assign(row, update);
        return resolve({ data: null, error: null });
      }
      return resolve({ data: rows().map((row) => ({ ...row })), error: null });
    },
  };
  return builder;
}
vi.mock('@/lib/supabase/admin', () => ({ supabaseAdmin: { from } }));

const { saveWeeklyTracking } = await import('./staff-weekly-tracking');

const STAFF = { email: 'Staff@Ansvisor.example', email_confirmed_at: '2026-01-01T00:00:00Z' };

function seed(plan: string, weekly_tracking: string | null) {
  state.tables = {
    organizations: [{ id: ORG, plan, weekly_tracking }],
    brands: [{ id: 'b1', organization_id: ORG }],
    prompt_sets: [{ id: 's1', brand_id: 'b1' }],
    prompts: [
      { id: 'p1', prompt_set_id: 's1', tracking_frequency: 'weekly' },
      { id: 'p2', prompt_set_id: 's1', tracking_frequency: 'daily' },
    ],
  };
}

const frequencies = () => state.tables.prompts.map((row) => row.tracking_frequency);

beforeEach(() => {
  vi.stubEnv('STAFF_EMAILS', 'staff@ansvisor.example');
  vi.stubEnv('NEXT_PUBLIC_IS_CLOUD', 'true');
  state.user = STAFF;
  state.updates = [];
  state.inserts = [];
  seed('growth', null);
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('saveWeeklyTracking', () => {
  it('is not there for anyone but staff', async () => {
    state.user = { email: 'someone@example.com', email_confirmed_at: '2026-01-01T00:00:00Z' };
    await expect(saveWeeklyTracking(ORG, 'off')).rejects.toThrow('Not found');
    expect(state.updates).toEqual([]);
  });

  it('refuses a bad id or choice, and an account that is not there', async () => {
    expect(await saveWeeklyTracking('nope', 'on')).toEqual({ ok: false, reason: 'invalid' });
    expect(await saveWeeklyTracking(ORG, 'weekly')).toEqual({ ok: false, reason: 'invalid' });
    expect(await saveWeeklyTracking('99999999-9999-4999-8999-999999999999', 'on')).toEqual({
      ok: false,
      reason: 'not_found',
    });
    expect(state.updates).toEqual([]);
  });

  it('gives it to a Starter account, prompts untouched, and logs it', async () => {
    seed('starter', null);
    expect(await saveWeeklyTracking(ORG, 'on')).toEqual({ ok: true });
    expect(state.tables.organizations[0].weekly_tracking).toBe('on');
    expect(frequencies()).toEqual(['weekly', 'daily']);
    expect(state.inserts).toEqual([
      {
        table: 'staff_account_changes',
        payload: {
          organization_id: ORG,
          staff_email: 'staff@ansvisor.example',
          action: 'weekly_tracking_changed',
          details: { before: { weekly_tracking: null }, after: { weekly_tracking: 'on' } },
        },
      },
    ]);
  });

  it('takes it away: every weekly prompt back to daily', async () => {
    expect(await saveWeeklyTracking(ORG, 'off')).toEqual({ ok: true });
    expect(state.tables.organizations[0].weekly_tracking).toBe('off');
    expect(frequencies()).toEqual(['daily', 'daily']);
  });

  it('back to the plan on Starter moves weekly prompts back too; on Growth it does not', async () => {
    seed('starter', 'on');
    await saveWeeklyTracking(ORG, 'plan');
    expect(state.tables.organizations[0].weekly_tracking).toBeNull();
    expect(frequencies()).toEqual(['daily', 'daily']);

    seed('growth', 'off');
    state.tables.prompts[1].tracking_frequency = 'weekly';
    await saveWeeklyTracking(ORG, 'plan');
    expect(frequencies()).toEqual(['weekly', 'weekly']);
  });

  it('changes and logs nothing when the choice is what it was', async () => {
    expect(await saveWeeklyTracking(ORG, 'plan')).toEqual({ ok: true });
    expect(state.updates).toEqual([]);
    expect(state.inserts).toEqual([]);
  });
});
