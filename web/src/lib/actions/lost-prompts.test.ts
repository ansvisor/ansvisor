import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Lost this week's reads: the list through visibility_lost_prompts, and a
 * row's two answers under row-level security, each query kept to the brand,
 * the prompt, the engine and its week.
 */

type Row = Record<string, unknown> | null;
let rpc: { data: unknown; error: { code?: string; message: string } | null };
let answerRows: { before: Row; now: Row };
let queries: [string, ...unknown[]][][];
let rpcCalls: unknown[][];

vi.mock('@/lib/supabase/server', () => ({
  createClient: vi.fn(async () => ({
    rpc: (...args: unknown[]) => (rpcCalls.push(args), Promise.resolve(rpc)),
    from: (table: string) => {
      const calls: [string, ...unknown[]][] = [['from', table]];
      queries.push(calls);
      const chain: Record<string, unknown> = {};
      for (const method of ['select', 'eq', 'gt', 'gte', 'lte', 'order', 'limit']) {
        chain[method] = (...args: unknown[]) => (calls.push([method, ...args]), chain);
      }
      chain.maybeSingle = () => {
        if (table === 'brands') {
          return Promise.resolve({
            data: { name: 'Brewline Coffee', brand_domains: [{ domain: 'brewline.example' }] },
            error: null,
          });
        }
        const named = calls.some(([m]) => m === 'gt');
        return Promise.resolve({ data: named ? answerRows.before : answerRows.now, error: null });
      };
      return chain;
    },
  })),
}));

const { getLostAnswers, getLostPrompts } = await import('./lost-prompts');

const PROMPT = '11111111-1111-4111-8111-111111111111';

beforeEach(() => {
  rpc = { data: { complete: true, as_of: '2026-12-08', cells: [] }, error: null };
  queries = [];
  rpcCalls = [];
  answerRows = {
    before: {
      id: 'r1',
      response: 'For flexibility, Brewline Coffee stands out.',
      citations: [{ url: 'https://brewline.example/a', title: 'A', startIndex: 0, endIndex: 0 }],
      created_at: '2026-12-01T09:00:00Z',
      mention_position: 2,
    },
    now: {
      id: 'r2',
      response: 'Most roundups put Northbound Roasters first.',
      citations: null,
      created_at: '2026-12-08T09:00:00Z',
      mention_position: null,
    },
  };
});

describe('getLostPrompts', () => {
  it('reads the function with the country and topic, none when not set', async () => {
    expect((await getLostPrompts('b1', { region: 'de', topicId: 't1' }))?.asOf).toBe('2026-12-08');
    await getLostPrompts('b1');
    expect(rpcCalls).toEqual([
      ['visibility_lost_prompts', { p_brand_id: 'b1', p_region: 'de', p_topic_id: 't1' }],
      ['visibility_lost_prompts', { p_brand_id: 'b1', p_region: undefined, p_topic_id: undefined }],
    ]);
  });

  it('is null before the function exists, and throws on any other failure', async () => {
    rpc = { data: null, error: { code: 'PGRST202', message: 'not found' } };
    expect(await getLostPrompts('b1')).toBeNull();
    rpc = { data: null, error: { code: '57014', message: 'timeout' } };
    await expect(getLostPrompts('b1')).rejects.toThrow('timeout');
  });
});

describe('getLostAnswers', () => {
  const ref = { promptId: PROMPT, platform: 'chatgpt-web', asOf: '2026-12-08' };

  it('reads last week’s newest answer naming the brand and this week’s newest, the brand’s own', async () => {
    const answers = await getLostAnswers('b1', {
      ...ref,
      region: 'us',
      rivalName: 'Northbound Roasters',
    });
    const [before, now] = queries.filter((q) => q[0][1] === 'prompt_results');
    const where = (q: [string, ...unknown[]][]) =>
      q.filter(([m]) => m !== 'from' && m !== 'select');
    expect(where(before)).toEqual([
      ['eq', 'brand_id', 'b1'],
      ['eq', 'prompt_id', PROMPT],
      ['eq', 'platform', 'chatgpt-web'],
      ['gte', 'created_at', '2026-11-25T00:00:00Z'],
      ['lte', 'created_at', '2026-12-01T23:59:59.999Z'],
      ['eq', 'region', 'us'],
      ['gt', 'mention_count', 0],
      ['order', 'created_at', { ascending: false }],
      ['limit', 1],
    ]);
    expect(where(now)).toEqual([
      ['eq', 'brand_id', 'b1'],
      ['eq', 'prompt_id', PROMPT],
      ['eq', 'platform', 'chatgpt-web'],
      ['gte', 'created_at', '2026-12-02T00:00:00Z'],
      ['lte', 'created_at', '2026-12-08T23:59:59.999Z'],
      ['eq', 'region', 'us'],
      ['order', 'created_at', { ascending: false }],
      ['limit', 1],
    ]);
    expect(answers).toEqual({
      brandTerms: ['Brewline Coffee', 'brewline.example'],
      before: {
        id: 'r1',
        createdAt: '2026-12-01T09:00:00Z',
        excerpt: 'For flexibility, Brewline Coffee stands out.',
        position: 2,
        citations: [{ url: 'https://brewline.example/a', title: 'A', startIndex: 0, endIndex: 0 }],
      },
      // Not named this week: the passage is cut around the competitor that took its place.
      now: {
        id: 'r2',
        createdAt: '2026-12-08T09:00:00Z',
        excerpt: 'Most roundups put Northbound Roasters first.',
        position: null,
        citations: [],
      },
    });
  });

  it('is null for a reference it can’t trust, and reads nothing', async () => {
    for (const bad of [
      { ...ref, promptId: 'p1' },
      { ...ref, platform: 'ChatGPT web; drop' },
      { ...ref, asOf: 'yesterday' },
      { ...ref, asOf: '2026-13-45' },
    ]) {
      expect(await getLostAnswers('b1', bad)).toBeNull();
    }
    expect(queries).toEqual([]);
  });

  it('shows no answer for a week without one', async () => {
    answerRows = { before: null, now: null };
    expect(await getLostAnswers('b1', ref)).toMatchObject({ before: null, now: null });
  });
});
