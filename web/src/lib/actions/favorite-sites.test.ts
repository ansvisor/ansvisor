// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Citations › Outreach list, the starred sites (00772): read and saved as
 * the person; a write checks the plan first, is for Admins and Managers, and
 * on a brand of their own workspace that isn't the demo.
 */

type Row = Record<string, unknown>;
const db = vi.hoisted(() => ({
  role: 'admin',
  tables: {} as Record<string, Row[]>,
  writes: [] as { op: string; table: string; values?: Row; filters?: unknown[] }[],
  guarded: [] as unknown[],
  refused: false,
  missing: false,
}));

const BRAND = '33333333-3333-3333-3333-333333333333';
const OTHER_BRAND = '44444444-4444-4444-4444-444444444444';
const DEMO = '22222222-2222-2222-2222-222222222222';

function query(table: string) {
  const filters: [string, unknown][] = [];
  const matches = (row: Row) => filters.every(([column, value]) => row[column] === value);
  const rows = () => (db.tables[table] ?? []).filter(matches);
  const missing = () =>
    db.missing && table.startsWith('brand_favorite')
      ? { code: 'PGRST205', message: 'missing' }
      : null;
  let write: { op: string; values?: Row } | null = null;
  const chain = {
    select: () => chain,
    eq: (column: string, value: unknown) => (filters.push([column, value]), chain),
    order: () => chain,
    limit: () => chain,
    upsert: (values: Row) => ((write = { op: 'upsert', values }), chain),
    delete: () => ((write = { op: 'delete' }), chain),
    maybeSingle: async () =>
      table === 'profiles'
        ? { data: { role: db.role, organization_id: 'org-1' }, error: null }
        : { data: missing() ? null : (rows()[0] ?? null), error: missing() },
    then: (resolve: (value: unknown) => void) => {
      if (write) {
        db.writes.push({ table, ...write, filters: [...filters] });
        return resolve({ error: null });
      }
      return resolve({ data: missing() ? null : rows(), error: missing() });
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

const { getFavoriteSites, setFavoriteSite } = await import('./favorite-sites');

beforeEach(() => {
  db.role = 'admin';
  db.refused = false;
  db.missing = false;
  db.writes = [];
  db.guarded = [];
  db.tables = {
    brands: [
      { id: BRAND, organization_id: 'org-1', is_demo: false },
      { id: OTHER_BRAND, organization_id: 'org-2', is_demo: false },
      { id: DEMO, organization_id: 'org-1', is_demo: true },
    ],
    brand_favorite_sites: [
      { brand_id: BRAND, domain: 'reviews.example' },
      { brand_id: OTHER_BRAND, domain: 'theirs.example' },
    ],
  };
});

describe('starred sites', () => {
  it('reads the brand’s own, and who may change them', async () => {
    await expect(getFavoriteSites(BRAND)).resolves.toEqual({
      domains: ['reviews.example'],
      canEdit: true,
    });
    db.role = 'viewer';
    await expect(getFavoriteSites(BRAND)).resolves.toMatchObject({ canEdit: false });
    db.missing = true;
    await expect(getFavoriteSites(BRAND)).resolves.toEqual({ domains: [], canEdit: false });
  });

  it('stars a site and takes the star off', async () => {
    await setFavoriteSite({ brandId: BRAND, domain: 'News.example', favorite: true });
    await setFavoriteSite({ brandId: BRAND, domain: 'news.example', favorite: false });
    expect(db.guarded).toEqual([{ brandId: BRAND }, { brandId: BRAND }]);
    expect(db.writes[0]).toMatchObject({
      op: 'upsert',
      table: 'brand_favorite_sites',
      values: {
        brand_id: BRAND,
        organization_id: 'org-1',
        domain: 'news.example',
        created_by: 'user-1',
      },
    });
    expect(db.writes[1]).toMatchObject({
      op: 'delete',
      filters: [
        ['brand_id', BRAND],
        ['domain', 'news.example'],
      ],
    });
  });

  it('refuses other roles, other workspaces, the demo, a blocked plan and an address', async () => {
    const star = (brandId: string, domain = 'news.example') =>
      setFavoriteSite({ brandId, domain, favorite: true });
    await expect(star(OTHER_BRAND)).rejects.toThrow('Brand not found');
    await expect(star(DEMO)).rejects.toThrow('Brand not found');
    await expect(star(BRAND, 'https://news.example/a')).rejects.toThrow();
    db.role = 'viewer';
    await expect(star(BRAND)).rejects.toThrow('Only Admins and Managers');
    db.role = 'admin';
    db.refused = true;
    await expect(star(BRAND)).rejects.toThrow('subscription_inactive');
    expect(db.writes).toEqual([]);
  });
});
