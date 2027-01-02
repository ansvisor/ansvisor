import { beforeEach, describe, expect, it, vi } from 'vitest';

const BRAND = '11111111-1111-4111-8111-111111111111';
const OTHER = '22222222-2222-4222-8222-222222222222';

const db = vi.hoisted(() => ({
  role: 'admin',
  brands: [] as Record<string, unknown>[],
  rows: [] as Record<string, unknown>[],
  writable: vi.fn(),
  rpc: vi.fn(),
}));

/** A small table: filters as they are chained, and the change waiting on them. */
function table(name: string) {
  const filters: ((row: Record<string, unknown>) => boolean)[] = [];
  let change: Record<string, unknown> | null = null;
  const source = () =>
    name === 'brand_creators'
      ? db.rows
      : name === 'brands'
        ? db.brands
        : name === 'profiles'
          ? [{ id: 'u1', role: db.role, organization_id: 'org-1' }]
          : [];
  const run = () => {
    const hit = source().filter((row) => filters.every((f) => f(row)));
    if (change) hit.forEach((row) => Object.assign(row, change));
    return { data: hit, error: null };
  };
  const chain: Record<string, unknown> = {
    eq: (k: string, v: unknown) => (filters.push((row) => row[k] === v), chain),
    in: (k: string, v: unknown[]) => (filters.push((row) => v.includes(row[k])), chain),
    update: (v: Record<string, unknown>) => ((change = v), chain),
    upsert: async (v: Record<string, unknown>) => {
      const old = source().find(
        (row) => row.brand_id === v.brand_id && row.creator_key === v.creator_key,
      );
      if (old) Object.assign(old, v);
      else source().push({ stage: 'following', note: '', joined_to: null, live_on: null, ...v });
      return { error: null };
    },
    maybeSingle: async () => ({ data: run().data[0] ?? null, error: null }),
    single: async () => ({ data: run().data[0] ?? null, error: null }),
    then: (ok: (v: unknown) => unknown) => Promise.resolve(run()).then(ok),
  };
  for (const same of ['select', 'order', 'limit', 'is', 'not', 'or', 'gte', 'lte'])
    chain[same] = () => chain;
  return chain;
}

vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: { id: 'u1' } } }) },
    from: table,
    rpc: db.rpc,
  }),
}));
vi.mock('@/lib/subscription-guard', () => ({ assertWritable: db.writable }));
vi.mock('@/lib/creators/youtube-channels', () => ({
  videoChannels: async () => ({ videos: new Map(), waiting: 0 }),
}));

const cached = vi.hoisted(() => vi.fn());
vi.mock('@/lib/visibility-cache', () => ({ cachedVisibilityRead: cached }));

const { getCreators, joinCreator, setCreatorFollowed, updateCreator } = await import('./creators');

const jane = { key: 'x:jane', label: 'Jane', url: 'https://x.com/jane' };
const forum = {
  key: 'reddit:r/coffee',
  label: 'r/coffee',
  url: 'https://www.reddit.com/r/coffee/',
};

beforeEach(() => {
  db.role = 'admin';
  db.brands = [{ id: BRAND, organization_id: 'org-1', is_demo: false }];
  db.rows = [];
  db.writable.mockReset().mockResolvedValue(undefined);
});

describe('opening the page', () => {
  it('keeps the two slow counts, and counts anew once the people change', async () => {
    cached.mockImplementation(({ compute }) => compute());
    const url = (id: number, name: string) => ({
      id,
      url: `https://x.com/${name}/status/10${id}`,
      title: null,
      answers: 4,
      previous: 0,
      week: 1,
      week_before: 1,
      ranked: 4,
      models: ['chatgpt'],
    });
    const open = async (rows: unknown[]) => {
      cached.mockClear();
      db.rpc.mockImplementation(async (name: string) => ({
        data:
          name === 'citation_creator_urls'
            ? rows
            : { 'x:@jane': { answers: 4, named: 1, prompts: 2, models: [], rivals: {} } },
        error: null,
      }));
      const page = await getCreators(BRAND);
      const reads = cached.mock.calls.map(([options]) => options);
      expect(reads.map((r) => [r.read, r.brandId])).toEqual([
        ['creatorUrls', BRAND],
        ['creatorStats', BRAND],
      ]);
      // Nobody yet may be a brand whose first answers are on their way.
      expect(reads[0].storable([])).toBe(false);
      return { page, key: JSON.stringify(reads[1].key) };
    };
    const one = await open([url(1, 'jane')]);
    expect(one.page.creators).toMatchObject([{ key: 'x:@jane', answers: 4, named: 1 }]);
    const two = await open([url(1, 'jane'), url(2, 'joe')]);
    expect(two.key).not.toBe(one.key);
  });
});

describe('following a creator', () => {
  it('keeps the stage and the note when they are followed again', async () => {
    await setCreatorFollowed({ brandId: BRAND, account: jane, followed: true });
    await updateCreator({
      brandId: BRAND,
      key: jane.key,
      change: { stage: 'replied', note: 'hi' },
    });
    await setCreatorFollowed({ brandId: BRAND, account: jane, followed: false });
    expect(db.rows[0]).toMatchObject({ followed: false, stage: 'replied', note: 'hi' });
    await setCreatorFollowed({ brandId: BRAND, account: jane, followed: true });
    expect(db.rows).toHaveLength(1);
    expect(db.rows[0]).toMatchObject({ followed: true, stage: 'replied', note: 'hi' });
  });

  it('asks for an active plan, and for an Admin or a Manager', async () => {
    db.role = 'analyst';
    await expect(
      setCreatorFollowed({ brandId: BRAND, account: jane, followed: true }),
    ).rejects.toThrow();
    db.role = 'manager';
    db.writable.mockRejectedValue(new Error('read only'));
    await expect(
      setCreatorFollowed({ brandId: BRAND, account: jane, followed: true }),
    ).rejects.toThrow('read only');
    expect(db.rows).toEqual([]);
  });

  it('writes nothing for the demo brand or a brand the person can’t see', async () => {
    db.brands[0].is_demo = true;
    await expect(
      setCreatorFollowed({ brandId: BRAND, account: jane, followed: true }),
    ).rejects.toThrow();
    await expect(
      setCreatorFollowed({ brandId: OTHER, account: jane, followed: true }),
    ).rejects.toThrow();
    expect(db.rows).toEqual([]);
  });

  it('refuses an account that isn’t one, and a link to somewhere else', async () => {
    for (const account of [
      { ...jane, key: 'nowhere:jane' },
      { ...jane, url: 'https://evil.example/jane' },
      { ...jane, url: 'javascript:alert(1)' },
    ]) {
      await expect(
        setCreatorFollowed({ brandId: BRAND, account, followed: true }),
      ).rejects.toThrow();
    }
    expect(db.rows).toEqual([]);
  });
});

describe('the stage', () => {
  it('sets today as the publish day when they go live', async () => {
    await setCreatorFollowed({ brandId: BRAND, account: jane, followed: true });
    await updateCreator({ brandId: BRAND, key: jane.key, change: { stage: 'live' } });
    expect(db.rows[0]).toMatchObject({
      stage: 'live',
      live_on: new Date().toISOString().slice(0, 10),
    });
  });

  it('has only two stages for a community', async () => {
    await setCreatorFollowed({ brandId: BRAND, account: forum, followed: true });
    await updateCreator({ brandId: BRAND, key: forum.key, change: { stage: 'contacted' } });
    await expect(
      updateCreator({ brandId: BRAND, key: forum.key, change: { stage: 'agreed' } }),
    ).rejects.toThrow();
    expect(db.rows[0].stage).toBe('contacted');
  });
});

describe('joining accounts', () => {
  it('joins one account to another of the same person, and separates it', async () => {
    const tube = { key: 'youtube:@jane', label: 'Jane', url: 'https://www.youtube.com/@jane' };
    await joinCreator({ brandId: BRAND, account: jane, to: tube.key });
    expect(db.rows.find((r) => r.creator_key === jane.key)).toMatchObject({ joined_to: tube.key });
    await joinCreator({ brandId: BRAND, account: jane, to: null });
    expect(db.rows.find((r) => r.creator_key === jane.key)).toMatchObject({ joined_to: null });
  });

  it('refuses an account joined to itself, or to a community', async () => {
    await expect(joinCreator({ brandId: BRAND, account: jane, to: jane.key })).rejects.toThrow();
    await expect(joinCreator({ brandId: BRAND, account: jane, to: forum.key })).rejects.toThrow();
  });
});
