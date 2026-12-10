import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * A topic action's targets (AC maturity plan, PR 1) are read as the signed-in
 * person, the action by its id within the brand and its prompts back as the
 * brand's own, so ids kept on its payload never reach another brand's rows.
 */

type Call = [string, ...unknown[]];
let queries: { table: string; calls: Call[] }[];
let rows: Record<string, unknown[]>;

vi.mock('@/lib/supabase/server', () => ({
  createClient: vi.fn(async () => ({
    from: (table: string) => {
      const query = { table, calls: [] as Call[] };
      queries.push(query);
      const chain: Record<string, unknown> = {};
      for (const method of ['select', 'eq', 'in', 'gte', 'order', 'limit', 'range']) {
        chain[method] = (...args: unknown[]) => {
          query.calls.push([method, ...args]);
          return chain;
        };
      }
      chain.then = (resolve: (value: unknown) => unknown) =>
        resolve({ data: rows[table] ?? [], error: null });
      chain.maybeSingle = async () => ({ data: rows[table]?.[0] ?? null, error: null });
      return chain;
    },
  })),
}));

const { getActionTargets } = await import('./action-targets');

const BRAND = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const ACTION = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const TOPIC = '11111111-1111-4111-8111-111111111111';
const P1 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';
const P2 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2';

const query = (table: string) => queries.find((q) => q.table === table);
const callsOf = (table: string, method: string) =>
  (query(table)?.calls ?? []).filter((call) => call[0] === method);

beforeEach(() => {
  queries = [];
  rows = {
    actions: [
      {
        payload: {
          targetEntity: 'topics',
          targets: [{ id: TOPIC, label: 'A topic' }],
          promptIds: [P2, P1],
          pages: ['https://site.example/guide'],
        },
      },
    ],
    prompts: [
      { id: P1, text: 'First prompt', topic_id: TOPIC },
      { id: P2, text: 'Second prompt', topic_id: TOPIC },
    ],
    prompt_results: [
      {
        prompt_id: P1,
        platform: 'chatgpt-web',
        created_at: new Date().toISOString(),
        mention_count: 1,
        citation_count: 0,
        citations: [],
      },
    ],
    prompt_target_urls: [{ prompt_id: P1, url: 'https://site.example/guide' }],
    topics: [{ id: TOPIC, name: 'A topic' }],
  };
});

describe('getActionTargets', () => {
  it("reads the action within the brand and its prompts as the brand's own", async () => {
    const out = await getActionTargets(BRAND, ACTION);
    expect(callsOf('actions', 'eq')).toEqual([
      ['eq', 'brand_id', BRAND],
      ['eq', 'id', ACTION],
    ]);
    expect(callsOf('prompts', 'eq')).toEqual([['eq', 'prompt_sets.brand_id', BRAND]]);
    expect(callsOf('prompts', 'in')).toEqual([['in', 'id', [P2, P1]]]);
    expect(callsOf('prompt_results', 'eq')).toEqual([['eq', 'brand_id', BRAND]]);
    expect(callsOf('topics', 'eq')).toEqual([['eq', 'brand_id', BRAND]]);
    expect(out?.topics).toHaveLength(1);
    expect(out?.topics[0]).toMatchObject({ name: 'A topic', answers: 1, seen: 1 });
    expect(out?.topics[0].pages).toEqual(['https://site.example/guide']);
    expect(out?.otherPages).toEqual([]);
  });

  it("reads its topics' prompts when it kept none", async () => {
    rows.actions = [{ payload: { targetEntity: 'topics', targets: [{ id: TOPIC, label: 'A' }] } }];
    await getActionTargets(BRAND, ACTION);
    expect(callsOf('prompts', 'in')).toEqual([['in', 'topic_id', [TOPIC]]]);
    expect(callsOf('prompts', 'limit')).toEqual([['limit', 50]]);
  });

  it("is null for an action that isn't about topics, or another brand's", async () => {
    rows.actions = [{ payload: { targetEntity: 'prompts', targets: [{ id: P1 }] } }];
    expect(await getActionTargets(BRAND, ACTION)).toBeNull();
    rows.actions = [];
    expect(await getActionTargets(BRAND, ACTION)).toBeNull();
    expect(query('prompts')).toBeUndefined();
  });

  it('is null when none of its prompts is the brand’s', async () => {
    rows.prompts = [];
    expect(await getActionTargets(BRAND, ACTION)).toBeNull();
    expect(query('prompt_results')).toBeUndefined();
  });

  it('reads nothing for ids that are not ids', async () => {
    expect(await getActionTargets('brand', ACTION)).toBeNull();
    expect(await getActionTargets(BRAND, 'action')).toBeNull();
    expect(queries).toEqual([]);
  });
});
