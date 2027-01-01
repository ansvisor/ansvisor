import { beforeEach, expect, it, vi } from 'vitest';

vi.mock('../../config/supabase.js', () => ({ default: {} }));
vi.mock('../ai-provider.js', () => ({ resolveModel: (id) => id }));
const [readTrackedPrompts, readPromptRules] = vi.hoisted(() => [vi.fn(), vi.fn()]);
vi.mock('../topic-prompts-scale.js', async (original) => ({
  ...(await original()),
  readTrackedPrompts,
}));
vi.mock('../prompt-rules.js', async (original) => ({ ...(await original()), readPromptRules }));
const { finishPrompts, pagePromptsRequest, searchesOf, writePagePrompts } =
  await import('./page-prompts.js');

const brand = { id: 'b1', name: 'Acme', language: 'en', site_type: 'ecommerce' };
const page = {
  url: 'https://acme.example/c/winter-boots',
  title: 'Winter Boots',
  kind: 'category',
  about: 'Warm boots for snow',
};
const log = { warn: vi.fn() };
const write = vi.fn();
let queries, groups;
const db = {
  rpc: vi.fn(async () => queries),
  from: () => {
    const chain = { select: () => chain, eq: () => chain, order: () => chain };
    return {
      ...chain,
      select: () => ({
        ...chain,
        limit: async () => groups,
        eq: () => ({ order: () => ({ limit: async () => groups }) }),
      }),
    };
  },
};
const ask = (count) => writePagePrompts({ brand, orgId: 'o1', page, count }, { db, log, write });

beforeEach(() => {
  vi.clearAllMocks();
  queries = { data: [{ query: 'snow boots warm', impressions: 90 }] };
  groups = { data: [{ keywords: [{ text: 'leather winter boots', volume: 400 }] }] };
  readTrackedPrompts.mockResolvedValue({ texts: ['Which boots keep feet dry?'] });
  readPromptRules.mockResolvedValue([]);
  let n = 0;
  write.mockImplementation(async ({ prompt }) => ({
    object: {
      prompts: Array.from({ length: Number(/Write (\d+) prompts/.exec(prompt)[1]) }, (_, i) => ({
        text: `Boots for walk number ${(n += 1)} in snow`,
        search: i < 2 ? i + 1 : null,
      })),
    },
    usage: {},
  }));
});

it('keeps the searches that are the page’s and no prompt covers', () => {
  const found = searchesOf({
    queries: [
      { query: 'red dress', impressions: 900 },
      { query: 'winter boots', impressions: 10 },
      { query: 'boots snow', impressions: 50 },
      { query: 'keep feet dry boots', impressions: 70 },
    ],
    keywords: [{ query: 'Winter  boots' }, { query: 'warm boots' }],
    words: new Set(['winter', 'boots', 'snow', 'warm', 'keep', 'feet', 'dry']),
    tracked: ['Which boots keep feet dry?'],
  });
  expect(found).toEqual([
    { source: 'gsc', text: 'boots snow' },
    { source: 'gsc', text: 'winter boots' },
    { source: 'keyword_import', text: 'warm boots' },
  ]);
});

it('puts first what people searched, and leaves out repeats and what is tracked', () => {
  const search = { source: 'gsc', text: 'snow boots' };
  expect(
    finishPrompts(
      [
        { text: 'A guess about boots', stage: 'learn', search: null },
        { text: 'Which boots keep feet dry', stage: 'choose', search },
        { text: 'Boots for snow in 2026?', stage: 'choose', search },
        { text: 'boots for snow', stage: 'choose', search: null },
        { text: 'More boots for snow', stage: 'compare', search },
      ],
      { tracked: ['Which boots keep feet dry?'], count: 10 },
    ),
  ).toEqual([
    { text: 'Boots for snow?', stage: 'choose', source: 'gsc', detail: 'snow boots' },
    { text: 'A guess about boots', stage: 'learn', source: 'url', detail: null },
    { text: 'More boots for snow', stage: 'compare', source: 'url', detail: null },
  ]);
});

it('writes as many as asked, a long list in parts', async () => {
  const ten = await ask(10);
  expect(write).toHaveBeenCalledTimes(1);
  expect(ten).toHaveLength(10);
  expect(ten.slice(0, 2).map((p) => [p.source, p.detail])).toEqual([
    ['gsc', 'snow boots warm'],
    ['keyword_import', 'leather winter boots'],
  ]);
  expect(ten.some((p) => p.stage === 'choose')).toBe(true);
  write.mockClear();
  expect(await ask(100)).toHaveLength(100);
  expect(write).toHaveBeenCalledTimes(4);
});

it('goes on without the searches or a part, and fails only when nothing was written', async () => {
  queries = { error: { message: 'down' } };
  groups = { error: { message: 'down' } };
  expect((await ask(10)).every((p) => p.source === 'url')).toBe(true);
  expect(log.warn).toHaveBeenCalledTimes(2);
  const good = write.getMockImplementation();
  const quick = { maxRetries: 0 };
  write.mockImplementation(async (input) => {
    if (input.prompt && /part 1 of 4/.test(input.system))
      throw Object.assign(new Error('no'), quick);
    return good(input);
  });
  expect((await ask(100)).length).toBeGreaterThanOrEqual(75);
  write.mockRejectedValue(new Error('no'));
  await expect(ask(10)).rejects.toThrow('no');
}, 20_000);

it('asks for the page’s need in the brand’s language, by its kind of business', () => {
  const of = (over = {}) =>
    pagePromptsRequest({
      brand,
      page,
      count: 12,
      part: 0,
      parts: 1,
      searches: [{ text: 'snow boots' }],
      tracked: [],
      rules: [],
      ...over,
    });
  const { system, prompt } = of();
  expect(system).toContain('Never the name "Acme"');
  expect(system).toContain('online store');
  expect(system).toContain('REAL SEARCHES');
  expect(prompt).toContain('1. snow boots');
  expect(of({ searches: [] }).system).not.toContain('REAL SEARCHES');
  expect(of({ brand: { ...brand, site_type: null } }).system).toContain('WHAT THE PERSON IS AFTER');
});
