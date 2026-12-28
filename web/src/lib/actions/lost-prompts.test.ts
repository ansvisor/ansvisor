import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Lost's reads: the list through visibility_lost_period (the week through
 * visibility_lost_prompts on a database before it), and a row's two answers
 * under row-level security, each query kept to the brand, the prompt, the
 * engine and its window.
 */

type Row = Record<string, unknown> | null;
type RpcAnswer = { data: unknown; error: { code?: string; message: string } | null };
let rpc: RpcAnswer;
/** A function's own answer, else `rpc`. */
let rpcBy: Record<string, RpcAnswer>;
let answerRows: { before: Row; now: Row };
let queries: [string, ...unknown[]][][];
let rpcCalls: unknown[][];

vi.mock('@/lib/supabase/server', () => ({
  createClient: vi.fn(async () => ({
    rpc: (...args: unknown[]) => (
      rpcCalls.push(args),
      Promise.resolve(rpcBy[args[0] as string] ?? rpc)
    ),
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

const { getLostAnswers, getLostPrompts, getPromptMoves, getRivalLeads } =
  await import('./lost-prompts');

const PROMPT = '11111111-1111-4111-8111-111111111111';

beforeEach(() => {
  rpc = { data: { complete: true, as_of: '2026-12-08', cells: [] }, error: null };
  rpcBy = {};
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
  it('reads the period with the country and topic, the week and none when not set', async () => {
    expect(
      (await getLostPrompts('b1', { region: 'de', topicId: 't1', period: 'month' }))?.asOf,
    ).toBe('2026-12-08');
    await getLostPrompts('b1');
    await getLostPrompts('b1', { period: 'day' });
    expect(rpcCalls).toEqual([
      [
        'visibility_lost_period',
        { p_brand_id: 'b1', p_region: 'de', p_topic_id: 't1', p_period: 'month' },
      ],
      [
        'visibility_lost_period',
        { p_brand_id: 'b1', p_region: undefined, p_topic_id: undefined, p_period: 'week' },
      ],
      [
        'visibility_lost_period',
        { p_brand_id: 'b1', p_region: undefined, p_topic_id: undefined, p_period: 'day' },
      ],
    ]);
  });

  it('sends only a period it knows', async () => {
    await getLostPrompts('b1', { period: 'year' as never });
    expect(rpcCalls[0][1]).toMatchObject({ p_period: 'week' });
  });

  it('reads the week from a database before 00598', async () => {
    rpcBy = {
      visibility_lost_period: { data: null, error: { code: 'PGRST202', message: 'not found' } },
    };
    const data = await getLostPrompts('b1', { region: 'de', period: 'month' });
    expect(data).toMatchObject({ period: 'week', days: 7, asOf: '2026-12-08' });
    expect(rpcCalls.map(([name]) => name)).toEqual([
      'visibility_lost_period',
      'visibility_lost_prompts',
    ]);
    expect(rpcCalls[1][1]).toEqual({ p_brand_id: 'b1', p_region: 'de', p_topic_id: undefined });
  });

  it('is null before either function exists, and throws on any other failure', async () => {
    rpc = { data: null, error: { code: 'PGRST202', message: 'not found' } };
    expect(await getLostPrompts('b1')).toBeNull();
    rpc = { data: null, error: { code: '57014', message: 'timeout' } };
    await expect(getLostPrompts('b1')).rejects.toThrow('timeout');
  });
});

describe('getPromptMoves', () => {
  it('reads the lost and the won prompts for the period and country', async () => {
    rpcBy = {
      visibility_lost_period: {
        data: {
          as_of: '2026-12-08',
          cells: [
            { prompt_id: 'p1', platform: 'chatgpt', kind: 'gone', before: {}, now: {} },
            { prompt_id: 'p1', platform: 'gemini', kind: 'dropped', before: {}, now: {} },
          ],
        },
        error: null,
      },
      visibility_won_period: {
        data: { cells: [{ prompt_id: 'p2', platform: 'chatgpt', kind: 'new' }] },
        error: null,
      },
    };
    expect(await getPromptMoves('b1', { period: 'day', region: 'de' })).toEqual({
      period: 'day',
      lost: ['p1'],
      won: ['p2'],
      wonUnavailable: false,
      lostOn: { p1: ['chatgpt', 'gemini'] },
      wonOn: { p2: ['chatgpt'] },
      comparable: true,
    });
    expect(rpcCalls).toContainEqual([
      'visibility_won_period',
      { p_brand_id: 'b1', p_period: 'day', p_region: 'de' },
    ]);
    expect(rpcCalls).toContainEqual([
      'visibility_lost_period',
      { p_brand_id: 'b1', p_period: 'day', p_region: 'de', p_topic_id: undefined },
    ]);
  });

  it('keeps a list empty when its read fails', async () => {
    rpc = { data: null, error: { code: 'PGRST202', message: 'missing' } };
    rpcBy = {
      visibility_lost_period: {
        data: { as_of: null, cells: [{ prompt_id: 'p1', platform: 'chatgpt', kind: 'gone' }] },
        error: null,
      },
    };
    expect(await getPromptMoves('b1', { period: 'week' })).toEqual({
      period: 'week',
      lost: ['p1'],
      won: [],
      wonUnavailable: false,
      lostOn: { p1: ['chatgpt'] },
      wonOn: {},
      comparable: false,
    });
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

  it('reads a day’s answers on that day and the one before, 30 days’ over theirs', async () => {
    const bounds = () =>
      queries
        .filter((q) => q[0][1] === 'prompt_results')
        .map((q) => q.filter(([m]) => m === 'gte' || m === 'lte').map(([, , v]) => v));
    await getLostAnswers('b1', { ...ref, days: 1 });
    expect(bounds()).toEqual([
      ['2026-12-07T00:00:00Z', '2026-12-07T23:59:59.999Z'],
      ['2026-12-08T00:00:00Z', '2026-12-08T23:59:59.999Z'],
    ]);
    queries = [];
    await getLostAnswers('b1', { ...ref, days: 30 });
    expect(bounds()).toEqual([
      ['2026-10-10T00:00:00Z', '2026-11-08T23:59:59.999Z'],
      ['2026-11-09T00:00:00Z', '2026-12-08T23:59:59.999Z'],
    ]);
  });

  it('is null for a reference it can’t trust, and reads nothing', async () => {
    for (const bad of [
      { ...ref, promptId: 'p1' },
      { ...ref, platform: 'ChatGPT web; drop' },
      { ...ref, asOf: 'yesterday' },
      { ...ref, asOf: '2026-13-45' },
      { ...ref, days: 14 },
      { ...ref, days: 0 },
    ]) {
      expect(await getLostAnswers('b1', bad)).toBeNull();
    }
    expect(queries).toEqual([]);
  });

  it('shows no answer for a window without one', async () => {
    answerRows = { before: null, now: null };
    expect(await getLostAnswers('b1', ref)).toMatchObject({ before: null, now: null });
  });
});

describe('getRivalLeads', () => {
  const window = {
    from: '2026-12-22T21:00:00.000Z',
    to: '2026-12-29T09:00:00.000Z',
    platform: 'gemini',
  };

  it('asks for the UTC days of the window, on the platform picked', async () => {
    rpcBy.rival_leads_daily = {
      data: [{ id: 'c1', name: 'Northbound', prompt_ids: ['p1'] }],
      error: null,
    };
    expect(await getRivalLeads('b1', window)).toEqual([
      { id: 'c1', name: 'Northbound', promptIds: ['p1'] },
    ]);
    expect(rpcCalls).toEqual([
      [
        'rival_leads_daily',
        {
          p_brand_id: 'b1',
          p_day_from: '2026-12-22',
          p_day_to: '2026-12-29',
          p_region: undefined,
          p_platform: 'gemini',
        },
      ],
    ]);
  });

  it('is null on a database before the function, and throws on another error', async () => {
    rpcBy.rival_leads_daily = { data: null, error: { code: 'PGRST202', message: 'missing' } };
    expect(await getRivalLeads('b1', window)).toBeNull();
    rpcBy.rival_leads_daily = { data: null, error: { message: 'timeout' } };
    await expect(getRivalLeads('b1', window)).rejects.toThrow('timeout');
  });
});
