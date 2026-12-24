// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_CHANGE_ALERTS, rowFromSettings } from '@/lib/change-alerts';

/**
 * Change alerts (00691): read and saved as the person, so the table's
 * policies apply. A brand nobody saved has the defaults. A save checks the
 * plan first with the brand, is for Admins and Managers only, on a brand of
 * their own workspace, and keeps the daily check's own day.
 */

type Row = Record<string, unknown>;
const db = vi.hoisted(() => ({
  role: 'admin',
  tables: {} as Record<string, Row[]>,
  writes: [] as { op: string; table: string; values?: Row; options?: unknown }[],
  guarded: [] as unknown[],
  refused: false,
}));

function query(table: string) {
  const filters: [string, string, unknown][] = [];
  let write: { op: string; values?: Row; options?: unknown } | null = null;
  const matches = (row: Row) =>
    filters.every(([how, column, value]) =>
      how === 'gte'
        ? String(row[column]) >= String(value)
        : Array.isArray(value)
          ? value.includes(row[column])
          : row[column] === value,
    );
  const rows = () => (db.tables[table] ?? []).filter(matches);
  const chain = {
    select: () => chain,
    eq: (column: string, value: unknown) => (filters.push(['eq', column, value]), chain),
    in: (column: string, value: unknown[]) => (filters.push(['in', column, value]), chain),
    gte: (column: string, value: unknown) => (filters.push(['gte', column, value]), chain),
    order: () => chain,
    limit: () => chain,
    upsert: (values: Row, options: unknown) => ((write = { op: 'upsert', values, options }), chain),
    single: async () => {
      db.writes.push({ table, ...write! });
      return { data: { ...write?.values }, error: null };
    },
    maybeSingle: async () =>
      table === 'profiles'
        ? { data: { role: db.role, organization_id: 'org-1' }, error: null }
        : { data: rows()[0] ?? null, error: null },
    then: (resolve: (value: unknown) => void) => resolve({ data: rows(), error: null }),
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

const { getBrandChanges, getChangeAlerts, saveChangeAlerts } = await import('./change-alerts');

const today = new Date().toISOString().slice(0, 10);

beforeEach(() => {
  db.role = 'admin';
  db.tables = {
    brands: [
      { id: 'b1', name: 'Acme', organization_id: 'org-1', is_demo: false, is_active: true },
      { id: 'b2', name: 'Beta', organization_id: 'org-1', is_demo: false, is_active: true },
    ],
    brand_change_alert_settings: [
      {
        brand_id: 'b1',
        ...rowFromSettings({ ...DEFAULT_CHANGE_ALERTS, minAnswers: 50 }),
        last_checked_day: today,
      },
    ],
    brand_change_alerts: [
      { brand_id: 'b1', day: today },
      { brand_id: 'b1', day: today },
      { brand_id: 'b1', day: '2020-01-01' },
    ],
    competitors: [{ brand_id: 'b1' }, { brand_id: 'b1' }, { brand_id: 'b2' }],
  };
  db.writes = [];
  db.guarded = [];
  db.refused = false;
});

describe('getChangeAlerts', () => {
  it('lists every brand with its settings or the defaults, and the week’s changes', async () => {
    const state = await getChangeAlerts();
    expect(state.canEdit).toBe(true);
    expect(state.brands).toEqual([
      {
        brandId: 'b1',
        brandName: 'Acme',
        competitorCount: 2,
        settings: { ...DEFAULT_CHANGE_ALERTS, minAnswers: 50 },
        lastCheckedDay: today,
        recentChanges: 2,
      },
      {
        brandId: 'b2',
        brandName: 'Beta',
        competitorCount: 1,
        settings: DEFAULT_CHANGE_ALERTS,
        lastCheckedDay: null,
        recentChanges: 0,
      },
    ]);
    expect(db.writes).toEqual([]);
  });

  it('lets a Member read but not change them', async () => {
    db.role = 'analyst';
    expect((await getChangeAlerts()).canEdit).toBe(false);
  });
});

describe('saveChangeAlerts', () => {
  const settings = {
    ...DEFAULT_CHANGE_ALERTS,
    competitors: false,
    thresholds: { ...DEFAULT_CHANGE_ALERTS.thresholds, citation_share: null, visibility: 8 },
  };

  it('checks the plan with the brand first, then saves the whole row', async () => {
    const saved = await saveChangeAlerts({ brandId: 'b2', settings });
    expect(db.guarded).toEqual([{ brandId: 'b2' }]);
    expect(db.writes).toEqual([
      {
        op: 'upsert',
        table: 'brand_change_alert_settings',
        values: {
          brand_id: 'b2',
          organization_id: 'org-1',
          ...rowFromSettings(settings),
          updated_by: 'user-1',
        },
        options: { onConflict: 'brand_id' },
      },
    ]);
    // The daily check's own day is never written from here.
    expect(db.writes[0].values).not.toHaveProperty('last_checked_day');
    expect(saved).toEqual(settings);
  });

  it('refuses invalid settings', async () => {
    await expect(
      saveChangeAlerts({ brandId: 'b1', settings: { ...settings, minAnswers: 3 } }),
    ).rejects.toThrow('Invalid change alert settings');
    expect(db.writes).toEqual([]);
  });

  it('refuses Members, a brand outside the workspace, and a read-only workspace', async () => {
    db.role = 'analyst';
    await expect(saveChangeAlerts({ brandId: 'b1', settings })).rejects.toThrow(
      'Only Admins and Managers',
    );
    db.role = 'manager';
    db.tables.brands = [{ id: 'b9', name: 'Other', organization_id: 'org-2', is_demo: false }];
    await expect(saveChangeAlerts({ brandId: 'b9', settings })).rejects.toThrow('Brand not found');
    db.refused = true;
    await expect(saveChangeAlerts({ brandId: 'b1', settings })).rejects.toThrow(
      'subscription_inactive',
    );
    expect(db.writes).toEqual([]);
  });
});

describe('getBrandChanges', () => {
  const B1 = '11111111-1111-4111-8111-111111111111';
  const alert = (over: Row = {}) => ({
    id: 'x1',
    brand_id: B1,
    day: today,
    platform: 'gemini-web',
    competitor_id: null,
    metric: 'visibility',
    time_window: '3d',
    current_value: '29.8',
    baseline_value: '41.2',
    change: '-11.4',
    current_answers: 1240,
    ...over,
  });

  it("reads the brand's changes of the week with each competitor's name", async () => {
    db.tables.brand_change_alerts = [
      alert(),
      alert({ id: 'x2', competitor_id: 'c1', time_window: '7d', change: '12.1' }),
      alert({ id: 'x3', competitor_id: 'gone' }),
      alert({ id: 'x4', day: '2020-01-01' }),
    ];
    db.tables.competitors = [{ id: 'c1', brand_id: B1, name: 'Peec AI' }];
    const read = await getBrandChanges(B1);
    expect(read.ok).toBe(true);
    if (!read.ok) return;
    expect(read.alerts).toEqual([
      {
        id: 'x1',
        day: today,
        platform: 'gemini-web',
        competitorId: null,
        competitorName: null,
        metric: 'visibility',
        window: '3d',
        current: 29.8,
        baseline: 41.2,
        change: -11.4,
        currentAnswers: 1240,
      },
      expect.objectContaining({ id: 'x2', competitorName: 'Peec AI', window: '7d', change: 12.1 }),
    ]);
  });

  it('answers not ok for a bad brand id', async () => {
    expect(await getBrandChanges('not-an-id')).toEqual({ ok: false });
  });
});
