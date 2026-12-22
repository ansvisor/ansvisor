import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Citations › YouTube (#3535): the cited YouTube addresses, read through the
 * URL list's own functions narrowed to YouTube's hosts, as the member, and
 * folded to their videos; and one video's prompts, from the brand's stored
 * addresses and their answers. Nothing is fetched from YouTube.
 */

let rpcCalls: Array<{ fn: string; args: Record<string, unknown> }> = [];
let latestRun: { started_at: string; completed_at: string } | null = null;
let rpcData: Record<string, unknown> = {};
let rpcErrors: Record<string, { message: string; code?: string }> = {};

function fakeQueryBuilder(table: string) {
  const builder = {
    select: () => builder,
    eq: () => builder,
    in: () => builder,
    not: () => builder,
    order: () => builder,
    limit: () => builder,
    then: (onFulfilled: (v: unknown) => unknown, onRejected?: (e: unknown) => unknown) => {
      const data =
        table === 'tracking_runs'
          ? latestRun
            ? [latestRun]
            : []
          : table === 'prompts'
            ? [{ id: 'p-topic' }]
            : [];
      return Promise.resolve({ data, error: null }).then(onFulfilled, onRejected);
    },
  };
  return builder;
}

function fakeRpc(fn: string, args: Record<string, unknown>) {
  rpcCalls.push({ fn, args });
  let range: [number, number] | null = null;
  const builder = {
    order: () => builder,
    range: (from: number, to: number) => {
      range = [from, to];
      return builder;
    },
    then: (onFulfilled: (v: unknown) => unknown, onRejected?: (e: unknown) => unknown) => {
      const error = rpcErrors[fn] ?? null;
      let data = rpcData[fn] ?? [];
      if (fn === 'citation_url_candidates') {
        data = (data as Record<string, unknown[]>)[args.p_domain as string] ?? [];
      }
      if (range && Array.isArray(data)) data = data.slice(range[0], range[1] + 1);
      return Promise.resolve(error ? { data: null, error } : { data, error: null }).then(
        onFulfilled,
        onRejected,
      );
    },
  };
  return builder;
}

vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    from: (table: string) => fakeQueryBuilder(table),
    rpc: fakeRpc,
  }),
}));

import { getCitationYoutube, getCitationYoutubePrompts } from './citations';

const ID = 'dQw4w9WgXcQ';
const OTHER = 'aaaaaaaaaaa';

beforeEach(() => {
  rpcCalls = [];
  latestRun = null;
  rpcErrors = {};
  rpcData = {
    citations_urls_daily_json: [
      {
        url: `https://www.youtube.com/watch?v=${ID}`,
        domain: 'youtube.com',
        title: 'How to pick shoes',
        total_citations: 6,
        results_citing: 5,
        models: ['gpt-5'],
        total_urls: 4,
      },
      {
        url: `https://youtu.be/${ID}`,
        domain: 'youtu.be',
        title: null,
        total_citations: 2,
        results_citing: 2,
        models: ['gemini'],
        total_urls: 4,
      },
      {
        url: `https://www.youtube.com/shorts/${OTHER}`,
        domain: 'youtube.com',
        title: 'Short',
        total_citations: 3,
        results_citing: 3,
        models: ['gpt-5'],
        total_urls: 4,
      },
      {
        url: 'https://www.youtube.com/@Acme',
        domain: 'youtube.com',
        title: 'Acme',
        total_citations: 1,
        results_citing: 1,
        models: ['gpt-5'],
        total_urls: 4,
      },
    ],
    citations_window_stats_daily: [{ results: 40, regions: [] }],
    citations_window_stats: [{ results: 12, regions: [] }],
    citations_urls_json: [],
  };
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-10-20T12:00:00Z'));
});

afterEach(() => {
  vi.useRealTimers();
});

describe('getCitationYoutube', () => {
  it("reads the URL list narrowed to YouTube's hosts, over whole UTC days", async () => {
    await getCitationYoutube('b1', { datePreset: '30d', platforms: ['gpt-5'], regions: ['US'] });

    const urls = rpcCalls.find((c) => c.fn === 'citations_urls_daily_json');
    expect(urls?.args).toEqual({
      p_brand_id: 'b1',
      p_day_from: '2026-09-21',
      p_day_to: '2026-10-20',
      p_models: ['gpt-5'],
      p_regions: ['US'],
      p_topic_ids: undefined,
      p_limit: 2000,
      p_domains: [
        'youtube.com',
        'm.youtube.com',
        'music.youtube.com',
        'youtu.be',
        'youtube-nocookie.com',
      ],
    });
    expect(rpcCalls.map((c) => c.fn).sort()).toEqual([
      'citations_urls_daily_json',
      'citations_window_stats_daily',
    ]);
  });

  it('folds the addresses to videos, with the pages apart and the totals', async () => {
    const youtube = await getCitationYoutube('b1', { datePreset: '30d' });

    expect(youtube.videos.map((v) => [v.videoId, v.citations, v.answers, v.isShort])).toEqual([
      [ID, 8, 7, false],
      [OTHER, 3, 3, true],
    ]);
    expect(youtube.videos[0]).toMatchObject({
      title: 'How to pick shoes',
      models: ['gemini', 'gpt-5'],
      url: `https://www.youtube.com/watch?v=${ID}`,
    });
    expect(youtube.pages).toEqual([
      expect.objectContaining({ url: 'https://www.youtube.com/@Acme', channel: '@acme' }),
    ]);
    expect(youtube.totals).toEqual({ citations: 12, results: 40 });
  });

  it('reads a single prompt from the raw rows', async () => {
    await getCitationYoutube('b1', { datePreset: '7d', promptIds: ['p1'] });

    const urls = rpcCalls.find((c) => c.fn === 'citations_urls_json');
    expect(urls?.args).toMatchObject({
      p_brand_id: 'b1',
      p_prompt_ids: ['p1'],
      p_limit: 2000,
      p_domains: expect.arrayContaining(['youtube.com', 'youtu.be']),
    });
    expect(rpcCalls.map((c) => c.fn)).toContain('citations_window_stats');
  });

  it('throws when a read fails', async () => {
    rpcErrors = { citations_window_stats_daily: { message: 'timeout' } };
    await expect(getCitationYoutube('b1', { datePreset: '30d' })).rejects.toThrow('timeout');
  });
});

describe('getCitationYoutubePrompts', () => {
  beforeEach(() => {
    rpcData.citation_url_candidates = {
      'youtube.com': [
        { id: 1, url: `https://www.youtube.com/watch?v=${ID}&t=3` },
        { id: 2, url: `https://www.youtube.com/shorts/${OTHER}` },
        { id: 3, url: 'https://www.youtube.com/@Acme' },
      ],
      'youtu.be': [{ id: 4, url: `https://youtu.be/${ID}` }],
      'm.youtube.com': [{ id: 5, url: `https://m.youtube.com/embed/${ID}` }],
    };
    rpcData.citation_url_occurrences = [
      { result_id: 'r1', prompt_id: 'p1', prompt_text: 'best running shoes' },
      { result_id: 'r2', prompt_id: 'p1', prompt_text: 'best running shoes' },
      { result_id: 'r3', prompt_id: 'p2', prompt_text: 'how to lace shoes' },
    ];
  });

  it("reads the answers of the video's addresses only, and groups them by prompt", async () => {
    const prompts = await getCitationYoutubePrompts('b1', ID, { datePreset: '30d' });

    const candidateDomains = rpcCalls
      .filter((c) => c.fn === 'citation_url_candidates')
      .map((c) => c.args);
    expect(candidateDomains).toHaveLength(5);
    expect(candidateDomains.every((a) => a.p_brand_id === 'b1')).toBe(true);
    const occurrences = rpcCalls.find((c) => c.fn === 'citation_url_occurrences');
    expect(occurrences?.args).toMatchObject({ p_brand_id: 'b1' });
    expect((occurrences?.args.p_url_ids as number[]).sort()).toEqual([1, 4, 5]);
    expect(prompts).toEqual([
      { promptId: 'p1', promptText: 'best running shoes', answers: 2 },
      { promptId: 'p2', promptText: 'how to lace shoes', answers: 1 },
    ]);
  });

  it('passes a topic as its prompts', async () => {
    await getCitationYoutubePrompts('b1', ID, { datePreset: 'all', topicIds: ['t1'] });

    const occurrences = rpcCalls.find((c) => c.fn === 'citation_url_occurrences');
    expect(occurrences?.args).toMatchObject({ p_prompt_ids: ['p-topic'] });
  });

  it('reads no answers for a video the brand never cited', async () => {
    const prompts = await getCitationYoutubePrompts('b1', 'zzzzzzzzzzz', { datePreset: '30d' });

    expect(prompts).toEqual([]);
    expect(rpcCalls.map((c) => c.fn)).not.toContain('citation_url_occurrences');
  });
});
