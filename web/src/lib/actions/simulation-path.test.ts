// @vitest-environment node
import { beforeEach, expect, it, vi } from 'vitest';

type Call = [string, ...unknown[]];
const db = vi.hoisted(() => ({
  tables: {} as Record<string, unknown[]>,
  reads: [] as { table: string; calls: Call[] }[],
}));
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    from: (table: string) => {
      const calls: Call[] = [];
      db.reads.push({ table, calls });
      const answer = () => {
        const next = db.tables[table]?.shift() as unknown;
        return next instanceof Error
          ? { data: null, error: { message: next.message }, count: null }
          : { data: next === undefined ? [] : next, error: null, count: 4 };
      };
      const query: unknown = new Proxy(
        {},
        {
          get: (_, key: string) =>
            key === 'then'
              ? (ok: (v: unknown) => void) => ok(answer())
              : (...args: unknown[]) => (calls.push([key, ...args]), query),
        },
      );
      return query;
    },
  }),
}));
const enabled = vi.hoisted(() => vi.fn());
vi.mock('@/lib/simulation/flag', () => ({ simulationEnabled: enabled }));
vi.mock('@/lib/citations/site-roles', () => ({ readSiteRoles: async () => new Map() }));
const { getAnswerPath } = await import('./simulation-path');

const BRAND = '22222222-2222-4222-8222-222222222222';
const PROMPT = '11111111-1111-4111-8111-111111111111';
const ASK = { region: 'TR', platforms: ['chatgpt-web'], gone: [], read: [] };
const answer = {
  platform: 'chatgpt-web',
  mention_count: 0,
  citation_count: 0,
  competitor_mentions: [],
  citations: [],
  search_queries: [{ query: 'vegan boots' }],
  follow_up_questions: ['Which last longest?'],
};
beforeEach(() => {
  enabled.mockReturnValue(true);
  db.reads = [];
  db.tables = {
    prompts: [
      { id: PROMPT, text: 'Best shoes?', topic_id: 't1', topics: { name: 'Shoes' } },
      [],
      [{ id: 'q1', text: 'which last longest', is_active: true }],
    ],
    prompt_demand: [{ paa: { questions: [{ question: 'Are they vegan?' }] } }],
    brands: [{ site_type: 'ecommerce' }],
    brand_domains: [[{ domain: 'shop.example' }]],
    prompt_results: [[answer, answer], [{ ...answer, prompt_id: 'q1' }]],
    site_audits: [
      [
        {
          url: 'https://shop.example/a',
          final_url: null,
          page_key: 'a',
          page_outline: { sections: [{ terms: ['vegan', 'boot'] }], rest: ['menu'] },
        },
        { url: 'https://shop.example/a?old', final_url: null, page_key: 'a', page_outline: {} },
      ],
    ],
  };
});

it('reads the brand’s stored answers and pages, each limited to the brand', async () => {
  const path = await getAnswerPath(BRAND, PROMPT, ASK);
  expect(path).toMatchObject({
    topic: { id: 't1', name: 'Shoes', prompts: 4 },
    questions: [
      { text: 'Which last longest?', sources: ['chatgpt'], tracked: { answers: 1, present: 0 } },
      { text: 'Are they vegan?', sources: ['google'], tracked: null },
    ],
    searches: [{ query: 'vegan boots', place: 'elsewhere', url: 'https://shop.example/a' }],
    checked: 1,
  });
  for (const { table, calls } of db.reads) {
    const key = { prompts: 'prompt_sets.brand_id', brands: 'id' }[table] ?? 'brand_id';
    expect(calls, table).toContainEqual(['eq', key, BRAND]);
    // One country's answers alone, the asked questions' too.
    if (table === 'prompt_results') expect(calls).toContainEqual(['or', 'region.eq."TR"']);
  }
  expect(db.reads.filter((r) => r.table === 'prompt_results')).toHaveLength(2);
});

it('takes what the simulation read of a page', async () => {
  const says = { yes: [], no: [], missing: ['Vegan'], unsure: [] };
  db.tables.prompt_results[0] = [
    {
      ...(db.tables.prompt_results[0] as object[])[0],
      citations: [{ url: 'https://shop.example/a' }],
    },
  ] as never;
  const path = await getAnswerPath(BRAND, PROMPT, {
    ...ASK,
    read: [{ url: 'https://shop.example/a', says }],
  });
  expect(path?.page).toMatchObject({ url: 'https://shop.example/a', says });
});

it('reads nothing when it is off or an id is not one', async () => {
  expect(await getAnswerPath('b1', PROMPT, ASK)).toBeNull();
  expect(await getAnswerPath(BRAND, 'x),brand_id.neq.(1', ASK)).toBeNull();
  enabled.mockReturnValue(false);
  expect(await getAnswerPath(BRAND, PROMPT, ASK)).toBeNull();
  expect(db.reads).toEqual([]);
});

it('finds no path for another brand’s prompt, and tells a failed read', async () => {
  db.tables.prompts = [null as never];
  expect(await getAnswerPath(BRAND, PROMPT, ASK)).toBeNull();
  db.tables.prompts = [{ id: PROMPT, text: 'Best shoes?', topic_id: null }];
  db.tables.prompt_results = [new Error('timeout') as never];
  await expect(getAnswerPath(BRAND, PROMPT, ASK)).rejects.toThrow('timeout');
});

it('shows ChatGPT’s questions when Google’s can’t be read', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  db.tables.prompt_demand = [new Error('no table') as never];
  expect((await getAnswerPath(BRAND, PROMPT, ASK))?.questions).toHaveLength(1);
});
