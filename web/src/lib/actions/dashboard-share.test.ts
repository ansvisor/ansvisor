// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { hashShareToken } from '@/lib/reports/share-link';

/**
 * Dashboard share links' actions (#3643): only an Admin or a Manager who
 * sees the dashboard and reaches its brand makes, lists or turns off a
 * link; the plan is checked first; the policy is validated; only the
 * token's hash is stored, and every write is held to the dashboard's id.
 */

const DASHBOARD = '11111111-1111-4111-8111-111111111111';
const LINK = '22222222-2222-4222-8222-222222222222';
const POLICY = { ranges: ['7d', '30d'], initial: '30d' };

let manager: boolean;
let dashboard: { id: string; brand_id: string } | null;
let brandAllowed: boolean;
let inserted: Record<string, unknown>[];
let updated: { row: Record<string, unknown>; filters: [string, unknown][] }[];
let updatedCount: number;

const logShareLink = vi.hoisted(() => vi.fn());
vi.mock('@/lib/activity-log/connections', () => ({ logShareLink }));
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: { id: 'u1' } } }) },
    from: () => {
      const chain = {
        select: () => chain,
        eq: () => chain,
        maybeSingle: async () => ({ data: dashboard, error: null }),
      };
      return chain;
    },
    rpc: async () => ({ data: brandAllowed, error: null }),
  }),
}));
vi.mock('@/lib/session-role', () => ({ isManager: async () => manager }));
const assertWritable = vi.hoisted(() => vi.fn());
vi.mock('@/lib/subscription-guard', () => ({ assertWritable }));
vi.mock('@/lib/supabase/admin', () => ({
  supabaseAdmin: {
    from: () => ({
      insert: (row: Record<string, unknown>) => {
        inserted.push(row);
        return {
          select: () => ({
            single: async () => ({
              data: { id: LINK, revoked_at: null, ...row },
              error: null,
            }),
          }),
        };
      },
      update: (row: Record<string, unknown>) => {
        const entry = { row, filters: [] as [string, unknown][] };
        updated.push(entry);
        const chain = {
          eq: (column: string, value: unknown) => {
            entry.filters.push([column, value]);
            return chain;
          },
          is: (column: string, value: unknown) => {
            entry.filters.push([column, value]);
            return chain;
          },
          select: async () => ({
            data: Array.from({ length: updatedCount }, () => ({ id: LINK })),
            error: null,
          }),
        };
        return chain;
      },
    }),
  },
}));

const { createDashboardShareLink, revokeDashboardShareLink } = await import('./dashboard-share');

beforeEach(() => {
  manager = true;
  dashboard = { id: DASHBOARD, brand_id: 'b1' };
  brandAllowed = true;
  inserted = [];
  updated = [];
  updatedCount = 1;
  assertWritable.mockClear();
});

describe('createDashboardShareLink', () => {
  it('stores the hash, the policy and the CSV choice, and shows the address once', async () => {
    const result = await createDashboardShareLink(DASHBOARD, {
      days: 30,
      policy: POLICY as never,
      allowCsv: true,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const token = result.path.split('/').pop()!;
    expect(result.path).toBe(`/share/dashboard/${token}`);
    expect(inserted).toHaveLength(1);
    expect(inserted[0]).toMatchObject({
      dashboard_id: DASHBOARD,
      token_hash: hashShareToken(token),
      date_policy: POLICY,
      allow_csv: true,
      created_by: 'u1',
    });
    expect(JSON.stringify(inserted[0])).not.toContain(token);
    expect(result.link.policy).toEqual(POLICY);
    expect(assertWritable).toHaveBeenCalledWith();
    expect(assertWritable).toHaveBeenCalledWith({ brandId: 'b1' });
  });

  it('refuses a policy that allows nothing, or opens on a range it doesn’t allow', async () => {
    for (const policy of [
      { ranges: [], initial: '30d' },
      { ranges: ['7d'], initial: '30d' },
      { ranges: ['7d', 'all'], initial: '7d' },
    ]) {
      expect(
        await createDashboardShareLink(DASHBOARD, {
          days: 30,
          policy: policy as never,
          allowCsv: false,
        }),
      ).toEqual({ ok: false, failure: 'invalid' });
    }
    expect(
      await createDashboardShareLink(DASHBOARD, {
        days: 5,
        policy: POLICY as never,
        allowCsv: false,
      }),
    ).toEqual({ ok: false, failure: 'invalid' });
    expect(inserted).toHaveLength(0);
  });

  it('is for a manager who sees the dashboard and reaches its brand only', async () => {
    const make = () =>
      createDashboardShareLink(DASHBOARD, { days: 7, policy: POLICY as never, allowCsv: false });
    manager = false;
    expect(await make()).toEqual({ ok: false, failure: 'notAllowed' });
    manager = true;
    dashboard = null;
    expect(await make()).toEqual({ ok: false, failure: 'notAllowed' });
    dashboard = { id: DASHBOARD, brand_id: 'b1' };
    brandAllowed = false;
    expect(await make()).toEqual({ ok: false, failure: 'notAllowed' });
    expect(inserted).toHaveLength(0);
  });
});

describe('revokeDashboardShareLink', () => {
  it('turns off a live link of that dashboard only', async () => {
    expect(await revokeDashboardShareLink(DASHBOARD, LINK)).toBe(true);
    expect(updated[0].filters).toEqual([
      ['id', LINK],
      ['dashboard_id', DASHBOARD],
      ['revoked_at', null],
    ]);
    updatedCount = 0;
    expect(await revokeDashboardShareLink(DASHBOARD, LINK)).toBe(false);
    expect(await revokeDashboardShareLink(DASHBOARD, 'not-a-uuid')).toBe(false);
  });
});
