import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Citations › Outreach list (growth plan items 13–14): one read of
 * citation_outreach (00601) as the member, over the same whole UTC days as
 * the other tabs, with the brand's and its competitors' sites (merged ones'
 * too) so the function can leave them out, and Competitor Gaps' threshold.
 */

let rpcCalls: Array<{ fn: string; args: Record<string, unknown> }> = [];
let latestRun: { started_at: string; completed_at: string } | null = null;
let rpcResponse: { data: unknown; error: { message: string } | null } = { data: [], error: null };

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

import { getCitationOutreach } from './citations';

const ROW = {
  domain: 'reviews.example',
  answers: 4,
  last_seen: '2026-10-19T08:00:00+00:00',
  competitors: ['Rival'],
  pages: [
    { url: 'https://reviews.example/best-tools', title: 'Best tools', answers: 3 },
    { url: 'https://reviews.example/compare', title: null, answers: 1 },
    { title: 'no url, dropped' },
  ],
  page_count: 2,
  prompts: [
    { id: 'p1', text: 'best tool for teams', answers: 3 },
    { id: 'p2', text: 'tool alternatives', answers: 1 },
  ],
  prompt_count: 2,
  total_domains: 37,
};

beforeEach(() => {
  rpcCalls = [];
  latestRun = null;
  rpcResponse = { data: [ROW], error: null };
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-10-20T12:00:00Z'));
});

afterEach(() => {
  vi.useRealTimers();
});

describe('getCitationOutreach', () => {
  it('reads citation_outreach once, over whole UTC days, with both site lists', async () => {
    await getCitationOutreach('b1', { datePreset: '30d' });

    expect(rpcCalls.map((c) => c.fn)).toEqual(['citation_outreach']);
    expect(rpcCalls[0].args).toEqual({
      p_brand_id: 'b1',
      p_day_from: '2026-09-21',
      p_day_to: '2026-10-20',
      p_models: undefined,
      p_regions: undefined,
      p_topic_ids: undefined,
      p_prompt_ids: undefined,
      p_brand_domains: ['acme.example'],
      p_competitor_domains: ['rival.example', 'old-rival.example'],
      p_min_answers: 2,
      p_limit: 200,
    });
  });

  it('passes the filters as the other tabs do', async () => {
    await getCitationOutreach('b1', {
      datePreset: '7d',
      platforms: ['gpt-5-3-mini,gpt-5-5'],
      regions: ['US'],
      topicIds: ['t1'],
    });

    expect(rpcCalls[0].args).toMatchObject({
      p_day_from: '2026-10-14',
      p_day_to: '2026-10-20',
      p_models: ['gpt-5-3-mini', 'gpt-5-5'],
      p_regions: ['US'],
      p_topic_ids: ['t1'],
    });
  });

  it("reads 24h as the latest completed run's days", async () => {
    latestRun = { started_at: '2026-10-19T23:30:00Z', completed_at: '2026-10-20T01:10:00Z' };
    await getCitationOutreach('b1', { datePreset: '24h' });

    expect(rpcCalls[0].args).toMatchObject({ p_day_from: '2026-10-19', p_day_to: '2026-10-20' });
  });

  it("reads a single prompt over the days the filter's range covers", async () => {
    await getCitationOutreach('b1', { datePreset: '24h', promptIds: ['p1'] });

    expect(rpcCalls[0].args).toMatchObject({
      p_prompt_ids: ['p1'],
      p_day_from: '2026-10-19',
      p_day_to: '2026-10-20',
    });
  });

  it('reads every day for All time, and a custom range by its days', async () => {
    await getCitationOutreach('b1', { datePreset: 'all' });
    await getCitationOutreach('b1', {
      datePreset: 'custom',
      dateFrom: '2026-10-01',
      dateTo: '2026-10-05',
    });

    expect(rpcCalls[0].args).toMatchObject({ p_day_from: undefined, p_day_to: undefined });
    expect(rpcCalls[1].args).toMatchObject({ p_day_from: '2026-10-01', p_day_to: '2026-10-05' });
  });

  it('maps the rows, with each site’s source type and the total', async () => {
    const outreach = await getCitationOutreach('b1', { datePreset: '30d' });

    expect(outreach.total).toBe(37);
    expect(outreach.rows).toEqual([
      {
        domain: 'reviews.example',
        category: expect.any(String),
        answers: 4,
        lastSeen: '2026-10-19T08:00:00+00:00',
        competitors: ['Rival'],
        pages: [
          { url: 'https://reviews.example/best-tools', title: 'Best tools', answers: 3 },
          { url: 'https://reviews.example/compare', title: '', answers: 1 },
        ],
        pageCount: 2,
        prompts: [
          { id: 'p1', text: 'best tool for teams', answers: 3 },
          { id: 'p2', text: 'tool alternatives', answers: 1 },
        ],
        promptCount: 2,
      },
    ]);
    expect(['you', 'competitor']).not.toContain(outreach.rows[0].category);
  });

  it('answers an empty list with a zero total', async () => {
    rpcResponse = { data: [], error: null };
    expect(await getCitationOutreach('b1', { datePreset: '30d' })).toEqual({ rows: [], total: 0 });
  });

  it('throws when the read fails, so the tab shows its error with Retry', async () => {
    rpcResponse = { data: null, error: { message: 'canceling statement due to timeout' } };
    await expect(getCitationOutreach('b1', { datePreset: '30d' })).rejects.toThrow(
      'canceling statement due to timeout',
    );
  });
});
