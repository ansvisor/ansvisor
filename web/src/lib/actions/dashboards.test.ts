// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Custom dashboards' actions (00665): every write checks the plan first and
 * then the brand; reads and writes go through RLS as the person; a stale
 * save comes back as a conflict; only the creator changes who sees one.
 */

const BRAND = '11111111-1111-4111-8111-111111111111';
const DASH = '22222222-2222-4222-8222-222222222222';

let manager: boolean;
let brand: { id: string; organization_id: string } | null;
let dashboard: Record<string, unknown> | null;
let listed: Record<string, unknown>[] | null;
let listError: string | null;
let dashboardCount: number;
let inserted: Record<string, unknown>[];
let updates: { row: Record<string, unknown>; filters: [string, unknown][] }[];
let updatedRows: { updated_at: string }[];
let deletedRows: { id: string }[];

vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: { id: 'u1' } } }) },
    from: (table: string) => {
      if (table === 'brands') {
        const chain = {
          select: () => chain,
          eq: () => chain,
          maybeSingle: async () => ({ data: brand, error: null }),
        };
        return chain;
      }
      const chain = {
        select: (_cols?: string, opts?: { head?: boolean }) =>
          opts?.head ? { eq: async () => ({ count: dashboardCount, error: null }) } : chain,
        eq: () => chain,
        order: () => chain,
        limit: async () =>
          listError
            ? { data: null, error: { message: listError } }
            : { data: listed ?? (dashboard ? [dashboard] : []), error: null },
        maybeSingle: async () => ({ data: dashboard, error: null }),
        insert: (row: Record<string, unknown>) => {
          inserted.push(row);
          return { select: () => ({ single: async () => ({ data: { id: DASH }, error: null }) }) };
        },
        update: (row: Record<string, unknown>) => {
          const entry = { row, filters: [] as [string, unknown][] };
          updates.push(entry);
          const u = {
            eq: (column: string, value: unknown) => {
              entry.filters.push([column, value]);
              return u;
            },
            select: async () => ({ data: updatedRows, error: null }),
          };
          return u;
        },
        delete: () => {
          const d = { eq: () => d, select: async () => ({ data: deletedRows, error: null }) };
          return d;
        },
      };
      return chain;
    },
  }),
}));
vi.mock('@/lib/session-role', () => ({ isManager: async () => manager }));
const assertWritable = vi.hoisted(() => vi.fn());
vi.mock('@/lib/subscription-guard', () => ({ assertWritable }));

const {
  createDashboard,
  deleteDashboard,
  getDashboard,
  listDashboards,
  openDashboards,
  saveDashboard,
} = await import('./dashboards');

const row = (over: Record<string, unknown> = {}) => ({
  id: DASH,
  brand_id: BRAND,
  name: 'Board',
  visibility: 'team',
  filters: { range: '30d', junk: true },
  widgets: [
    { id: 'a', type: 'kpi', x: 0, y: 0, w: 4, h: 2, settings: { metric: 'visibility' } },
    { id: 'b', type: 'from-a-later-version' },
  ],
  created_by: 'u1',
  updated_at: '2026-12-23T10:00:00Z',
  ...over,
});

const draft = {
  name: 'Board',
  visibility: 'team' as const,
  filters: {},
  widgets: [],
};

beforeEach(() => {
  manager = false;
  brand = { id: BRAND, organization_id: 'o1' };
  dashboard = row();
  listed = null;
  listError = null;
  dashboardCount = 0;
  inserted = [];
  updates = [];
  updatedRows = [{ updated_at: '2026-12-23T11:00:00Z' }];
  deletedRows = [{ id: DASH }];
  assertWritable.mockReset();
});

describe('reading dashboards', () => {
  it('lists with whose each one is', async () => {
    expect(await listDashboards(BRAND)).toEqual([
      {
        id: DASH,
        name: 'Board',
        visibility: 'team',
        mine: true,
        updatedAt: '2026-12-23T10:00:00Z',
      },
    ]);
    expect(await listDashboards('nope')).toEqual([]);
  });

  it('reads one leniently and says whether the person may change it', async () => {
    const d = await getDashboard(DASH);
    expect(d?.filters).toEqual({ range: '30d' });
    expect(d?.widgets.map((w) => w.id)).toEqual(['a']);
    expect(d?.canEdit).toBe(true);

    dashboard = row({ created_by: 'u2' });
    expect((await getDashboard(DASH))?.canEdit).toBe(false);
    manager = true;
    expect((await getDashboard(DASH))?.canEdit).toBe(true);
    dashboard = row({ created_by: 'u2', visibility: 'private' });
    expect((await getDashboard(DASH))?.canEdit).toBe(false);
  });
});

describe('opening the page', () => {
  const OTHER = '33333333-3333-4333-8333-333333333333';

  it('brings the list with the dashboard asked for, else the most recent', async () => {
    listed = [row(), row({ id: OTHER, name: 'Sources', created_by: 'u2' })];
    const first = await openDashboards(BRAND);
    expect(first.list).toEqual(await listDashboards(BRAND));
    expect(first.dashboard).toEqual(await getDashboard(DASH));

    const asked = await openDashboards(BRAND, OTHER);
    expect(asked.dashboard).toMatchObject({ id: OTHER, mine: false, canEdit: false });
    // Another brand's, or one deleted since: the most recent.
    expect((await openDashboards(BRAND, 'gone')).dashboard?.id).toBe(DASH);

    listed = [];
    expect(await openDashboards(BRAND)).toEqual({ list: [], dashboard: null });
  });

  it('throws when the read fails, rather than saying there are none', async () => {
    listError = 'timeout';
    await expect(openDashboards(BRAND)).rejects.toThrow('timeout');
  });
});

describe('creating a dashboard', () => {
  it('checks the plan, then the brand, and starts private', async () => {
    const result = await createDashboard(BRAND, ' Board ', 'board');
    expect(result).toEqual({ ok: true, id: DASH });
    expect(assertWritable.mock.calls).toEqual([[], [{ brandId: BRAND }]]);
    expect(inserted[0]).toMatchObject({
      organization_id: 'o1',
      brand_id: BRAND,
      name: 'Board',
      visibility: 'private',
      created_by: 'u1',
    });
    expect((inserted[0].widgets as unknown[]).length).toBeGreaterThan(0);
  });

  it('refuses bad input, another workspace’s brand and more than the limit', async () => {
    expect(await createDashboard(BRAND, '   ')).toEqual({ ok: false, error: 'invalid' });
    expect(await createDashboard(BRAND, 'x', 'nope' as never)).toEqual({
      ok: false,
      error: 'invalid',
    });
    brand = null;
    expect(await createDashboard(BRAND, 'x')).toEqual({ ok: false, error: 'forbidden' });
    brand = { id: BRAND, organization_id: 'o1' };
    dashboardCount = 10;
    expect(await createDashboard(BRAND, 'x')).toEqual({ ok: false, error: 'limit' });
    expect(inserted).toEqual([]);
  });
});

describe('saving a dashboard', () => {
  it('saves only over the version the person opened', async () => {
    expect(await saveDashboard(DASH, draft, '2026-12-23T10:00:00Z')).toEqual({
      ok: true,
      updatedAt: '2026-12-23T11:00:00Z',
    });
    expect(updates[0].filters).toEqual([
      ['id', DASH],
      ['updated_at', '2026-12-23T10:00:00Z'],
    ]);
    expect(assertWritable.mock.calls).toEqual([[], [{ brandId: BRAND }]]);

    updatedRows = [];
    expect(await saveDashboard(DASH, draft, 'old')).toEqual({ ok: false, error: 'conflict' });
  });

  it('refuses a bad draft and someone else’s visibility change', async () => {
    expect(await saveDashboard(DASH, { ...draft, widgets: [{ type: 'x' }] as never }, 'v')).toEqual(
      { ok: false, error: 'invalid' },
    );

    dashboard = row({ created_by: 'u2' });
    manager = true;
    expect(await saveDashboard(DASH, { ...draft, visibility: 'private' }, 'v')).toEqual({
      ok: false,
      error: 'forbidden',
    });
    expect((await saveDashboard(DASH, draft, '2026-12-23T10:00:00Z')).ok).toBe(true);

    manager = false;
    expect(await saveDashboard(DASH, draft, 'v')).toEqual({ ok: false, error: 'forbidden' });
  });
});

describe('deleting a dashboard', () => {
  it('deletes the person’s own and refuses one they can’t change', async () => {
    expect(await deleteDashboard(DASH)).toEqual({ ok: true });
    dashboard = row({ created_by: 'u2' });
    expect(await deleteDashboard(DASH)).toEqual({ ok: false, error: 'forbidden' });
    dashboard = null;
    expect(await deleteDashboard(DASH)).toEqual({ ok: false, error: 'forbidden' });
  });
});
