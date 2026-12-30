import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Competitor Gaps' pages: one read of citation_gap_pages (00776) as the
 * member, over the same whole UTC days as the sites it opens from.
 */

let rpcCalls: Array<{ fn: string; args: Record<string, unknown> }> = [];
let latestRun: { started_at: string; completed_at: string } | null = null;
let rpcResponse: { data: unknown; error: { message: string } | null } = { data: null, error: null };

const TABLE_ROWS: Record<string, unknown[]> = {
  brand_domains: [{ domain: 'www.Acme.example' }],
  competitors: [{ domain: 'https://rival.example/' }],
  merged_competitors: [{ domain: 'old-rival.example' }],
};

function fakeQueryBuilder(table: string) {
  const builder = {
    select: () => builder,
    eq: () => builder,
    in: () => builder,
    not: () => builder,
    order: () => builder,
    limit: () => builder,
    then: (onFulfilled: (v: unknown) => unknown, onRejected?: (e: unknown) => unknown) => {
      const data = table === 'tracking_runs' ? (latestRun ? [latestRun] : []) : TABLE_ROWS[table];
      return Promise.resolve({ data: data ?? [], error: null }).then(onFulfilled, onRejected);
    },
  };
  return builder;
}

vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    from: (table: string) => fakeQueryBuilder(table),
    rpc: async (fn: string, args: Record<string, unknown>) => {
      rpcCalls.push({ fn, args });
      return rpcResponse;
    },
  }),
}));

import { getCitationGapPages } from './citations';

const page = (url: string, gap: number, present: number) => ({
  domain: 'youtube.com',
  url,
  title: 'A video',
  gap,
  present,
  prompts: [{ id: 'p1', text: 'best tool', gap, present }],
  prompt_count: 4,
});

beforeEach(() => {
  rpcCalls = [];
  latestRun = null;
  rpcResponse = {
    data: {
      missing: 1,
      sometimes: 0,
      present: 0,
      pages: [page('https://youtube.com/shorts/abcdefghij1', 3, 0)],
    },
    error: null,
  };
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-10-20T12:00:00Z'));
});

afterEach(() => {
  vi.useRealTimers();
});

describe('getCitationGapPages', () => {
  it('reads the sites given, for the competitor picked, over whole UTC days', async () => {
    const read = await getCitationGapPages(
      'b1',
      { datePreset: '7d' },
      ['YouTube.com', 'youtube.com'],
      'c1',
    );
    expect(rpcCalls).toHaveLength(1);
    const { fn, args } = rpcCalls[0];
    expect(fn).toBe('citation_gap_pages');
    expect(args).toMatchObject({
      p_brand_id: 'b1',
      p_domains: ['youtube.com'],
      p_brand_domains: ['acme.example'],
      p_competitor_id: 'c1',
    });
    expect(args.p_date_from).toMatch(/T00:00:00\.000Z$/);
    expect(args.p_date_to).toMatch(/T23:59:59\.999Z$/);
    // A video is linked by its watch page, whichever address was cited.
    expect(read.pages[0]).toMatchObject({
      url: 'https://www.youtube.com/watch?v=abcdefghij1',
      category: 'social',
      gapAnswers: 3,
      presentAnswers: 0,
      promptCount: 4,
    });
    expect(read.totals).toEqual({ missing: 1, sometimes: 0, present: 0 });
  });

  it('reads for any competitor, and nothing without a site', async () => {
    await getCitationGapPages('b1', { datePreset: '7d' }, ['youtube.com'], null);
    expect(rpcCalls[0].args.p_competitor_id).toBeUndefined();
    rpcCalls = [];
    expect((await getCitationGapPages('b1', { datePreset: '7d' }, [], null)).pages).toEqual([]);
    expect(rpcCalls).toEqual([]);
  });

  it('is empty for a brand the caller cannot see, and says a failed read', async () => {
    rpcResponse = { data: null, error: null };
    expect(
      (await getCitationGapPages('b1', { datePreset: '7d' }, ['youtube.com'], null)).pages,
    ).toEqual([]);
    rpcResponse = { data: null, error: { message: 'statement timeout' } };
    await expect(
      getCitationGapPages('b1', { datePreset: '7d' }, ['youtube.com'], null),
    ).rejects.toThrow('statement timeout');
  });
});
