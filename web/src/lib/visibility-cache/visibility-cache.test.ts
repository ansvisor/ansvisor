import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createReadTiming, withReadTiming, type ReadTiming } from '@/lib/perf/read-timing';

/**
 * The Visibility result cache (lib/visibility-cache): entries keyed to the
 * brand's data version, read only after the caller's access check, never
 * holding a partial or oversized result, and the old path when it's off.
 */

const BRAND = 'b1';
// Noon UTC: clear of the midnight margin.
const NOW = Date.parse('2026-11-20T12:00:00.000Z');
const LONG_AGO = '2026-11-20T06:00:00.000Z';

let access: { id: string; organization_id: string } | null;
let markers: Record<string, string | null>;
let markerError: { message: string } | null;
const accessReads = vi.fn();
const markerReads = vi.fn();

/** A query builder answering maybeSingle with `answer()`; every filter returns itself. */
function builder(answer: () => { data: unknown; error: unknown }, onRead: () => void) {
  const b: Record<string, unknown> = {
    maybeSingle: async () => {
      onRead();
      return answer();
    },
  };
  for (const m of ['select', 'eq', 'not', 'order', 'limit']) b[m] = () => b;
  return b;
}

const MARKER_COLUMN: Record<string, string> = {
  prompt_results: 'created_at',
  tracking_runs: 'completed_at',
  mentions_perception_snapshots: 'computed_at',
  sentiment_overrides: 'created_at',
};

vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    from: (table: string) => {
      if (table !== 'brands') throw new Error(`unexpected user read of ${table}`);
      return builder(() => ({ data: access, error: null }), accessReads);
    },
  }),
}));
vi.mock('@/lib/supabase/admin', () => ({
  supabaseAdmin: {
    from: (table: string) =>
      builder(
        () =>
          markerError
            ? { data: null, error: markerError }
            : { data: { [MARKER_COLUMN[table]]: markers[table] ?? null }, error: null },
        markerReads,
      ),
  },
}));

// unstable_cache as Next runs it: a result is stored once its function
// resolves, and a thrown error stores nothing.
const store = new Map<string, unknown>();
const cacheCalls = vi.fn();
let storeFails = false;
vi.mock('next/cache', () => ({
  unstable_cache:
    (fn: () => Promise<unknown>, keyParts: string[], options: { tags?: string[] }) => async () => {
      cacheCalls(keyParts, options);
      if (storeFails) throw new Error('cache unavailable');
      const key = keyParts.join('|');
      if (!store.has(key)) store.set(key, await fn());
      return store.get(key);
    },
  revalidateTag: vi.fn(),
}));

const { cachedVisibilityRead, MAX_STORED_BYTES } = await import('./index');
const { resetDataVersionMemo } = await import('./version');

function read<T>(
  opts: {
    key?: unknown;
    compute?: () => Promise<T>;
    live?: () => Promise<T>;
    storable?: (v: T) => boolean;
    now?: number;
  } = {},
) {
  const timing: ReadTiming = createReadTiming();
  const promise = withReadTiming(timing, () =>
    cachedVisibilityRead<T>({
      read: 'mentionsOverview',
      brandId: BRAND,
      key: opts.key === undefined ? { days: 30 } : opts.key,
      compute: opts.compute ?? (async () => ({ total: 42 }) as T),
      live: opts.live,
      storable: opts.storable,
      now: opts.now ?? NOW,
    }),
  );
  return promise.then((value) => ({ value, timing }));
}

beforeEach(() => {
  process.env.VISIBILITY_CACHE_ENABLED = 'true';
  delete process.env.VISIBILITY_CACHE_ORGS;
  access = { id: BRAND, organization_id: 'org-1' };
  markers = {
    prompt_results: LONG_AGO,
    tracking_runs: LONG_AGO,
    mentions_perception_snapshots: null,
    sentiment_overrides: null,
  };
  markerError = null;
  storeFails = false;
  store.clear();
  resetDataVersionMemo();
  vi.clearAllMocks();
});

afterEach(() => {
  delete process.env.VISIBILITY_CACHE_ENABLED;
  delete process.env.VISIBILITY_CACHE_ORGS;
  vi.restoreAllMocks();
});

describe('cachedVisibilityRead', () => {
  it('misses once, then serves the stored result without reading', async () => {
    const compute = vi.fn(async () => ({ total: 42, rows: ['a', 'b'] }));
    const first = await read({ compute });
    const second = await read({ compute });

    expect(compute).toHaveBeenCalledTimes(1);
    expect(first.timing.cache).toMatchObject({ status: 'miss' });
    expect(first.timing.cache?.jsonBytes).toBeGreaterThan(0);
    expect(first.timing.cache?.storedBytes).toBeGreaterThan(0);
    expect(second.timing.cache).toEqual({ status: 'hit' });
    expect(second.value).toEqual(first.value);
    // Tagged by brand, so an edit can drop every entry of it.
    expect(cacheCalls.mock.calls[0][1].tags).toEqual(['visibility:b1']);
  });

  it('times each step around the read, on a miss and on a hit', async () => {
    const compute = async () => ({ total: 42 });
    expect(Object.keys((await read({ compute })).timing.sections).sort()).toEqual([
      'cacheAccess',
      'cacheLookup',
      'cacheStore',
      'cacheVersion',
    ]);
    expect(Object.keys((await read({ compute })).timing.sections).sort()).toEqual([
      'cacheAccess',
      'cacheLookup',
      'cacheVersion',
    ]);
  });

  it('misses again when the brand has a new result (the data version moved)', async () => {
    const compute = vi.fn(async () => ({ total: 42 }));
    await read({ compute });
    const keyBefore = cacheCalls.mock.calls[0][0].join('|');

    markers.prompt_results = '2026-11-20T09:00:00.000Z';
    resetDataVersionMemo();
    const after = await read({ compute });

    expect(compute).toHaveBeenCalledTimes(2);
    expect(after.timing.cache?.status).toBe('miss');
    expect(cacheCalls.mock.calls[1][0].join('|')).not.toBe(keyBefore);
  });

  it('misses again after a run stamps or a sentiment correction', async () => {
    const compute = vi.fn(async () => ({ total: 42 }));
    await read({ compute });
    for (const [table, at] of [
      ['tracking_runs', '2026-11-20T10:00:00.000Z'],
      ['sentiment_overrides', '2026-11-20T11:50:00.000Z'],
    ] as const) {
      markers[table] = at;
      resetDataVersionMemo();
      await read({ compute });
    }
    expect(compute).toHaveBeenCalledTimes(3);
  });

  it('keys only the Perception read to its snapshot', async () => {
    const compute = vi.fn(async () => ({ total: 42 }));
    const perception = (now = NOW) =>
      withReadTiming(createReadTiming(), () =>
        cachedVisibilityRead({ read: 'mentionsPerception', brandId: BRAND, key: {}, compute, now }),
      );
    await read({ compute });
    await perception();
    markers.mentions_perception_snapshots = '2026-11-20T11:00:00.000Z';
    resetDataVersionMemo();
    await read({ compute }); // still a hit
    await perception(); // a miss: the snapshot is new
    expect(compute).toHaveBeenCalledTimes(3);
  });

  it('keys each set of arguments apart', async () => {
    const compute = vi.fn(async () => ({ total: 1 }));
    await read({ compute, key: { days: 30 } });
    await read({ compute, key: { days: 7 } });
    await read({ compute, key: { days: 30 } });
    expect(compute).toHaveBeenCalledTimes(2);
  });

  it('never reads the cache for a brand the caller cannot access', async () => {
    const compute = vi.fn(async () => ({ total: 42 }));
    await read({ compute });
    expect(store.size).toBe(1);

    access = null;
    resetDataVersionMemo();
    markerReads.mockClear();
    const live = vi.fn(async () => null);
    const denied = await read({ compute, live });
    // Nothing read with the service role either.
    expect(markerReads).not.toHaveBeenCalled();

    expect(denied.value).toBeNull();
    expect(live).toHaveBeenCalledTimes(1);
    expect(cacheCalls).toHaveBeenCalledTimes(1); // only the first, allowed call
    expect(denied.timing.cache).toEqual({ status: 'skip', reason: 'access' });
  });

  it("lets a live read's own error through once, never as a cache error", async () => {
    access = null;
    const live = vi.fn(async () => {
      throw new Error('Brand not found');
    });
    await expect(read({ live })).rejects.toThrow('Brand not found');
    expect(live).toHaveBeenCalledTimes(1);
  });

  it('runs the old path, and nothing else, with the flag off', async () => {
    process.env.VISIBILITY_CACHE_ENABLED = '';
    const compute = vi.fn(async () => ({ total: 1 }));
    const live = vi.fn(async () => ({ total: 2 }));
    const off = await read({ compute, live });

    expect(off.value).toEqual({ total: 2 });
    expect(compute).not.toHaveBeenCalled();
    expect(accessReads).not.toHaveBeenCalled();
    expect(markerReads).not.toHaveBeenCalled();
    expect(cacheCalls).not.toHaveBeenCalled();
    expect(off.timing.cache).toEqual({ status: 'off' });
  });

  it('is off for a workspace outside VISIBILITY_CACHE_ORGS', async () => {
    process.env.VISIBILITY_CACHE_ORGS = 'org-2, ORG-3';
    const live = vi.fn(async () => ({ total: 2 }));
    const off = await read({ live });
    expect(off.timing.cache).toEqual({ status: 'off' });
    expect(cacheCalls).not.toHaveBeenCalled();

    process.env.VISIBILITY_CACHE_ORGS = 'org-3,org-1';
    const on = await read({ live });
    expect(on.timing.cache?.status).toBe('miss');
  });

  it('never stores a partial result (a failed section), and returns it without reading twice', async () => {
    let failed = ['trend'];
    const compute = vi.fn(async () => ({ total: 42, failedSections: failed }));
    const live = vi.fn(async () => ({ total: 0, failedSections: [] as string[] }));
    const storable = (v: { failedSections: string[] }) => v.failedSections.length === 0;

    const partial = await read({ compute, live, storable });
    expect(partial.value.failedSections).toEqual(['trend']);
    expect(partial.timing.cache).toMatchObject({ status: 'skip', reason: 'partial' });
    expect(store.size).toBe(0);
    expect(live).not.toHaveBeenCalled();

    failed = [];
    const whole = await read({ compute, live, storable });
    expect(whole.timing.cache?.status).toBe('miss');
    expect(store.size).toBe(1);
    expect(compute).toHaveBeenCalledTimes(2);
  });

  it('never stores an empty (null) result', async () => {
    const compute = vi.fn(async () => null);
    const empty = await read({ compute });
    expect(empty.value).toBeNull();
    expect(empty.timing.cache).toMatchObject({ status: 'skip', reason: 'empty' });
    expect(store.size).toBe(0);
  });

  it('skips a result too large to store, logging it once', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    // Random hex barely compresses: well over the limit gzipped.
    const { randomBytes } = await import('node:crypto');
    const big = { blob: randomBytes(MAX_STORED_BYTES).toString('hex') };
    const compute = vi.fn(async () => big);

    const first = await read({ compute });
    const second = await read({ compute });

    expect(first.value).toBe(big);
    expect(first.timing.cache).toMatchObject({ status: 'skip', reason: 'size' });
    expect(first.timing.cache?.storedBytes).toBeGreaterThan(MAX_STORED_BYTES);
    expect(store.size).toBe(0);
    expect(compute).toHaveBeenCalledTimes(2);
    expect(second.timing.cache?.reason).toBe('size');
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('stores a large but compressible result (a big Citations list) under the limit', async () => {
    const rows = Array.from({ length: 20_000 }, (_, i) => ({
      domain: `site-${i}.example.com`,
      category: i % 3 ? 'editorial' : 'reference',
      models: ['model-a', 'model-b'],
      totalCitations: i % 97,
      avgCitationsPerResult: 1.2,
      resultsCiting: i % 89,
      usagePct: 0.4,
      articleTypes: [],
    }));
    const compute = vi.fn(async () => ({ rows }));
    const first = await read({ compute });
    expect(first.timing.cache?.status).toBe('miss');
    expect(first.timing.cache!.jsonBytes!).toBeGreaterThan(2_000_000);
    expect(first.timing.cache!.storedBytes!).toBeLessThan(MAX_STORED_BYTES);
    const second = await read({ compute });
    expect(second.timing.cache?.status).toBe('hit');
    expect(second.value).toEqual({ rows });
  });

  it('reads live and stores nothing while the brand is settling after new answers', async () => {
    markers.prompt_results = new Date(NOW - 5 * 60 * 1000).toISOString();
    const compute = vi.fn(async () => ({ total: 1 }));
    const settling = await read({ compute });
    expect(settling.timing.cache).toEqual({ status: 'skip', reason: 'settling' });
    expect(cacheCalls).not.toHaveBeenCalled();

    // A run that stamped minutes ago: its rollups may still be refreshing.
    markers.prompt_results = LONG_AGO;
    markers.tracking_runs = new Date(NOW - 60 * 1000).toISOString();
    resetDataVersionMemo();
    expect((await read({ compute })).timing.cache?.reason).toBe('settling');
    expect(store.size).toBe(0);
  });

  it('reads live for a window without a stable key, and near UTC midnight', async () => {
    const noKey = await read({ key: null });
    expect(noKey.timing.cache).toEqual({ status: 'skip', reason: 'window' });
    const late = await read({ now: Date.parse('2026-11-20T23:59:30.000Z') });
    expect(late.timing.cache).toEqual({ status: 'skip', reason: 'window' });
    expect(cacheCalls).not.toHaveBeenCalled();
  });

  it('falls back to the live read when the cache or a lookup fails', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const live = vi.fn(async () => ({ total: 7 }));

    storeFails = true;
    const broken = await read({ live });
    expect(broken.value).toEqual({ total: 7 });
    expect(broken.timing.cache).toEqual({ status: 'skip', reason: 'error' });

    storeFails = false;
    markerError = { message: 'timeout' };
    resetDataVersionMemo();
    const noVersion = await read({ live });
    expect(noVersion.value).toEqual({ total: 7 });
    expect(noVersion.timing.cache).toEqual({ status: 'skip', reason: 'error' });
    expect(live).toHaveBeenCalledTimes(2);
    expect(error).toHaveBeenCalled();
  });

  it('reads the brand version once per brand for reads sent together', async () => {
    await Promise.all([read({ key: 1 }), read({ key: 2 }), read({ key: 3 })]);
    // Four markers, read once.
    expect(markerReads).toHaveBeenCalledTimes(4);
    expect(accessReads).toHaveBeenCalledTimes(3);
  });
});
