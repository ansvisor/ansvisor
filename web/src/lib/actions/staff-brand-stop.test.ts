// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Stopping a brand, the staff's action (00624): staff only, the account's
 * own brand (never another workspace's or its demo brand), stopped and paused
 * in one update with the admin client, started again the same way, and one
 * log row each. Supabase is a stand-in.
 */

const ORG = '11111111-1111-4111-8111-111111111111';
const OTHER_ORG = '22222222-2222-4222-8222-222222222222';
const BRAND = '33333333-3333-4333-8333-333333333333';

type Row = Record<string, unknown>;

const state = vi.hoisted(() => ({
  user: null as Record<string, unknown> | null,
  brands: [] as Record<string, unknown>[],
  updates: [] as {
    table: string;
    payload: Record<string, unknown>;
    filters: [string, unknown][];
  }[],
  inserts: [] as { table: string; payload: Record<string, unknown> }[],
  revalidate: vi.fn(),
  fit: vi.fn(),
}));

vi.mock('@/lib/prompt-capacity', () => ({ fitResumedBrand: state.fit }));
vi.mock('next/cache', () => ({ revalidatePath: state.revalidate }));
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: state.user } }) },
  }),
}));

function from(table: string) {
  const filters: [string, unknown][] = [];
  let update: Row | null = null;
  const rows = () =>
    state.brands.filter((row) => filters.every(([column, value]) => row[column] === value));
  const builder = {
    select: () => builder,
    eq: (column: string, value: unknown) => (filters.push([column, value]), builder),
    update: (payload: Row) => ((update = payload), builder),
    insert: async (payload: Row) => {
      state.inserts.push({ table, payload });
      return { error: null };
    },
    // A copy, as a read is: a later update doesn't change what was read.
    maybeSingle: async () => ({ data: rows()[0] ? { ...rows()[0] } : null, error: null }),
    then: (resolve: (value: unknown) => unknown) => {
      if (update) {
        state.updates.push({ table, payload: update, filters: [...filters] });
        for (const row of rows()) Object.assign(row, update);
      }
      return resolve({ data: null, error: null });
    },
  };
  return builder;
}
vi.mock('@/lib/supabase/admin', () => ({ supabaseAdmin: { from } }));

const { setBrandStopped } = await import('./staff-brand-stop');

const STAFF = { email: 'Staff@Ansvisor.example', email_confirmed_at: '2026-01-01T00:00:00Z' };

const brand = (overrides: Row = {}): Row => ({
  id: BRAND,
  name: 'Example Brand',
  organization_id: ORG,
  is_active: true,
  is_demo: false,
  staff_stopped_at: null,
  ...overrides,
});

beforeEach(() => {
  vi.stubEnv('STAFF_EMAILS', 'staff@ansvisor.example');
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-14T12:00:00Z'));
  state.user = STAFF;
  state.brands = [brand()];
  state.updates = [];
  state.inserts = [];
  state.revalidate.mockReset();
  state.fit.mockReset().mockResolvedValue(0);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe('setBrandStopped', () => {
  it('fits a started brand into its plan, and stops it again when that fails (00810)', async () => {
    const stoppedAt = '2026-12-01T00:00:00Z';
    state.brands = [brand({ is_active: false, staff_stopped_at: stoppedAt })];
    expect(await setBrandStopped(ORG, BRAND, false)).toEqual({ ok: true });
    expect(state.fit).toHaveBeenCalledWith(ORG, BRAND);

    state.brands = [brand({ is_active: false, staff_stopped_at: stoppedAt })];
    state.fit.mockRejectedValue(new Error('down'));
    await expect(setBrandStopped(ORG, BRAND, false)).rejects.toThrow('down');
    expect(state.brands[0]).toMatchObject({ is_active: false, staff_stopped_at: stoppedAt });
  });

  it('is not there for anyone but staff', async () => {
    state.user = { email: 'someone@example.com', email_confirmed_at: '2026-01-01T00:00:00Z' };
    await expect(setBrandStopped(ORG, BRAND, true)).rejects.toThrow('Not found');
    expect(state.updates).toEqual([]);
  });

  it('stops and pauses the brand in one update, keyed by brand and workspace, and logs it', async () => {
    expect(await setBrandStopped(ORG, BRAND, true)).toEqual({ ok: true });

    expect(state.updates).toEqual([
      {
        table: 'brands',
        payload: { staff_stopped_at: '2026-12-14T12:00:00.000Z', is_active: false },
        filters: [
          ['id', BRAND],
          ['organization_id', ORG],
        ],
      },
    ]);
    expect(state.inserts).toEqual([
      {
        table: 'staff_account_changes',
        payload: {
          organization_id: ORG,
          staff_email: 'staff@ansvisor.example',
          action: 'brand_stopped',
          details: {
            before: {
              brand_id: BRAND,
              brand_name: 'Example Brand',
              is_active: true,
              staff_stopped_at: null,
            },
            after: {
              brand_id: BRAND,
              brand_name: 'Example Brand',
              is_active: false,
              staff_stopped_at: '2026-12-14T12:00:00.000Z',
            },
          },
        },
      },
    ]);
    expect(state.revalidate).toHaveBeenCalledWith(`/dashboard/admin/accounts/${ORG}`);
  });

  it('starts a stopped brand again, and writes nothing when it already is as asked', async () => {
    state.brands = [brand({ is_active: false, staff_stopped_at: '2026-12-01T00:00:00Z' })];
    expect(await setBrandStopped(ORG, BRAND, true)).toEqual({ ok: true });
    expect(state.updates).toEqual([]);

    expect(await setBrandStopped(ORG, BRAND, false)).toEqual({ ok: true });
    expect(state.updates.map((u) => u.payload)).toEqual([
      { staff_stopped_at: null, is_active: true },
    ]);
    expect(state.inserts[0].payload.action).toBe('brand_started');
  });

  it('finds only the account’s own brand, never its demo brand', async () => {
    expect(await setBrandStopped(OTHER_ORG, BRAND, true)).toEqual({
      ok: false,
      reason: 'not_found',
    });
    state.brands = [brand({ is_demo: true })];
    expect(await setBrandStopped(ORG, BRAND, true)).toEqual({ ok: false, reason: 'not_found' });
    expect(state.updates).toEqual([]);
    expect(state.inserts).toEqual([]);
  });

  it('refuses ids that are not ones', async () => {
    expect(await setBrandStopped('nope', BRAND, true)).toEqual({ ok: false, reason: 'invalid' });
    expect(await setBrandStopped(ORG, 'nope', true)).toEqual({ ok: false, reason: 'invalid' });
    expect(state.updates).toEqual([]);
  });
});
