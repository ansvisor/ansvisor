// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { settingsFromStored } from '@/lib/staff-automation';

/**
 * Saving a workspace's automatic jobs: staff only, and sentiment's switch
 * turns every brand of the workspace, leaving brands alone when it's as it was.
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

const { saveAutomationSettings } = await import('./staff-automation');

const STAFF = { email: 'Staff@Ansvisor.example', email_confirmed_at: '2026-01-01T00:00:00Z' };
const OTHER = '22222222-2222-4222-8222-222222222222';
const sentiment = () => state.tables.brands.map((row) => row.sentiment_enabled);

beforeEach(() => {
  vi.stubEnv('STAFF_EMAILS', 'staff@ansvisor.example');
  state.user = STAFF;
  state.updates = [];
  state.inserts = [];
  state.tables = {
    organizations: [{ id: ORG, automation_settings: {} }],
    brands: [
      { organization_id: ORG, is_demo: false, sentiment_enabled: true },
      { organization_id: ORG, is_demo: false, sentiment_enabled: false },
      { organization_id: OTHER, is_demo: false, sentiment_enabled: true },
    ],
  };
});

afterEach(() => {
  vi.unstubAllEnvs();
});

const settings = (stored: Record<string, unknown> = {}) => settingsFromStored(stored);

describe('saveAutomationSettings', () => {
  it('is there for staff only', async () => {
    state.user = { email: 'someone@example.com', email_confirmed_at: '2026-01-01T00:00:00Z' };
    await expect(saveAutomationSettings(ORG, settings())).rejects.toThrow('Not found');
    expect(state.updates).toEqual([]);
  });

  it("turns sentiment off and on for this workspace's every brand", async () => {
    const off = settings({ sentiment: { enabled: false } });
    expect(await saveAutomationSettings(ORG, off)).toEqual({ ok: true });
    expect(sentiment()).toEqual([false, false, true]);
    expect(state.tables.organizations[0].automation_settings).toEqual({
      sentiment: { enabled: false, monthly_cap: null },
    });
    expect(state.inserts).toHaveLength(1);
    expect(await saveAutomationSettings(ORG, settings())).toEqual({ ok: true });
    expect(sentiment()).toEqual([true, true, true]);
  });

  it('leaves a brand set by itself alone when only another job changes', async () => {
    const capped = settings({ site_audit: { enabled: true, monthly_cap: 40 } });
    expect(await saveAutomationSettings(ORG, capped)).toEqual({ ok: true });
    expect(sentiment()).toEqual([true, false, true]);
    expect(state.tables.organizations[0].automation_settings).toEqual({
      site_audit: { enabled: true, monthly_cap: 40 },
    });
  });
});
