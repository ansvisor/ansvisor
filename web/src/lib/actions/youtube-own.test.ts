// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Citations › YouTube, "Mark as ours" (00696): read and saved as the person,
 * so the tables' policies apply. A write checks the plan first with the
 * brand (which refuses the demo brand), is for Admins and Managers only, and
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
    db.missing && table.startsWith('brand_youtube')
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

const { getYoutubeOwnMarks, setYoutubeVideoOwn, saveYoutubeChannel } =
  await import('./youtube-own');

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
    brand_youtube_channels: [{ brand_id: BRAND, channel_handle: '@acme' }],
    brand_youtube_videos: [
      { brand_id: BRAND, video_id: 'dQw4w9WgXcQ' },
      { brand_id: OTHER_BRAND, video_id: 'aaaaaaaaaaa' },
    ],
  };
});

describe('getYoutubeOwnMarks', () => {
  it("reads the brand's handle and marked videos, and whether the person may edit", async () => {
    expect(await getYoutubeOwnMarks(BRAND)).toEqual({
      handle: '@acme',
      videoIds: ['dQw4w9WgXcQ'],
      canEdit: true,
    });
    db.role = 'member';
    expect((await getYoutubeOwnMarks(BRAND)).canEdit).toBe(false);
  });

  it('reads no marks on a database without the tables', async () => {
    db.missing = true;
    expect(await getYoutubeOwnMarks(BRAND)).toEqual({ handle: null, videoIds: [], canEdit: false });
  });

  it('refuses a brand id that is not one', async () => {
    await expect(getYoutubeOwnMarks('not-a-brand')).rejects.toThrow();
  });
});

describe('setYoutubeVideoOwn', () => {
  it('marks a video after checking the plan with the brand', async () => {
    await setYoutubeVideoOwn({ brandId: BRAND, videoId: 'bbbbbbbbbbb', own: true });
    expect(db.guarded).toEqual([{ brandId: BRAND }]);
    expect(db.writes).toEqual([
      expect.objectContaining({
        op: 'upsert',
        table: 'brand_youtube_videos',
        values: {
          brand_id: BRAND,
          organization_id: 'org-1',
          video_id: 'bbbbbbbbbbb',
          created_by: 'user-1',
        },
      }),
    ]);
  });

  it("takes a mark off this brand's video only", async () => {
    await setYoutubeVideoOwn({ brandId: BRAND, videoId: 'dQw4w9WgXcQ', own: false });
    expect(db.writes).toEqual([
      expect.objectContaining({
        op: 'delete',
        table: 'brand_youtube_videos',
        filters: [
          ['brand_id', BRAND],
          ['video_id', 'dQw4w9WgXcQ'],
        ],
      }),
    ]);
  });

  it('refuses before writing: a closed plan, a non-editor, another workspace, the demo, a bad id', async () => {
    db.refused = true;
    await expect(
      setYoutubeVideoOwn({ brandId: BRAND, videoId: 'bbbbbbbbbbb', own: true }),
    ).rejects.toThrow('subscription_inactive');
    db.refused = false;
    db.role = 'member';
    await expect(
      setYoutubeVideoOwn({ brandId: BRAND, videoId: 'bbbbbbbbbbb', own: true }),
    ).rejects.toThrow('Only Admins and Managers');
    db.role = 'manager';
    await expect(
      setYoutubeVideoOwn({ brandId: OTHER_BRAND, videoId: 'bbbbbbbbbbb', own: true }),
    ).rejects.toThrow('Brand not found');
    await expect(
      setYoutubeVideoOwn({ brandId: DEMO, videoId: 'bbbbbbbbbbb', own: true }),
    ).rejects.toThrow('Brand not found');
    await expect(
      setYoutubeVideoOwn({ brandId: BRAND, videoId: 'https://youtu.be/x', own: true }),
    ).rejects.toThrow();
    expect(db.writes).toEqual([]);
  });
});

describe('saveYoutubeChannel', () => {
  it('saves the handle as stored, from a channel address', async () => {
    expect(
      await saveYoutubeChannel({
        brandId: BRAND,
        handle: 'https://www.youtube.com/@AcmeStudio/videos',
      }),
    ).toBe('@acmestudio');
    expect(db.guarded).toEqual([{ brandId: BRAND }]);
    expect(db.writes).toEqual([
      expect.objectContaining({
        op: 'upsert',
        table: 'brand_youtube_channels',
        values: {
          brand_id: BRAND,
          organization_id: 'org-1',
          channel_handle: '@acmestudio',
          updated_by: 'user-1',
        },
      }),
    ]);
  });

  it('clears the handle when empty', async () => {
    expect(await saveYoutubeChannel({ brandId: BRAND, handle: '  ' })).toBeNull();
    expect(db.writes).toEqual([
      expect.objectContaining({
        op: 'delete',
        table: 'brand_youtube_channels',
        filters: [['brand_id', BRAND]],
      }),
    ]);
  });

  it('refuses what is not a handle, and a non-editor', async () => {
    await expect(saveYoutubeChannel({ brandId: BRAND, handle: 'acme studio' })).rejects.toThrow(
      'Invalid YouTube handle',
    );
    db.role = 'member';
    await expect(saveYoutubeChannel({ brandId: BRAND, handle: '@acme' })).rejects.toThrow(
      'Only Admins and Managers',
    );
    expect(db.writes).toEqual([]);
  });
});
