import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Citations › Social (#3647): the cited social addresses, read through the
 * URL list's own functions narrowed to the channels' domains the page sends,
 * folded to their posts; the channels' trends and shares from 00664's
 * rollup read; one post's prompts; and Reddit's communities. Nothing is
 * fetched from any social site.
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
            : table === 'competitors'
              ? [
                  { id: 'c1', name: 'Northpeak' },
                  { id: 'c2', name: ' ' },
                ]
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

import {
  getCitationRedditCommunities,
  getCitationSocial,
  getCitationSocialPrompts,
} from './citations';

const url = (u: string, domain: string, citations: number, title: string | null = null) => ({
  url: u,
  domain,
  title,
  total_citations: citations,
  results_citing: citations,
  models: ['gpt-5'],
  total_urls: 5,
});

const CHANNELS = {
  reddit: ['reddit.com', 'old.reddit.com', 'redd.it'],
  x: ['x.com', 'twitter.com'],
  other: ['pinterest.com'],
};

beforeEach(() => {
  rpcCalls = [];
  latestRun = null;
  rpcErrors = {};
  rpcData = {
    citations_urls_daily_json: [
      url('https://www.reddit.com/r/hiking/comments/abc/best/', 'reddit.com', 6, 'Best boots?'),
      url('https://old.reddit.com/r/hiking/comments/abc/', 'old.reddit.com', 2),
      url('https://redd.it/abc', 'redd.it', 1),
      url('https://x.com/acme/status/123', 'x.com', 4),
      url('https://www.reddit.com/r/hiking/', 'reddit.com', 3),
    ],
    citations_urls_json: [],
    citation_social_channels_daily: {
      days: [
        { channel: 'reddit', day: '2026-10-20', citations: 5 },
        { channel: 'reddit', day: '2026-09-21', citations: 2 },
        { channel: 'reddit', day: '2026-09-01', citations: 4 },
        { channel: 'x', day: '2026-10-19', citations: 1 },
      ],
      answers: [{ channel: 'reddit', answers: 10 }],
      brand: [{ channel: 'reddit', answers: 3 }],
      competitors: [
        { channel: 'reddit', competitor_id: 'c1', answers: 5 },
        { channel: 'reddit', competitor_id: 'gone', answers: 9 },
      ],
      community_days: [{ community: 'hiking', day: '2026-10-20', citations: 5 }],
    },
  };
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-10-20T12:00:00Z'));
});

afterEach(() => {
  vi.useRealTimers();
});

describe('getCitationSocial', () => {
  it("narrows the URL list to the channels' domains and reads the trends over 60 days", async () => {
    await getCitationSocial('b1', { datePreset: '30d', platforms: ['gpt-5'] }, CHANNELS);

    const urls = rpcCalls.find((c) => c.fn === 'citations_urls_daily_json');
    expect(urls?.args).toMatchObject({
      p_brand_id: 'b1',
      p_day_from: '2026-09-21',
      p_day_to: '2026-10-20',
      p_models: ['gpt-5'],
      p_limit: 3000,
    });
    expect((urls?.args.p_domains as string[]).sort()).toEqual(
      ['old.reddit.com', 'pinterest.com', 'redd.it', 'reddit.com', 'twitter.com', 'x.com'].sort(),
    );
    const channels = rpcCalls.find((c) => c.fn === 'citation_social_channels_daily');
    expect(channels?.args).toMatchObject({
      p_brand_id: 'b1',
      p_day_from: '2026-09-21',
      p_day_to: '2026-10-20',
      p_trend_from: '2026-08-22',
      p_trend_to: '2026-10-20',
      p_channels: CHANNELS,
      p_models: ['gpt-5'],
      p_reddit_domains: CHANNELS.reddit,
    });
  });

  it('folds posts, trends and shares, keeping known competitors only', async () => {
    const social = await getCitationSocial('b1', { datePreset: '30d' }, CHANNELS);

    expect(social.posts.map((p) => [p.channel, p.key, p.citations, p.urls.length])).toEqual([
      ['reddit', 'abc', 9, 3],
      ['x', '123', 4, 1],
    ]);
    expect(social.posts[0]).toMatchObject({ title: 'Best boots?', community: 'hiking' });
    expect(social.pages).toEqual([expect.objectContaining({ label: 'r/hiking' })]);
    expect(social.trends!.reddit).toMatchObject({ last: 7, previous: 4 });
    expect(social.trends!.reddit.days).toHaveLength(30);
    expect(social.trends!.reddit.days.at(-1)).toBe(5);
    expect(social.trends!.reddit.days[0]).toBe(2);
    expect(social.communityTrends!.hiking.last).toBe(5);
    expect(social.shares).toEqual({ reddit: { answers: 10, brand: 3, competitors: { c1: 5 } } });
    expect(social.competitors).toEqual([
      { id: 'c1', name: 'Northpeak' },
      { id: 'c2', name: 'Competitor' },
    ]);
  });

  it('drops unknown channels and anything that is not a domain', async () => {
    await getCitationSocial('b1', { datePreset: '30d' }, {
      reddit: ['Reddit.com', 'not a domain', 42],
      nope: ['example.com'],
    } as unknown as Record<string, string[]>);

    const channels = rpcCalls.find((c) => c.fn === 'citation_social_channels_daily');
    expect(channels?.args.p_channels).toEqual({ reddit: ['reddit.com'] });
  });

  it('reads nothing past the competitors when no channel is cited', async () => {
    const social = await getCitationSocial('b1', { datePreset: '30d' }, {});
    expect(social.posts).toEqual([]);
    expect(rpcCalls).toEqual([]);
  });

  it('has no shares for a single prompt, read from the raw rows', async () => {
    const social = await getCitationSocial('b1', { datePreset: '7d', promptIds: ['p1'] }, CHANNELS);
    expect(rpcCalls.map((c) => c.fn)).toContain('citations_urls_json');
    expect(social.shares).toBeNull();
    expect(social.trends).not.toBeNull();
  });

  it('lists the posts alone before 00664 is applied', async () => {
    rpcErrors = { citation_social_channels_daily: { message: 'missing', code: 'PGRST202' } };
    const social = await getCitationSocial('b1', { datePreset: '30d' }, CHANNELS);
    expect(social.posts).toHaveLength(2);
    expect(social).toMatchObject({ trends: null, shares: null, communityTrends: null });
  });

  it('throws when the channel read fails', async () => {
    rpcErrors = { citation_social_channels_daily: { message: 'timeout' } };
    await expect(getCitationSocial('b1', { datePreset: '30d' }, CHANNELS)).rejects.toThrow(
      'timeout',
    );
  });
});

describe('getCitationSocialPrompts', () => {
  beforeEach(() => {
    rpcData.citation_url_candidates = {
      'reddit.com': [
        { id: 1, url: 'https://www.reddit.com/r/hiking/comments/abc/best/' },
        { id: 2, url: 'https://www.reddit.com/r/other/comments/zzz/' },
      ],
      'redd.it': [{ id: 3, url: 'https://redd.it/abc' }],
    };
    rpcData.citation_url_occurrences = [
      {
        result_id: 'r1',
        prompt_id: 'p1',
        prompt_text: 'best boots',
        model_used: 'gpt-5',
        brand_mentioned: true,
      },
      {
        result_id: 'r1',
        prompt_id: 'p1',
        prompt_text: 'best boots',
        model_used: 'gpt-5',
        brand_mentioned: true,
      },
      {
        result_id: 'r2',
        prompt_id: 'p1',
        prompt_text: 'best boots',
        platform: 'gemini',
        model_used: null,
        brand_mentioned: false,
      },
      {
        result_id: 'r3',
        prompt_id: 'p2',
        prompt_text: 'boots vs runners',
        model_used: 'gpt-5',
        brand_mentioned: false,
      },
    ];
  });

  it("reads the answers of the post's addresses only, by prompt, one answer once", async () => {
    const prompts = await getCitationSocialPrompts(
      'b1',
      ['https://www.reddit.com/r/hiking/comments/abc/best/', 'https://redd.it/abc'],
      { datePreset: '30d' },
    );
    const domains = rpcCalls
      .filter((c) => c.fn === 'citation_url_candidates')
      .map((c) => c.args.p_domain)
      .sort();
    expect(domains).toEqual(['redd.it', 'reddit.com']);
    const occurrences = rpcCalls.find((c) => c.fn === 'citation_url_occurrences');
    expect((occurrences?.args.p_url_ids as number[]).sort()).toEqual([1, 3]);
    expect(prompts).toEqual([
      {
        promptId: 'p1',
        promptText: 'best boots',
        answers: 2,
        named: 1,
        models: ['gemini', 'gpt-5'],
      },
      { promptId: 'p2', promptText: 'boots vs runners', answers: 1, named: 0, models: ['gpt-5'] },
    ]);
  });

  it('reads nothing for addresses the brand never cited, or none at all', async () => {
    expect(
      await getCitationSocialPrompts('b1', ['https://www.reddit.com/r/x/comments/no/'], {
        datePreset: '30d',
      }),
    ).toEqual([]);
    expect(rpcCalls.map((c) => c.fn)).not.toContain('citation_url_occurrences');
    rpcCalls = [];
    expect(await getCitationSocialPrompts('b1', [], { datePreset: '30d' })).toEqual([]);
    expect(rpcCalls).toEqual([]);
  });
});

describe('getCitationRedditCommunities', () => {
  it("reads the range's answers for Reddit's domains", async () => {
    rpcData.citation_reddit_communities = [
      { community: 'hiking', answers: 9, brand: 2, competitors: { c1: '4' } },
    ];
    const rows = await getCitationRedditCommunities('b1', { datePreset: '7d', promptIds: ['p1'] }, [
      'reddit.com',
      'bad domain',
    ]);
    const call = rpcCalls.find((c) => c.fn === 'citation_reddit_communities');
    expect(call?.args).toMatchObject({
      p_brand_id: 'b1',
      p_prompt_ids: ['p1'],
      p_domains: ['reddit.com'],
    });
    expect(rows).toEqual([{ name: 'hiking', answers: 9, brand: 2, competitors: { c1: 4 } }]);
  });

  it('is null before 00664 and empty without Reddit domains', async () => {
    rpcErrors = { citation_reddit_communities: { message: 'missing', code: 'PGRST202' } };
    expect(
      await getCitationRedditCommunities('b1', { datePreset: '30d' }, ['reddit.com']),
    ).toBeNull();
    expect(await getCitationRedditCommunities('b1', { datePreset: '30d' }, [])).toEqual([]);
  });
});
