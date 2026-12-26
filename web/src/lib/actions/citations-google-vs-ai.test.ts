import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Citations › Google vs AI (#3481): citation_google_vs_ai (00686) read as the
 * member with the page's platform, country and topic filters, its two sides
 * put together by page and labelled; nothing to compare without Search
 * Console, before its first data or under a single-prompt filter.
 */

let rpcCalls: Array<{ fn: string; args: Record<string, unknown> }> = [];
let rpcResult: { data: unknown; error: { message: string } | null } = { data: null, error: null };

vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    from: () => {
      throw new Error('no table read expected');
    },
    rpc: (fn: string, args: Record<string, unknown>) => {
      rpcCalls.push({ fn, args });
      return Promise.resolve(rpcResult);
    },
  }),
}));

import { getCitationGoogleVsAi } from './citations';

const READ = {
  connected: true,
  dayFrom: '2026-11-25',
  dayTo: '2026-12-22',
  google: [
    {
      key: '/boots',
      page: 'https://acme.com/boots',
      clicks: 2140,
      impressions: 30000,
      position: 3.1,
    },
    {
      key: '/guide',
      page: 'https://acme.com/guide/',
      clicks: 900,
      impressions: 9000,
      position: 1.8,
    },
    { key: '/weak', page: 'https://acme.com/weak', clicks: 2, impressions: 400, position: 41 },
  ],
  cited: [
    {
      url: 'https://www.acme.com/Guide?utm_source=chatgpt.com',
      title: 'Guide',
      citations: 37,
      answers: 33,
      platforms: 5,
    },
    { url: 'https://acme.com/ratings', title: 'Ratings', citations: 22, answers: 20, platforms: 3 },
  ],
};

beforeEach(() => {
  rpcCalls = [];
  rpcResult = { data: READ, error: null };
});

describe('getCitationGoogleVsAi', () => {
  it('reads the function with the filters; the date range does not apply', async () => {
    await getCitationGoogleVsAi('b1', {
      datePreset: '7d',
      platforms: ['gpt-5'],
      regions: ['US'],
      topicIds: ['t1'],
    });
    expect(rpcCalls).toEqual([
      {
        fn: 'citation_google_vs_ai',
        args: { p_brand_id: 'b1', p_models: ['gpt-5'], p_regions: ['US'], p_topic_ids: ['t1'] },
      },
    ]);
  });

  it('lists Google only, AI only, then both, and counts weak pages without listing them', async () => {
    const res = await getCitationGoogleVsAi('b1', { datePreset: '30d' });
    expect(res.status).toBe('ok');
    expect(res.window).toEqual({ dayFrom: '2026-11-25', dayTo: '2026-12-22' });
    expect(res.pages.map((p) => [p.key, p.label])).toEqual([
      ['/boots', 'googleOnly'],
      ['/ratings', 'aiOnly'],
      ['/guide', 'both'],
    ]);
    expect(res.totals).toMatchObject({ pages: 3, neither: 1, googleOnlyClicks: 2140 });
  });

  it('says Search Console is not connected, or has sent no page data yet', async () => {
    rpcResult = {
      data: { connected: false, dayFrom: null, dayTo: null, google: [], cited: [] },
      error: null,
    };
    expect((await getCitationGoogleVsAi('b1', { datePreset: '30d' })).status).toBe('notConnected');
    rpcResult = {
      data: { connected: true, dayFrom: null, dayTo: null, google: [], cited: [] },
      error: null,
    };
    expect((await getCitationGoogleVsAi('b1', { datePreset: '30d' })).status).toBe('notSynced');
    // A brand the person can't access reads null: nothing to show.
    rpcResult = { data: null, error: null };
    expect((await getCitationGoogleVsAi('b1', { datePreset: '30d' })).pages).toEqual([]);
  });

  it('lists nothing under a single-prompt filter: the rollups carry no prompt', async () => {
    const res = await getCitationGoogleVsAi('b1', { datePreset: '30d', promptIds: ['p1'] });
    expect(res.status).toBe('promptFilter');
    expect(res.pages).toEqual([]);
  });

  it('throws a failed read', async () => {
    rpcResult = { data: null, error: { message: 'boom' } };
    await expect(getCitationGoogleVsAi('b1', { datePreset: '30d' })).rejects.toThrow('boom');
  });
});
