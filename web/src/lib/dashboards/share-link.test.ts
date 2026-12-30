// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { hashShareToken, newShareToken } from '@/lib/reports/share-link';

const cacheKeys = vi.hoisted(() => [] as string[][]);
vi.mock('next/cache', () => ({
  unstable_cache: (fn: () => unknown, key: string[]) => (cacheKeys.push(key), fn),
}));
vi.mock('@/lib/supabase/admin', () => ({ supabaseAdmin: {} }));
vi.mock('@/lib/supabase/scoped', () => ({
  withDbClient: (_db: unknown, run: () => unknown) => run(),
}));
vi.mock('@/lib/actions/citations', () => ({}));
vi.mock('@/lib/actions/mentions', () => ({}));
vi.mock('@/lib/actions/traffic', () => ({}));
const tracking = vi.hoisted(() => ({ getInsightsData: vi.fn() }));
vi.mock('@/lib/actions/tracking', () => tracking);

const { readSharedDashboard, readSharedWidgets } = await import('./share-link');

/**
 * A public dashboard link (#3643) opens its own dashboard only, while it is
 * live, and only when the dashboard's brand is still in its workspace.
 */

const NOW = new Date('2026-12-23T12:00:00Z');
const token = newShareToken();

type Rows = Record<string, Record<string, unknown> | null>;

/** A fake service client: each table answers one row, and records the filters it was asked. */
function fakeDb(rows: Rows) {
  const asked: Record<string, [string, unknown][]> = {};
  const db = {
    from: (table: string) => {
      const filters: [string, unknown][] = (asked[table] = []);
      const chain = {
        select: () => chain,
        eq: (column: string, value: unknown) => {
          filters.push([column, value]);
          return chain;
        },
        maybeSingle: async () => ({ data: rows[table] ?? null, error: null }),
      };
      return chain;
    },
  };
  return { db: db as unknown as SupabaseClient, asked };
}

const live = {
  dashboard_share_links: {
    id: 'l1',
    dashboard_id: 'd1',
    date_policy: { ranges: ['7d', '30d'], initial: '7d' },
    allow_csv: true,
    expires_at: '2027-01-01T00:00:00Z',
    revoked_at: null,
  },
  dashboards: {
    id: 'd1',
    brand_id: 'b1',
    organization_id: 'o1',
    name: 'Board',
    filters: { region: 'us', bogus: 1 },
    widgets: [{ id: 'k', type: 'kpi', x: 0, y: 0, w: 4, h: 2, settings: { metric: 'mentions' } }],
    updated_at: '2026-12-22T00:00:00Z',
  },
  brands: { id: 'b1', organization_id: 'o1' },
};

describe('readSharedDashboard', () => {
  it('opens the dashboard the token’s hash names, in its brand’s workspace', async () => {
    const { db, asked } = fakeDb(live);
    const shared = await readSharedDashboard(token, { db, now: NOW });
    expect(shared).toMatchObject({
      linkId: 'l1',
      dashboardId: 'd1',
      brandId: 'b1',
      organizationId: 'o1',
      filters: { region: 'us' },
      policy: { ranges: ['7d', '30d'], initial: '7d' },
      allowCsv: true,
    });
    expect(shared!.widgets).toHaveLength(1);
    expect(asked.dashboard_share_links).toEqual([['token_hash', hashShareToken(token)]]);
    expect(asked.dashboards).toEqual([['id', 'd1']]);
    expect(asked.brands).toEqual([
      ['id', 'b1'],
      ['organization_id', 'o1'],
    ]);
  });

  it('opens nothing for a bad, revoked, expired or orphaned link', async () => {
    expect(await readSharedDashboard('nope', { db: fakeDb(live).db, now: NOW })).toBeNull();
    const revoked = {
      ...live,
      dashboard_share_links: { ...live.dashboard_share_links, revoked_at: '2026-12-20T00:00:00Z' },
    };
    expect(await readSharedDashboard(token, { db: fakeDb(revoked).db, now: NOW })).toBeNull();
    const expired = {
      ...live,
      dashboard_share_links: { ...live.dashboard_share_links, expires_at: '2026-12-23T11:00:00Z' },
    };
    expect(await readSharedDashboard(token, { db: fakeDb(expired).db, now: NOW })).toBeNull();
    expect(
      await readSharedDashboard(token, { db: fakeDb({ ...live, brands: null }).db, now: NOW }),
    ).toBeNull();
    expect(
      await readSharedDashboard(token, { db: fakeDb({ ...live, dashboards: null }).db, now: NOW }),
    ).toBeNull();
  });
});

describe('readSharedWidgets', () => {
  it('gives the insights widgets what they draw, and nothing else of the read', async () => {
    tracking.getInsightsData.mockResolvedValue({
      summary: { totalResults: 12 },
      trend: { points: [] },
      trackedPrompts: { activeInPeriod: 3 },
      coverage: null,
      sov: { byPlatform: [] },
      competitors: { brands: [] },
      comparison: null,
      kpiSeries: [],
      platforms: [],
      trendMarkers: {
        notes: [{ id: 'n1', day: '2026-12-20', title: 'Price change', body: 'From January' }],
        actionsCompleted: [{ id: 'a1', payload: { title: 'Espresso guide' } }],
      },
    });
    const { db } = fakeDb(live);
    const shared = (await readSharedDashboard(token, { db, now: NOW }))!;
    const reads = await readSharedWidgets(shared, shared.widgets, shared.filters, NOW);

    expect(reads.k).toMatchObject({ status: 'ok', data: { summary: { totalResults: 12 } } });
    const sent = JSON.stringify(reads);
    for (const text of ['trendMarkers', 'Price change', 'From January', 'Espresso guide']) {
      expect(sent).not.toContain(text);
    }
    // Entries kept under the old key held the whole read.
    expect(cacheKeys.at(-1)![0]).toBe('shared-dashboard-2');
  });
});
