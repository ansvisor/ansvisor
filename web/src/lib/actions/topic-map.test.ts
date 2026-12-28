import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Topics › Map (#3476): one read over the person's own client, so the row
 * rules keep it to their organization, and nothing that writes or calls a model.
 */

let rpcCalls: Array<{ fn: string; args: Record<string, unknown> }> = [];
let brandVisible = true;
let promptFilters: Array<[string, ...unknown[]]> = [];

const TABLE_ROWS: Record<string, unknown[]> = {
  prompt_sets: [{ id: 'set1' }],
  prompts: [
    { id: 'p1', text: 'best crm for startups', topic_id: 't1' },
    { id: 'p2', text: 'cheap crm', topic_id: 't1' },
    { id: 'p3', text: 'crm with email', topic_id: 't2' },
  ],
  brand_domains: [{ domain: 'www.Acme.example' }],
  competitors: [{ domain: 'https://rival.example/' }],
  merged_competitors: [],
};

function fakeQueryBuilder(table: string) {
  const builder = {
    select: () => builder,
    eq: (...args: unknown[]) => {
      if (table === 'prompts') promptFilters.push(['eq', ...args]);
      return builder;
    },
    in: () => builder,
    not: (...args: unknown[]) => {
      if (table === 'prompts') promptFilters.push(['not', ...args]);
      return builder;
    },
    order: () => builder,
    range: () => builder,
    maybeSingle: async () => ({ data: brandVisible ? { id: 'b1' } : null, error: null }),
    then: (onFulfilled: (v: unknown) => unknown, onRejected?: (e: unknown) => unknown) =>
      Promise.resolve({ data: TABLE_ROWS[table] ?? [], error: null }).then(onFulfilled, onRejected),
  };
  return builder;
}

vi.mock('@/lib/supabase/scoped', () => ({
  dbClient: async () => ({
    from: (table: string) => fakeQueryBuilder(table),
    rpc: async (fn: string, args: Record<string, unknown>) => {
      rpcCalls.push({ fn, args });
      if (fn === 'citations_domains_daily_json') {
        return {
          data: [
            { domain: 'acme.example', total_citations: 20 },
            { domain: 'help.acme.example', total_citations: '2' },
            { domain: 'rival.example', total_citations: 7 },
          ],
          error: null,
        };
      }
      return {
        data: [
          { topic_id: 't1', domain: 'acme.example', citations: '12' },
          { topic_id: 't1', domain: 'rival.example', citations: 7 },
          { topic_id: 't2', domain: 'forum.example', citations: 3 },
        ],
        error: null,
      };
    },
  }),
}));

const getTopicsOverview = vi.fn();
vi.mock('@/lib/actions/topic', () => ({
  getTopicsOverview: (...args: unknown[]) => getTopicsOverview(...args),
}));
const getPromptVisibilitySummaries = vi.fn();
vi.mock('@/lib/actions/tracking', () => ({
  getPromptVisibilitySummaries: (...args: unknown[]) => getPromptVisibilitySummaries(...args),
}));

import { getTopicMap } from './topic-map';

const overviewRow = (id: string, name: string, mentions: number, citations: number) => ({
  id,
  name,
  promptCount: 2,
  visibilityRate: 40,
  totalMentions: mentions,
  totalCitations: citations,
});

beforeEach(() => {
  rpcCalls = [];
  promptFilters = [];
  brandVisible = true;
  getTopicsOverview.mockReset().mockResolvedValue({
    topics: [overviewRow('t2', 'Email', 4, 3), overviewRow('t1', 'CRM', 9, 19)],
    unassignedPromptCount: 0,
    trendDays: [],
  });
  getPromptVisibilitySummaries.mockReset().mockResolvedValue({
    p1: { totalMentions: 5 },
    p3: { totalMentions: 2 },
  });
});

describe('getTopicMap', () => {
  const window = { from: '2026-11-22T10:00:00.000Z', to: '2026-12-22T10:00:00.000Z' };

  it("reads each topic's top sites over the period's whole UTC days", async () => {
    await getTopicMap('b1', window);
    expect(rpcCalls).toEqual([
      {
        fn: 'topic_map_domains',
        args: {
          p_brand_id: 'b1',
          p_day_from: '2026-11-22',
          p_day_to: '2026-12-22',
          p_per_topic: 50,
        },
      },
      {
        fn: 'citations_domains_daily_json',
        args: { p_brand_id: 'b1', p_day_from: '2026-11-22', p_day_to: '2026-12-22' },
      },
    ]);
    expect(getTopicsOverview).toHaveBeenCalledWith('b1', window);
    expect(getPromptVisibilitySummaries).toHaveBeenCalledWith('b1', window);
    // Only the brand's active prompts with a topic.
    expect(promptFilters).toContainEqual(['eq', 'is_active', true]);
    expect(promptFilters).toContainEqual(['not', 'topic_id', 'is', null]);
  });

  it('shapes topics, prompts and classified sites for the map', async () => {
    const map = await getTopicMap('b1', window);
    expect(map.topics.map((t) => [t.id, t.mentions, t.citations])).toEqual([
      ['t1', 9, 19],
      ['t2', 4, 3],
    ]);
    expect(map.totalTopics).toBe(2);
    expect(map.prompts.map((p) => [p.id, p.mentions])).toEqual([
      ['p1', 5],
      ['p2', 0],
      ['p3', 2],
    ]);
    expect(map.links).toContainEqual({ topicId: 't1', domain: 'acme.example', citations: 12 });
    // As Citations counts them, the brand's subdomain in its site.
    expect(map.siteTotals['acme.example']).toEqual({ citations: 22, topics: 2 });
    expect(map.siteKinds).toEqual({
      'acme.example': 'you',
      'rival.example': 'competitor',
      'forum.example': 'other',
    });
  });

  it("reads as empty for a brand the person can't see", async () => {
    brandVisible = false;
    const map = await getTopicMap('someone-elses-brand', window);
    expect(map).toEqual({
      topics: [],
      totalTopics: 0,
      prompts: [],
      links: [],
      siteKinds: {},
      siteTotals: {},
    });
    expect(rpcCalls).toEqual([]);
    expect(getTopicsOverview).not.toHaveBeenCalled();
  });
});
