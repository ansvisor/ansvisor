// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * The visibility trend's notes (00800): written as the person; a write checks
 * the plan first, is for Admins and Managers, and stays on the note's own
 * brand, of their own workspace, that isn't the demo.
 */

type Row = Record<string, unknown>;
const db = vi.hoisted(() => ({
  role: 'admin',
  tables: {} as Record<string, Row[]>,
  writes: [] as { op: string; values?: Row; filters: unknown[] }[],
  guarded: [] as unknown[],
  refused: false,
}));

const BRAND = '33333333-3333-3333-3333-333333333333';
const OTHER_BRAND = '44444444-4444-4444-4444-444444444444';
const DEMO = '22222222-2222-2222-2222-222222222222';
const NOTE = '55555555-5555-5555-5555-555555555555';

function query(table: string) {
  const filters: [string, unknown][] = [];
  const rows = () =>
    (db.tables[table] ?? []).filter((row) => filters.every(([c, value]) => row[c] === value));
  let write: { op: string; values?: Row } | null = null;
  const done = () => {
    if (!write) return { data: rows()[0] ?? null, error: null };
    db.writes.push({ ...write, filters: [...filters] });
    if (write.op === 'insert') return { data: { id: NOTE, ...write.values }, error: null };
    const row = rows()[0];
    return { data: row ? { ...row, ...write.values } : null, error: null };
  };
  const chain = {
    select: () => chain,
    eq: (column: string, value: unknown) => (filters.push([column, value]), chain),
    insert: (values: Row) => ((write = { op: 'insert', values }), chain),
    update: (values: Row) => ((write = { op: 'update', values }), chain),
    delete: () => ((write = { op: 'delete' }), chain),
    maybeSingle: async () =>
      table === 'profiles'
        ? { data: { role: db.role, organization_id: 'org-1' }, error: null }
        : done(),
    then: (resolve: (value: unknown) => void) => resolve(done()),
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

const dropped = vi.hoisted(() => [] as unknown[]);
vi.mock('@/lib/visibility-cache/invalidate', () => ({
  invalidateVisibilityCache: async (brandId: unknown) => void dropped.push(brandId),
}));

const { deleteBrandNote, saveBrandNote } = await import('./brand-notes');

beforeEach(() => {
  db.role = 'admin';
  db.refused = false;
  db.writes = [];
  db.guarded = [];
  dropped.length = 0;
  db.tables = {
    brands: [
      { id: BRAND, organization_id: 'org-1', is_demo: false },
      { id: OTHER_BRAND, organization_id: 'org-2', is_demo: false },
      { id: DEMO, organization_id: 'org-1', is_demo: true },
    ],
    brand_notes: [{ id: NOTE, brand_id: BRAND, day: '2026-12-16', title: 'New site', body: '' }],
  };
});

const add = (brandId = BRAND) =>
  saveBrandNote({ brandId, day: '2026-12-16', title: ' New site ', body: 'Moved' });

describe('notes on the trend', () => {
  it('adds one as the person', async () => {
    await expect(add()).resolves.toEqual({
      id: NOTE,
      day: '2026-12-16',
      title: 'New site',
      body: 'Moved',
    });
    expect(db.guarded).toEqual([{ brandId: BRAND }]);
    // The kept insights hold the notes: read again after a write.
    expect(dropped).toEqual([BRAND]);
    expect(db.writes[0]).toMatchObject({
      op: 'insert',
      values: { brand_id: BRAND, organization_id: 'org-1', created_by: 'user-1' },
    });
  });

  it('changes and deletes one on its own brand only', async () => {
    db.role = 'manager';
    await saveBrandNote({ brandId: BRAND, id: NOTE, day: '2026-12-17', title: 'Site', body: '' });
    await deleteBrandNote({ brandId: BRAND, id: NOTE });
    const own = [
      ['id', NOTE],
      ['brand_id', BRAND],
    ];
    expect(db.writes).toEqual([
      { op: 'update', values: { day: '2026-12-17', title: 'Site', body: '' }, filters: own },
      { op: 'delete', filters: own },
    ]);
    expect(dropped).toEqual([BRAND, BRAND]);
    // A note that isn't the brand's.
    db.tables.brand_notes = [];
    await expect(
      saveBrandNote({ brandId: BRAND, id: NOTE, day: '2026-12-17', title: 'Site' }),
    ).rejects.toThrow('Note not found');
  });

  it('refuses other roles, other workspaces, the demo and a blocked plan', async () => {
    await expect(add(OTHER_BRAND)).rejects.toThrow('Brand not found');
    await expect(add(DEMO)).rejects.toThrow('Brand not found');
    await expect(deleteBrandNote({ brandId: DEMO, id: NOTE })).rejects.toThrow('Brand not found');
    for (const role of ['analyst', 'viewer']) {
      db.role = role;
      await expect(add()).rejects.toThrow('Only Admins and Managers');
      await expect(deleteBrandNote({ brandId: BRAND, id: NOTE })).rejects.toThrow(
        'Only Admins and Managers',
      );
    }
    db.role = 'admin';
    db.refused = true;
    await expect(add()).rejects.toThrow('subscription_inactive');
    expect(db.writes).toEqual([]);
    expect(dropped).toEqual([]);
  });
});
