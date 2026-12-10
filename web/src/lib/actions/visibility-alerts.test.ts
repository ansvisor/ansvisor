// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Visibility score alerts (00607): read and saved as the person, so the
 * table's policies apply. A save checks the plan first with the brand, is
 * for Admins and Managers only, on a brand of their own workspace, arms a
 * new line again and leaves an unchanged one alone.
 */

type Row = Record<string, unknown>;
const db = vi.hoisted(() => ({
  role: 'admin',
  brands: [] as Row[],
  alerts: [] as Row[],
  writes: [] as { op: string; table: string; values?: Row; filters: [string, unknown][] }[],
  guarded: [] as unknown[],
  refused: false,
}));

function query(table: string) {
  const filters: [string, unknown][] = [];
  let write: { op: string; values?: Row } | null = null;
  const matches = (row: Row) =>
    filters.every(([column, value]) =>
      Array.isArray(value) ? value.includes(row[column]) : row[column] === value,
    );
  const rows = () =>
    (table === 'brands' ? db.brands : table === 'brand_visibility_alerts' ? db.alerts : []).filter(
      matches,
    );
  const record = () => {
    if (write) db.writes.push({ op: write.op, table, values: write.values, filters: [...filters] });
  };
  const chain = {
    select: () => chain,
    eq: (column: string, value: unknown) => (filters.push([column, value]), chain),
    in: (column: string, value: unknown[]) => (filters.push([column, value]), chain),
    order: () => chain,
    upsert: (values: Row) => ((write = { op: 'upsert', values }), chain),
    delete: () => ((write = { op: 'delete' }), chain),
    single: async () => {
      record();
      return {
        data: { last_score: 31.5, checked_at: '2026-12-10T06:30:00Z', ...write?.values },
        error: null,
      };
    },
    maybeSingle: async () =>
      table === 'profiles'
        ? { data: { role: db.role, organization_id: 'org-1' }, error: null }
        : { data: rows()[0] ?? null, error: null },
    then: (resolve: (value: unknown) => void) => {
      record();
      return resolve({ data: write ? null : rows(), error: null });
    },
  };
  return chain;
}

vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: { id: 'user-1' } } }) },
    from: query,
  }),
}));
vi.mock('@/lib/subscription-guard', () => ({
  assertWritable: async (options: unknown) => {
    db.guarded.push(options);
    if (db.refused) throw new Error('subscription_inactive');
  },
}));

const { getVisibilityAlerts, saveVisibilityAlert } = await import('./visibility-alerts');

beforeEach(() => {
  db.role = 'admin';
  db.brands = [
    { id: 'b1', name: 'Acme', organization_id: 'org-1', is_demo: false, is_active: true },
    { id: 'b2', name: 'Beta', organization_id: 'org-1', is_demo: false, is_active: true },
  ];
  db.alerts = [
    {
      brand_id: 'b1',
      threshold: 40,
      alerted_at: '2026-12-09T06:30:00Z',
      last_score: 31.5,
      checked_at: '2026-12-10T06:30:00Z',
    },
  ];
  db.writes = [];
  db.guarded = [];
  db.refused = false;
});

describe('getVisibilityAlerts', () => {
  it('lists every brand with its line or none, and who may change them', async () => {
    const state = await getVisibilityAlerts();
    expect(state.canEdit).toBe(true);
    expect(state.alerts).toEqual([
      {
        brandId: 'b1',
        brandName: 'Acme',
        threshold: 40,
        alertedAt: '2026-12-09T06:30:00Z',
        lastScore: 31.5,
        checkedAt: '2026-12-10T06:30:00Z',
      },
      {
        brandId: 'b2',
        brandName: 'Beta',
        threshold: null,
        alertedAt: null,
        lastScore: null,
        checkedAt: null,
      },
    ]);
    expect(db.writes).toEqual([]);
  });

  it('lets a Member read but not change them', async () => {
    db.role = 'analyst';
    expect((await getVisibilityAlerts()).canEdit).toBe(false);
  });
});

describe('saveVisibilityAlert', () => {
  it('checks the plan with the brand first, then sets a new line armed again', async () => {
    const saved = await saveVisibilityAlert({ brandId: 'b2', threshold: 35 });
    expect(db.guarded).toEqual([{ brandId: 'b2' }]);
    expect(db.writes).toEqual([
      {
        op: 'upsert',
        table: 'brand_visibility_alerts',
        values: {
          brand_id: 'b2',
          organization_id: 'org-1',
          threshold: 35,
          alerted_at: null,
          updated_by: 'user-1',
        },
        filters: [],
      },
    ]);
    expect(saved).toMatchObject({ brandId: 'b2', threshold: 35, alertedAt: null });
  });

  it('arms a changed line again, and leaves an unchanged one alone', async () => {
    await saveVisibilityAlert({ brandId: 'b1', threshold: 40 });
    expect(db.writes).toEqual([]);

    const changed = await saveVisibilityAlert({ brandId: 'b1', threshold: 30 });
    expect(db.writes[0]).toMatchObject({
      op: 'upsert',
      values: { threshold: 30, alerted_at: null },
    });
    expect(changed.alertedAt).toBeNull();
  });

  it('removes a line with null, scoped to the workspace', async () => {
    const removed = await saveVisibilityAlert({ brandId: 'b1', threshold: null });
    expect(db.writes).toEqual([
      {
        op: 'delete',
        table: 'brand_visibility_alerts',
        filters: [
          ['brand_id', 'b1'],
          ['organization_id', 'org-1'],
        ],
      },
    ]);
    expect(removed.threshold).toBeNull();
  });

  it('refuses a line that is not a whole number from 1 to 100', async () => {
    for (const threshold of [0, 101, 12.5, -3]) {
      await expect(saveVisibilityAlert({ brandId: 'b1', threshold })).rejects.toThrow(
        'Invalid threshold',
      );
    }
    expect(db.writes).toEqual([]);
  });

  it('refuses Members, a brand outside the workspace, and a read-only workspace', async () => {
    db.role = 'analyst';
    await expect(saveVisibilityAlert({ brandId: 'b1', threshold: 30 })).rejects.toThrow(
      'Only Admins and Managers',
    );
    db.role = 'manager';
    db.brands = [{ id: 'b9', name: 'Other', organization_id: 'org-2', is_demo: false }];
    await expect(saveVisibilityAlert({ brandId: 'b9', threshold: 30 })).rejects.toThrow(
      'Brand not found',
    );
    db.refused = true;
    await expect(saveVisibilityAlert({ brandId: 'b1', threshold: 30 })).rejects.toThrow(
      'subscription_inactive',
    );
    expect(db.writes).toEqual([]);
  });
});
