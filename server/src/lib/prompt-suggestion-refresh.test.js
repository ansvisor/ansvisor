import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const generateObject = vi.fn();
const getOrgPlan = vi.fn();
let inserted;
/** The brand's topics a read returns, and the topics written. */
let topicRows;
let topicInserts;

vi.mock('ai', () => ({ generateObject }));
vi.mock('./ai-provider.js', () => ({ resolveModel: (id) => id }));
vi.mock('./plan-guard.js', () => ({
  getOrgPlan,
  reserveRelevanceAllowance: vi.fn(async () => ({ unlimited: false, id: null })),
  settleRelevanceUsage: vi.fn(),
}));
vi.mock('./gsc-suggestions.js', () => ({
  getGscSuggestionCandidates: vi.fn(async () =>
    ['q1', 'q2', 'q3', 'q4', 'q5', 'q6', 'q7', 'q8'].map((query) => ({
      query,
      impressions: 100,
      clicks: 1,
      avgPosition: 5,
    })),
  ),
}));
vi.mock('./ga-suggestions.js', () => ({ getGaSuggestionCandidates: vi.fn(async () => []) }));
vi.mock('./follow-up-suggestions.js', async () => {
  const actual = await vi.importActual('./follow-up-suggestions.js');
  return {
    followUpKey: actual.followUpKey,
    getFollowUpSuggestionCandidates: vi.fn(async () => []),
  };
});
vi.mock('./gap-suggestions.js', async () => ({
  ...(await vi.importActual('./gap-suggestions.js')),
  getGapSuggestionCandidates: vi.fn(async () => []),
}));
vi.mock('./catalog-suggestions.js', () => ({
  advanceCatalogRotation: vi.fn(async () => {}),
  getCatalogSuggestionCandidates: vi.fn(async () => []),
  getCatalogProductCandidates: vi.fn(async () => []),
}));
const pickedCandidates = vi.fn();
vi.mock('./catalog/suggestion-picks.js', () => ({ pickedCandidates }));
vi.mock('./fanout-suggestions.js', async () => {
  const actual = await vi.importActual('./fanout-suggestions.js');
  return {
    fanoutSuggestionRows: actual.fanoutSuggestionRows,
    allBrandPromptTexts: vi.fn(async () => ['Which running shoes help with overpronation?']),
    getFanoutSuggestionCandidates: vi.fn(async () => []),
    brandPromptsById: vi.fn(async () => ({
      prompts: new Map([['p1', { text: 'Which running shoes help?', topic_id: 't-shoes' }]]),
      topics: new Map([['t-shoes', 'Running shoes']]),
    })),
  };
});

/** A query chain that resolves every read to rows the test needs and records inserts. */
function query(table) {
  const chain = {
    select: () => chain,
    eq: () => chain,
    neq: () => chain,
    ilike: (_column, value) => {
      chain.named = value;
      return chain;
    },
    in: () => chain,
    order: () => chain,
    limit: () => chain,
    delete: () => chain,
    update: () => chain,
    insert: (rows) => {
      if (table === 'prompt_suggestions') inserted = rows;
      if (table === 'topics') topicInserts.push(rows);
      chain.rows = Array.isArray(rows) ? rows.map((r, i) => ({ id: `s${i}`, ...r })) : rows;
      return chain;
    },
    single: async () => ({
      data: table === 'brands' ? { name: 'Acme', language: 'en' } : { id: 't1' },
      error: null,
    }),
    maybeSingle: async () => ({
      // A topic found by name only when the brand has it.
      data:
        table === 'topics'
          ? (topicRows.find((t) => t.name.toLowerCase() === chain.named?.toLowerCase()) ?? null)
          : { id: 't1' },
      error: null,
    }),
    then: (resolve, reject) =>
      Promise.resolve({
        data:
          chain.rows ??
          (table === 'topics' ? topicRows : table === 'prompt_suggestions' ? waitingRows : []),
        error: null,
      }).then(resolve, reject),
  };
  return chain;
}

vi.mock('../config/supabase.js', () => ({ default: { from: (t) => query(t) } }));

const {
  SUGGESTIONS_ON_SMALL_PLANS,
  SUGGESTIONS_PER_REFRESH,
  mergeParts,
  catalogFloor,
  partOf,
  refreshBrandSuggestions,
  suggestionTarget,
  suggestionCountMax,
} = await import('./prompt-suggestion-refresh.js');
const { getCatalogProductCandidates, getCatalogSuggestionCandidates } =
  await import('./catalog-suggestions.js');
const { getFollowUpSuggestionCandidates } = await import('./follow-up-suggestions.js');
const { getGapSuggestionCandidates } = await import('./gap-suggestions.js');
const { getFanoutSuggestionCandidates } = await import('./fanout-suggestions.js');
const { getGscSuggestionCandidates } = await import('./gsc-suggestions.js');

/** The brand's suggestions waiting for a decision, as prompt_suggestions reads return them. */
let waitingRows = [];
const log = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
const growth = { limits: { maxPrompts: 250 } };
const starter = { limits: { maxPrompts: 50 } };

/** 25 suggestions the part writes, its texts marked with the part it came from. */
function partList(part) {
  return Array.from({ length: 25 }, (_, i) => ({
    text: `Question ${i} from part ${part} about something useful`,
    topic: 'Topic',
    reason: 'A concrete reason why this prompt matters for the brand.',
    estVolume: 100,
  }));
}

beforeEach(() => {
  inserted = undefined;
  waitingRows = [];
  topicRows = [];
  topicInserts = [];
  getOrgPlan.mockReset().mockResolvedValue(growth);
  generateObject.mockReset().mockImplementation(async ({ system }) => {
    const part = Number(/part (\d+) of/.exec(system)?.[1] ?? 1);
    return { object: { suggestions: partList(part) }, usage: {} };
  });
});

describe('suggestionCountMax', () => {
  it('lets a plan tracking 1,000 prompts or more, or without a limit, pick 250', () => {
    expect(suggestionCountMax({ limits: { maxPrompts: 3000 } })).toBe(250);
    expect(suggestionCountMax({ limits: { maxPrompts: 1000 } })).toBe(250);
    expect(suggestionCountMax({ limits: { maxPrompts: -1 } })).toBe(250);
  });

  it("keeps smaller plans at the plan's list, and a trial at 50", () => {
    expect(suggestionCountMax(growth)).toBe(100);
    expect(suggestionCountMax(starter)).toBe(50);
    expect(suggestionCountMax({ limits: { maxPrompts: 3000 }, trial: true })).toBe(50);
    expect(suggestionCountMax({ limits: { maxPrompts: 3000 }, noCardTrial: true })).toBe(50);
    expect(suggestionCountMax(null)).toBe(100);
  });
});

describe('suggestionTarget', () => {
  it('writes 100, or 50 on a plan that tracks at most 50 prompts', () => {
    expect(suggestionTarget(growth)).toBe(SUGGESTIONS_PER_REFRESH);
    expect(suggestionTarget({ limits: { maxPrompts: 3000 } })).toBe(100);
    expect(suggestionTarget({ limits: { maxPrompts: -1 } })).toBe(100);
    expect(suggestionTarget(starter)).toBe(SUGGESTIONS_ON_SMALL_PLANS);
    expect(suggestionTarget(null)).toBe(100);
  });

  it('writes the full 100 for every free trial, with a card or without', () => {
    expect(suggestionTarget({ ...starter, trial: true })).toBe(SUGGESTIONS_PER_REFRESH);
    expect(suggestionTarget({ limits: { maxPrompts: 25 }, noCardTrial: true, trial: true })).toBe(
      100,
    );
    expect(suggestionTarget({ limits: { maxPrompts: 25 }, noCardTrial: true })).toBe(100);
  });
});

describe('partOf', () => {
  it('splits a list so no two parts get the same item', () => {
    const list = [1, 2, 3, 4, 5, 6, 7, 8, 9];
    const parts = [0, 1, 2, 3].map((p) => partOf(list, p, 4));
    expect(parts).toEqual([
      [1, 5, 9],
      [2, 6],
      [3, 7],
      [4, 8],
    ]);
    expect(partOf(list, 0, 1)).toBe(list);
  });
});

describe('catalogFloor', () => {
  it('asks about one in five of a list from the catalog, up to four a category, split over the parts', () => {
    // The call that found it: three categories over four parts gave one a part.
    expect(catalogFloor(3, 100, 4)).toBe(3);
    expect(catalogFloor(8, 100, 4)).toBe(5);
    expect(catalogFloor(8, 25, 1)).toBe(5);
    expect(catalogFloor(1, 100, 4)).toBe(1);
    expect(catalogFloor(0, 100, 4)).toBe(0);
  });
});

describe('mergeParts', () => {
  it('keeps the first of two equal prompts, in part order, up to the target', () => {
    const merged = mergeParts(
      [
        [{ text: 'Best running shoes?' }, { text: 'Shoes for flat feet' }],
        [{ text: 'best running shoes' }, { text: 'Trail shoes for winter' }],
      ],
      3,
    );
    expect(merged.map((s) => s.text)).toEqual([
      'Best running shoes?',
      'Shoes for flat feet',
      'Trail shoes for winter',
    ]);
  });
});

describe("a brand's first list", () => {
  afterEach(() => vi.unstubAllEnvs());

  it('asks the model for the Google keyword behind each prompt, and no later list does', async () => {
    vi.stubEnv('DATAFORSEO_LOGIN', 'a');
    vi.stubEnv('DATAFORSEO_PASSWORD', 'b');
    await refreshBrandSuggestions('b1', { orgId: 'o1', log });
    expect(generateObject.mock.calls[0][0].system).toContain('the short Google search behind');
    const element = generateObject.mock.calls[0][0].schema.shape.suggestions.element;
    expect(Object.keys(element.shape)).toContain('keyword');

    generateObject.mockClear();
    waitingRows = [{ id: 'w1', suggested_text: 'One it has', source: 'llm', status: 'new' }];
    await refreshBrandSuggestions('b1', { orgId: 'o1', log, append: true });
    expect(generateObject.mock.calls[0][0].system).not.toContain('the short Google search behind');
  });
});

describe('refreshBrandSuggestions', () => {
  const waiting = (count) =>
    Array.from({ length: count }, (_, i) => ({
      id: `w${i}`,
      suggested_text: `Waiting question number ${i} for the brand`,
      source: 'llm',
      status: 'new',
    }));

  it('adds a new list on top of the waiting one, shown the newest waiting texts', async () => {
    waitingRows = waiting(450);
    await refreshBrandSuggestions('b1', { orgId: 'o1', log, append: true });
    // 50 places left before the 500 a list keeps: two parts of 25.
    expect(generateObject).toHaveBeenCalledTimes(2);
    const { prompt } = generateObject.mock.calls[0][0];
    expect(prompt).toContain('Suggestions already waiting');
    expect(prompt).toContain('1. Waiting question number 0 for the brand');
    expect(prompt).toContain('150. Waiting question number 149 for the brand');
    expect(prompt).not.toContain('Waiting question number 150 for');
    expect(inserted).toHaveLength(50);
  });

  it('writes the count asked for, never more than the plan lists', async () => {
    await refreshBrandSuggestions('b1', { orgId: 'o1', log, count: 25 });
    expect(generateObject).toHaveBeenCalledTimes(1);
    expect(inserted).toHaveLength(25);
    generateObject.mockClear();
    await refreshBrandSuggestions('b1', { orgId: 'o1', log, plan: starter, count: 100 });
    expect(generateObject).toHaveBeenCalledTimes(2);
  });

  it('writes 250 when picked on Enterprise, in parts of 25, and 100 on Growth', async () => {
    const enterprise = { limits: { maxPrompts: 3000 } };
    await refreshBrandSuggestions('b1', { orgId: 'o1', log, plan: enterprise, count: 250 });
    expect(generateObject).toHaveBeenCalledTimes(10);
    generateObject.mockClear();
    await refreshBrandSuggestions('b1', { orgId: 'o1', log, plan: enterprise });
    expect(generateObject).toHaveBeenCalledTimes(4);
    generateObject.mockClear();
    await refreshBrandSuggestions('b1', { orgId: 'o1', log, plan: growth, count: 250 });
    expect(generateObject).toHaveBeenCalledTimes(4);
  });

  it('writes from the catalog alone, without the other sources or store questions', async () => {
    getCatalogSuggestionCandidates.mockResolvedValueOnce([
      { category: 'Tents', categoryId: 'c1', products: 12, priceLow: null, currency: null },
    ]);
    await refreshBrandSuggestions('b1', { orgId: 'o1', log, source: 'catalog', count: 25 });
    const [{ system, prompt }] = generateObject.mock.calls[0];
    expect(system).toContain('ONLY FROM WHAT IS LISTED');
    expect(prompt).not.toContain('"q1"');
    expect(prompt).toContain('"Tents"');
  });

  it('writes from the picked items only, every part shown all of them', async () => {
    const products = [{ productId: 'p1', product: 'Trail 2P Tent', category: 'Tents' }];
    Object.defineProperty(products, 'pairs', { value: [] });
    pickedCandidates.mockResolvedValueOnce({ categories: [], products, pages: [] });
    getCatalogProductCandidates.mockClear();
    await refreshBrandSuggestions('b1', {
      orgId: 'o1',
      log,
      source: 'picked',
      picks: { categoryIds: [], productIds: ['p1'] },
    });
    expect(pickedCandidates).toHaveBeenCalledWith('b1', { categoryIds: [], productIds: ['p1'] });
    expect(getCatalogProductCandidates).not.toHaveBeenCalled();
    expect(generateObject).toHaveBeenCalledTimes(4);
    for (const [{ prompt }] of generateObject.mock.calls) expect(prompt).toContain('Trail 2P Tent');
  });

  it("writes from a site's picked pages, by their path, without reading them", async () => {
    const pages = [
      {
        kind: 'picked',
        landingPage: '/solutions/inventory',
        rank: 1,
        sessions: 1240,
        keyEvents: 0,
        transactions: 0,
        revenue: 0,
        aiSessions: 86,
        aiPlatforms: [],
        page: null,
        pageText: '',
      },
    ];
    const products = [];
    Object.defineProperty(products, 'pairs', { value: [] });
    pickedCandidates.mockResolvedValueOnce({ categories: [], products, pages });
    generateObject.mockImplementation(async () => ({
      object: {
        suggestions: [
          {
            text: 'Best inventory software for a small warehouse',
            topic: 'Inventory',
            reason: 'The page the person picked answers it.',
            estVolume: 100,
            sourcePage: '/solutions/inventory',
          },
        ],
      },
      usage: {},
    }));
    await refreshBrandSuggestions('b1', {
      orgId: 'o1',
      log,
      count: 25,
      source: 'picked',
      picks: { pages: ['/solutions/inventory'] },
    });
    const [{ system, prompt }] = generateObject.mock.calls[0];
    expect(system).toContain('ONLY FROM WHAT IS LISTED');
    expect(prompt).toContain(
      '/solutions/inventory — picked by the person; 1,240 sessions, 86 AI-referred',
    );
    expect(inserted[0]).toMatchObject({
      source: 'ga',
      source_data: expect.objectContaining({ kind: 'picked', landingPage: '/solutions/inventory' }),
    });
  });

  it('refuses a list from the catalog alone with nothing in it, before asking the model', async () => {
    await expect(
      refreshBrandSuggestions('b1', { orgId: 'o1', log, source: 'catalog' }),
    ).rejects.toMatchObject({ status: 409, code: 'no_catalog' });
    expect(generateObject).not.toHaveBeenCalled();
  });

  it('refuses a new list once 500 are waiting, before asking the model', async () => {
    waitingRows = waiting(500);
    await expect(
      refreshBrandSuggestions('b1', { orgId: 'o1', log, append: true }),
    ).rejects.toMatchObject({ status: 409, code: 'list_full' });
    expect(generateObject).not.toHaveBeenCalled();
  });

  it('asks for 100 in four parts side by side, each with its own lean and share of the data', async () => {
    await refreshBrandSuggestions('b1', { orgId: 'o1', log });
    expect(generateObject).toHaveBeenCalledTimes(4);
    const systems = generateObject.mock.calls.map(([args]) => args.system);
    expect(systems.map((s) => /part (\d) of 4/.exec(s)?.[1])).toEqual(['1', '2', '3', '4']);
    expect(systems[0]).toContain('comparisons and alternatives');
    expect(systems[2]).toContain('how-to and problem-solving');
    // Part 1 gets every fourth Search Console query: q1 and q5.
    const firstPrompt = generateObject.mock.calls[0][0].prompt;
    expect(firstPrompt).toContain('"q1"');
    expect(firstPrompt).toContain('"q5"');
    expect(firstPrompt).not.toContain('"q2"');
    expect(inserted).toHaveLength(100);
  });

  it('shows every part every category, each asking its share of the catalog questions', async () => {
    getCatalogSuggestionCandidates.mockResolvedValueOnce(
      ['Tents', 'Backpacks', 'Sleeping bags'].map((category, i) => ({
        category,
        categoryId: `c${i}`,
        products: 20,
        priceLow: 1000,
        priceHigh: 9000,
        currency: 'USD',
      })),
    );
    await refreshBrandSuggestions('b1', { orgId: 'o1', log });
    for (const [{ system, prompt }] of generateObject.mock.calls) {
      expect(system).toContain('Derive at least 3 shopping suggestions');
      expect(prompt).toContain('Tents');
      expect(prompt).toContain('Sleeping bags');
    }
  });

  it("asks a budget question at each of a wide category's budgets", async () => {
    getCatalogSuggestionCandidates.mockResolvedValueOnce([
      {
        category: 'Phones',
        categoryId: 'c1',
        products: 40,
        priceLow: 7999,
        priceHigh: 129999,
        priceUnder: 50000,
        priceTiers: [20000, 40000, 100000],
        currency: 'TRY',
      },
    ]);
    await refreshBrandSuggestions('b1', { orgId: 'o1', log });
    const [{ system, prompt }] = generateObject.mock.calls[0];
    expect(prompt).toContain("shoppers' budgets: 20,000, 40,000, 100,000 TRY");
    expect(system).toContain('ask a separate budget question at each of them');
  });

  it('asks a comparison of two top products and keeps both on the suggestion', async () => {
    const pack = (id, product, orders) => ({
      productId: id,
      product,
      productType: 'Backpack',
      category: 'Hiking backpacks',
      categoryId: 'c-packs',
      cardPrompts: 0,
      orders,
      aiVisits: 0,
    });
    const products = [];
    Object.defineProperty(products, 'pairs', {
      value: [
        {
          key: 'M1',
          pairKey: 'p-1|p-2',
          basis: 'orders',
          category: 'Hiking backpacks',
          categoryId: 'c-packs',
          products: [pack('p-1', 'Atmos AG 65', 9), pack('p-2', 'Exos 48', 8)],
        },
      ],
    });
    getCatalogProductCandidates.mockResolvedValueOnce(products);
    generateObject.mockImplementation(async ({ system }) => {
      const part = Number(/part (\d+) of/.exec(system)?.[1] ?? 1);
      const list = partList(part);
      if (system.includes('MODEL COMPARISONS')) {
        list[0] = { ...list[0], text: 'Atmos AG 65 or Exos 48 for a week-long hike?' };
        list[0].sourcePair = 'm1';
      }
      return { object: { suggestions: list }, usage: {} };
    });
    await refreshBrandSuggestions('b1', { orgId: 'o1', log, plan: starter, keeping: 10 });
    expect(getCatalogProductCandidates).toHaveBeenLastCalledWith('b1', {
      trackedTexts: [],
      waiting: true,
    });
    // Only the part given the pair is asked for it.
    const [first, second] = generateObject.mock.calls.map(([args]) => args);
    expect(first.system).toContain('MODEL COMPARISONS');
    expect(first.prompt).toContain('M1: "Atmos AG 65" vs "Exos 48" — in "Hiking backpacks"');
    expect(first.prompt).toContain('both sell (9 and 8 orders)');
    expect(second.system).not.toContain('MODEL COMPARISONS');

    const row = inserted.find((r) => r.suggested_text.startsWith('Atmos AG 65 or Exos 48'));
    expect(row.source).toBe('catalog');
    expect(row.source_data).toEqual({
      product: 'Atmos AG 65',
      productId: 'p-1',
      productType: 'Backpack',
      category: 'Hiking backpacks',
      categoryId: 'c-packs',
      cardPrompts: 0,
      orders: 9,
      pairWith: { product: 'Exos 48', productId: 'p-2', cardPrompts: 0, orders: 8 },
      basis: 'orders',
    });
  });

  it('asks ChatGPT follow-up questions as prompts and keeps the question on the row', async () => {
    getFollowUpSuggestionCandidates.mockResolvedValueOnce([
      { question: 'Would you like me to compare open-source AEO tools?', answers: 9 },
    ]);
    generateObject.mockImplementation(async ({ system }) => {
      const part = Number(/part (\d+) of/.exec(system)?.[1] ?? 1);
      const list = partList(part);
      if (system.includes("CHATGPT'S FOLLOW-UP QUESTIONS")) {
        list[0] = {
          ...list[0],
          text: 'How do open-source AEO tools compare?',
          // Case and a closing mark don't break the match.
          sourceFollowUp: 'would you like me to compare open-source AEO tools',
        };
        list[1] = { ...list[1], sourceFollowUp: 'A question nobody provided?' };
      }
      return { object: { suggestions: list }, usage: {} };
    });
    await refreshBrandSuggestions('b1', { orgId: 'o1', log, plan: starter });

    // Only the part given the question is asked for it, with its count.
    const [first, second] = generateObject.mock.calls.map(([args]) => args);
    expect(first.system).toContain("CHATGPT'S FOLLOW-UP QUESTIONS");
    expect(first.prompt).toContain(
      '"Would you like me to compare open-source AEO tools?" — after 9 answers',
    );
    expect(second.system).not.toContain("CHATGPT'S FOLLOW-UP QUESTIONS");

    const row = inserted.find((r) => r.suggested_text === 'How do open-source AEO tools compare?');
    expect(row.source).toBe('chatgpt');
    expect(row.source_data).toEqual({
      question: 'Would you like me to compare open-source AEO tools?',
      answers: 9,
    });
    // A question it made up is no provenance: a plain suggestion.
    const made = inserted.find((r) => r.suggested_text.startsWith('Question 1 from part 1'));
    expect(made.source).toBe('llm');
    expect(made.source_data).toBeNull();
  });

  it('asks every part of an online store for store-choice questions, and no other brand', async () => {
    await refreshBrandSuggestions('b1', { orgId: 'o1', log });
    for (const [{ system }] of generateObject.mock.calls) {
      expect(system).not.toContain('WHERE SHOPPERS BUY');
    }
    generateObject.mockClear();
    // One part gets the catalog's one category; every part learns it is a store.
    getCatalogSuggestionCandidates.mockResolvedValueOnce([
      { category: 'Phones', categoryId: 'c1', products: 40, currency: null },
    ]);
    await refreshBrandSuggestions('b1', { orgId: 'o1', log });
    const systems = generateObject.mock.calls.map(([args]) => args.system);
    expect(systems).toHaveLength(4);
    for (const system of systems) expect(system).toContain('WHERE SHOPPERS BUY');
  });

  it('asks for 50 in two parts on a plan that tracks at most 50 prompts', async () => {
    await refreshBrandSuggestions('b1', { orgId: 'o1', log, plan: starter });
    expect(getOrgPlan).not.toHaveBeenCalled();
    expect(generateObject).toHaveBeenCalledTimes(2);
    expect(inserted).toHaveLength(50);
  });

  it('keeps the parts that wrote a list when another fails', async () => {
    generateObject.mockImplementation(async ({ system }) => {
      const part = Number(/part (\d+) of/.exec(system)?.[1] ?? 1);
      if (part === 2) throw new Error('model down');
      return { object: { suggestions: partList(part) }, usage: {} };
    });
    await refreshBrandSuggestions('b1', { orgId: 'o1', log, plan: growth });
    expect(inserted).toHaveLength(75);
    expect(log.warn).toHaveBeenCalled();
  });

  it('asks for the reasons and new topic labels in the language of the prompts', async () => {
    await refreshBrandSuggestions('b1', { orgId: 'o1', log, plan: starter, language: 'tr' });
    for (const [{ system }] of generateObject.mock.calls) {
      expect(system).toContain('written in Turkish');
      // Not only the prompts: the instructions are English, so the reasons followed them.
      expect(system).toContain('each new topic label and each reason in Turkish');
    }
  });

  it('fails when every part fails', async () => {
    generateObject.mockRejectedValue(new Error('model down'));
    await expect(
      refreshBrandSuggestions('b1', { orgId: 'o1', log, plan: starter }),
    ).rejects.toThrow('model down');
  });

  it('asks and keeps nothing of a stage when none is picked, as before', async () => {
    await refreshBrandSuggestions('b1', { orgId: 'o1', log, plan: starter });
    for (const [{ system }] of generateObject.mock.calls) {
      expect(system).toContain(
        '- Diversity: mix comparison, how-to, best-of, recommendation, and problem-solving intents.',
      );
      expect(system).toContain('preserving its intent exactly');
      expect(system).not.toContain('FUNNEL STAGE');
    }
    expect(inserted.every((row) => !Object.hasOwn(row, 'funnel_stage'))).toBe(true);
  });

  it('asks every part for the stage picked, each at its own angle, and keeps it on each row', async () => {
    await refreshBrandSuggestions('b1', { orgId: 'o1', log, plan: growth, stage: 'learn' });
    const systems = generateObject.mock.calls.map(([args]) => args.system);
    expect(systems).toHaveLength(4);
    for (const system of systems) {
      expect(system).toContain('- FUNNEL STAGE: every prompt must be a LEARN');
      expect(system).not.toContain('- Diversity: mix');
      // Search Console's queries keep their subject, asked at the stage.
      expect(system).toContain('preserving its subject exactly, asked for the funnel stage');
    }
    expect(systems[0]).toContain("Most of this part's prompts are how-to questions");
    expect(systems[2]).toContain("Most of this part's prompts are problem-solving questions");
    expect(inserted).toHaveLength(100);
    expect(new Set(inserted.map((row) => row.funnel_stage))).toEqual(new Set(['learn']));
  });

  it('asks each suggestion’s stage when balanced, and keeps only a stage it knows', async () => {
    const stages = ['learn', 'compare', 'choose', 'tofu'];
    generateObject.mockImplementation(async ({ system }) => {
      const part = Number(/part (\d+) of/.exec(system)?.[1] ?? 1);
      return {
        object: {
          suggestions: partList(part).map((s, i) => ({ ...s, stage: stages[i % 4] })),
        },
        usage: {},
      };
    });
    await refreshBrandSuggestions('b1', { orgId: 'o1', log, plan: starter, stage: 'balanced' });
    const [{ system, schema }] = generateObject.mock.calls[0];
    expect(system).toContain('about a third of the prompts for each stage');
    const one = { ...partList(1)[0] };
    const answer = (stage) => ({
      suggestions: Array.from({ length: 15 }, () => ({ ...one, stage })),
    });
    expect(schema.safeParse(answer('choose')).success).toBe(true);
    expect(schema.safeParse(answer(undefined)).success).toBe(false);
    expect(inserted.slice(0, 4).map((row) => row.funnel_stage)).toEqual([
      'learn',
      'compare',
      'choose',
      null,
    ]);
  });

  it('makes no topic for suggestions: only a topic the brand has gives its id', async () => {
    topicRows = [{ id: 't-shoes', name: 'Running Shoes' }];
    // The new list names the brand's topic in its own words, and two it hasn't.
    const reason = 'A concrete reason why this prompt matters for the brand.';
    generateObject.mockResolvedValue({
      object: {
        suggestions: [
          {
            text: 'Best running shoes for flat feet',
            topic: 'running  shoes',
            reason,
            estVolume: 90,
          },
          { text: 'How do I clean white trail shoes', topic: 'Shoe Care', reason, estVolume: 40 },
          {
            text: 'Are carbon plate shoes worth it',
            topic: 'Race Day Gear',
            reason,
            estVolume: 30,
          },
        ],
      },
      usage: {},
    });
    await refreshBrandSuggestions('b1', { orgId: 'o1', log, plan: starter });
    // A list nobody added from leaves no empty topic behind.
    expect(topicInserts).toEqual([]);
    expect(inserted.map((r) => [r.topic_name, r.topic_id])).toEqual([
      ['running  shoes', 't-shoes'],
      ['Shoe Care', null],
      ['Race Day Gear', null],
    ]);
  });
});

describe('refreshBrandSuggestions from one source (owner, 2026-12-24)', () => {
  it('brings ChatGPT fan-outs in as searched, with no model call', async () => {
    getFanoutSuggestionCandidates.mockResolvedValueOnce([
      { query: 'best running shoes for flat feet', answers: 23, promptIds: ['p1', 'p-other'] },
      { query: 'running shoe store free returns', answers: 9, promptIds: [] },
    ]);
    await refreshBrandSuggestions('b1', {
      orgId: 'o1',
      log,
      source: 'fanout',
      count: 25,
      append: true,
    });

    expect(generateObject).not.toHaveBeenCalled();
    // As many as the list asks for, none of the waiting ones again.
    expect(getFanoutSuggestionCandidates).toHaveBeenCalledWith('b1', {
      trackedTexts: ['Which running shoes help with overpronation?'],
      waitingTexts: [],
      limit: 25,
    });
    expect(inserted).toHaveLength(2);
    expect(inserted[0]).toMatchObject({
      brand_id: 'b1',
      suggested_text: 'best running shoes for flat feet',
      source: 'fanout',
      topic_id: 't-shoes',
      topic_name: 'Running shoes',
      reason: null,
      est_volume: null,
      status: 'new',
      // Only the brand's own prompts count.
      source_data: {
        query: 'best running shoes for flat feet',
        answers: 23,
        prompts: 1,
        examplePrompt: 'Which running shoes help?',
      },
    });
    expect(inserted[1]).toMatchObject({ topic_id: null, topic_name: null });
  });

  it('refuses a fan-out list with nothing to bring in', async () => {
    await expect(
      refreshBrandSuggestions('b1', { orgId: 'o1', log, source: 'fanout', append: true }),
    ).rejects.toMatchObject({ status: 409, code: 'no_source_data' });
    expect(inserted).toBeUndefined();
  });

  it('writes from the follow-ups alone, one each, and keeps only theirs', async () => {
    getGscSuggestionCandidates.mockClear();
    getFollowUpSuggestionCandidates.mockResolvedValueOnce([
      { question: 'Want a checklist for marathon shoes?', answers: 4 },
      { question: 'Should I compare stability shoes?', answers: 3 },
    ]);
    generateObject.mockImplementation(async () => {
      const list = partList(1);
      list[0] = {
        ...list[0],
        text: 'What should a marathon shoe checklist include?',
        sourceFollowUp: 'Want a checklist for marathon shoes?',
      };
      return { object: { suggestions: list }, usage: {} };
    });
    await refreshBrandSuggestions('b1', { orgId: 'o1', log, source: 'follow_up', count: 50 });

    expect(getGscSuggestionCandidates).not.toHaveBeenCalled();
    expect(getFollowUpSuggestionCandidates).toHaveBeenCalledWith('b1', expect.any(Array), {
      limit: 100,
      used: ['added'],
    });
    // Two questions: one part, asked to write from them alone.
    expect(generateObject).toHaveBeenCalledTimes(1);
    const [{ system }] = generateObject.mock.calls[0];
    expect(system).toContain('ONLY FROM WHAT IS LISTED');
    expect(system).toContain('sourceFollowUp on each');
    expect(inserted.map((r) => r.source)).toEqual(['chatgpt']);
  });

  it('fills the list from the follow-ups when some are skipped, and never past it', async () => {
    const questions = Array.from({ length: 100 }, (_, i) => ({
      question: `Want tip number ${i} for runners?`,
      answers: 100 - i,
    }));
    getFollowUpSuggestionCandidates.mockResolvedValueOnce(questions);
    // Each part leaves five of its 25 unwritten.
    let call = 0;
    generateObject.mockImplementation(async () => {
      const part = call++;
      return {
        object: {
          suggestions: partList(part)
            .slice(0, 20)
            .map((s, i) => ({
              ...s,
              text: `What is tip ${part}-${i} for runners?`,
              sourceFollowUp: questions[part * 20 + i].question,
            })),
        },
        usage: {},
      };
    });
    await refreshBrandSuggestions('b1', {
      orgId: 'o1',
      log,
      source: 'follow_up',
      count: 50,
      append: true,
    });

    expect(getFollowUpSuggestionCandidates).toHaveBeenCalledWith('b1', expect.any(Array), {
      limit: 100,
      used: ['added', 'new'],
    });
    // 63 asked for the 50: three parts, 60 written, 50 kept.
    expect(generateObject).toHaveBeenCalledTimes(3);
    expect(inserted).toHaveLength(50);
  });

  it('writes from the gaps alone, keeps the gap on the row and drops one off the business', async () => {
    getGscSuggestionCandidates.mockClear();
    const gap = {
      key: 'G1',
      promptId: 'p1',
      prompt: 'Best running shoes for daily use',
      answers: 12,
      brandAnswers: 0,
      rivalAnswers: 10,
      rivals: ['Rival One'],
      rising: { keyword: 'daily running shoes', change: 34 },
    };
    getGapSuggestionCandidates.mockResolvedValueOnce([gap]);
    generateObject.mockImplementation(async () => {
      const list = partList(1);
      list[0] = {
        ...list[0],
        text: 'Which running shoes last longest?',
        sourceGap: 'g1',
        relevance: 9,
      };
      list[1] = {
        ...list[1],
        text: 'Which treadmill is best at home?',
        sourceGap: 'G1',
        relevance: 3,
      };
      return { object: { suggestions: list }, usage: {} };
    });
    await refreshBrandSuggestions('b1', { orgId: 'o1', log, source: 'gap', count: 50 });

    expect(getGscSuggestionCandidates).not.toHaveBeenCalled();
    expect(getGapSuggestionCandidates).toHaveBeenCalledWith('b1', { limit: 200 });
    expect(generateObject).toHaveBeenCalledTimes(1);
    const [{ system, prompt }] = generateObject.mock.calls[0];
    expect(system).toContain('up to 3 suggestions for each gap');
    expect(system).toContain('sourceGap on each');
    expect(prompt).toContain(
      'G1: "Best running shoes for daily use" — competitors named in 10 of 12 answers (Rival One), the brand in 0',
    );
    expect(inserted.map((r) => [r.source, r.suggested_text])).toEqual([
      ['gap', 'Which running shoes last longest?'],
    ]);
    expect(inserted[0].source_data).toEqual({
      promptId: 'p1',
      gapPrompt: 'Best running shoes for daily use',
      answers: 12,
      brandAnswers: 0,
      rivalAnswers: 10,
      rivals: ['Rival One'],
      rising: { keyword: 'daily running shoes', change: 34 },
    });
  });

  it('refuses a list from the gaps alone when the brand has none', async () => {
    await expect(
      refreshBrandSuggestions('b1', { orgId: 'o1', log, source: 'gap' }),
    ).rejects.toMatchObject({ status: 409, code: 'no_source_data' });
    expect(generateObject).not.toHaveBeenCalled();
  });

  it('refuses a list from Search Console alone when it has no queries', async () => {
    getGscSuggestionCandidates.mockResolvedValueOnce([]);
    await expect(
      refreshBrandSuggestions('b1', { orgId: 'o1', log, source: 'gsc' }),
    ).rejects.toMatchObject({ status: 409, code: 'no_source_data' });
    expect(generateObject).not.toHaveBeenCalled();
  });
});
