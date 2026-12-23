import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * trackSuggestions (VIS-011): an Opportunities topic's "Track N". Each
 * prompt is added through the single Track's addPromptToSet, so the plan
 * check holds per prompt, and the run stops where the plan's prompt
 * locations run out; suggestions handled elsewhere are skipped.
 */

let slotsLeft = Infinity;
/** SIMPLE_NAV: addPromptToSet saves a prompt past the limit waiting instead of refusing it. */
let waitWhenFull = false;
let added: string[] = [];
/** Suggestions still 'new'; others were accepted or dismissed elsewhere. */
let open: Set<string>;
let reads: string[] = [];
/** The brand's topics, and the ones made or removed while tracking. */
let brandTopics: string[] = [];
let madeTopics: string[] = [];
let removedTopics: string[] = [];
let categories: (string | undefined)[] = [];
/** Each added prompt's source (prompts.source_data, 00525), in order. */
let sources: unknown[] = [];
/** Each added prompt's funnel stage (prompts.funnel_stage, 00610), in order. */
let stages: unknown[] = [];
/** Suggestions written for a funnel stage (00608), by id: their stage. */
let stagedRows: Record<string, string> = {};
/** Suggestions drawn from the catalog, by id: their source_data. */
let catalogRows: Record<string, unknown> = {};
/** ChatGPT Business Hub suggestions (00527), by id: their topic name. */
let hubRows: Record<string, string> = {};
/** Suggestions named another topic than GEO tools, by id. */
let topicNames: Record<string, string> = {};
/** Suggestions already under a topic, by id: its id. */
let linkedTopics: Record<string, string> = {};
/** Each link of suggestions to a topic: the topic and the suggestions. */
let links: { topicId: string; ids: string[] }[] = [];
const GENERATED_AT = '2026-11-09T08:00:00+00:00';

vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
// Without a pick, a prompt is tracked on every platform the plan includes.
vi.mock('@/lib/guards/plan-guard', () => ({ getOrgPlan: vi.fn(async () => PLANS_GROWTH) }));
vi.mock('@/lib/prompt-writes', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/prompt-writes')>()),
  getBrandContext: vi.fn(async () => ({ organizationId: 'o1', region: 'US' })),
}));
const PLANS_GROWTH = vi.hoisted(() => ({
  limits: { allowedScrapers: ['chatgpt-web'], allowedModels: [] },
}));
vi.mock('@/config/api', () => ({ API_BASE_URL: 'http://server' }));

vi.mock('@/lib/supabase/server', () => ({
  createClient: vi.fn(async () => ({
    auth: { getSession: async () => ({ data: { session: { access_token: 't' } } }) },
    from: (table: string) => {
      reads.push(table);
      let ids: string[] | null = null;
      const suggestion = (id: string) => ({
        id,
        brand_id: 'b1',
        suggested_text: `prompt ${id}`,
        topic_id: linkedTopics[id] ?? null,
        topic_name: hubRows[id] ?? topicNames[id] ?? 'GEO tools',
        source: hubRows[id] ? 'business_hub' : catalogRows[id] ? 'catalog' : 'llm',
        source_data: hubRows[id]
          ? { topic: hubRows[id], periodEnd: null, enteredAt: GENERATED_AT }
          : (catalogRows[id] ?? null),
        generated_at: GENERATED_AT,
        funnel_stage: stagedRows[id] ?? null,
      });
      const row = () =>
        table === 'prompt_sets' ? { id: 'ps1' } : { platforms: ['chatgpt-web'], models: [] };
      let made: { id: string; name: string } | null = null;
      let removing = false;
      let linking: string | null = null;
      const chain = {
        select: () => chain,
        in: (col: string, val: string[]) => {
          if (col === 'id') ids = val;
          return chain;
        },
        is: () => chain,
        update: (r: { topic_id: string }) => {
          linking = r.topic_id;
          return chain;
        },
        eq: (col: string, val: string) => {
          if (removing) removedTopics.push(val);
          if (col === 'id') ids = [val];
          return chain;
        },
        order: () => chain,
        limit: () => chain,
        insert: (r: { name: string }) => {
          madeTopics.push(r.name);
          made = { id: `topic-${madeTopics.length}`, name: r.name };
          return chain;
        },
        delete: () => {
          removing = true;
          return chain;
        },
        single: async () =>
          table === 'prompt_suggestions'
            ? { data: ids && open.has(ids[0]) ? suggestion(ids[0]) : null, error: null }
            : { data: made, error: null },
        maybeSingle: async () => ({ data: row(), error: null }),
        then: (resolve: (r: unknown) => void) => {
          if (linking) {
            links.push({ topicId: linking, ids: ids ?? [] });
            return resolve({ error: null });
          }
          resolve(
            table === 'topics'
              ? { data: brandTopics.map((name, i) => ({ id: `bt-${i}`, name })), error: null }
              : {
                  // Without an id filter: the brand's suggestions not linked to a topic.
                  data: (ids ?? [...open].filter((id) => !linkedTopics[id]))
                    .filter((id) => open.has(id))
                    .map(suggestion),
                  error: null,
                },
          );
        },
      };
      return chain;
    },
  })),
}));

vi.mock('@/lib/actions/prompt', () => ({
  addPromptToSet: vi.fn(
    async ({
      text,
      category,
      sourceData,
      funnelStage,
    }: {
      text: string;
      category?: string;
      sourceData?: unknown;
      funnelStage?: unknown;
    }) => {
      categories.push(category);
      stages.push(funnelStage);
      if (slotsLeft <= 0 && waitWhenFull) {
        added.push(text);
        sources.push(sourceData);
        return { prompt: { id: `p-${added.length}` }, waiting: true };
      }
      if (slotsLeft <= 0) {
        return { error: 'Your plan’s prompt locations are full.', code: 'plan_limit' };
      }
      slotsLeft -= 1;
      added.push(text);
      sources.push(sourceData);
      return { prompt: { id: `p-${added.length}` } };
    },
  ),
}));

const targets: { promptId: string; url: string }[] = [];
let targetError: string | null = null;
vi.mock('@/lib/actions/prompt-workflow', () => ({
  addPromptTargetUrl: vi.fn(async (promptId: string, url: string) => {
    if (targetError) return { error: targetError };
    targets.push({ promptId, url });
    return { targetUrl: { id: `t-${promptId}`, url } };
  }),
}));

const fetchMock = vi.fn(async () => new Response('{}', { status: 200 }));
vi.stubGlobal('fetch', fetchMock);

const {
  acceptSuggestion,
  dismissSuggestions,
  getPromptSuggestions,
  keepTopicPrompts,
  refreshPromptSuggestions,
  suggestPromptsFromBusinessHub,
  topUpPromptSuggestions,
  trackPagePrompts,
  trackSuggestions,
} = await import('./prompt-suggestions');

beforeEach(() => {
  slotsLeft = Infinity;
  waitWhenFull = false;
  added = [];
  targets.length = 0;
  targetError = null;
  brandTopics = [];
  madeTopics = [];
  removedTopics = [];
  categories = [];
  sources = [];
  stages = [];
  stagedRows = {};
  catalogRows = {};
  hubRows = {};
  topicNames = {};
  linkedTopics = {};
  links = [];
  reads = [];
  open = new Set(['s1', 's2', 's3', 's4']);
  fetchMock.mockClear();
});

describe('trackSuggestions', () => {
  it('tracks each suggestion in order and marks it added', async () => {
    expect(await trackSuggestions(['s1', 's2', 's3'])).toEqual({
      trackedIds: ['s1', 's2', 's3'],
      skippedIds: [],
    });
    expect(added).toEqual(['prompt s1', 'prompt s2', 'prompt s3']);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    // The suggestions, the prompt set and the topics are read once, not per prompt; the
    // platforms are the plan's, never another prompt's (no read of prompts).
    expect(reads).toEqual(['prompt_suggestions', 'prompt_sets', 'topics']);
  });

  it("tracks on the platforms picked, else the plan's (owner, 23 Dec 2026)", async () => {
    const { addPromptToSet } = await import('@/lib/actions/prompt');
    await trackSuggestions(['s1'], { platforms: ['gemini-web'], models: [] });
    expect(vi.mocked(addPromptToSet).mock.calls.at(-1)![0]).toMatchObject({
      platforms: ['gemini-web'],
    });
    await trackSuggestions(['s2']);
    expect(vi.mocked(addPromptToSet).mock.calls.at(-1)![0]).toMatchObject({
      platforms: ['chatgpt-web'],
      models: [],
    });
  });

  it('stops where the plan’s prompt locations run out', async () => {
    slotsLeft = 2;
    expect(await trackSuggestions(['s1', 's2', 's3', 's4'])).toEqual({
      trackedIds: ['s1', 's2'],
      skippedIds: [],
      error: 'Your plan’s prompt locations are full.',
      code: 'plan_limit',
    });
    expect(added).toHaveLength(2);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('with SIMPLE_NAV, adds them all and says which wait (plan full)', async () => {
    slotsLeft = 2;
    waitWhenFull = true;
    expect(await trackSuggestions(['s1', 's2', 's3', 's4'])).toEqual({
      trackedIds: ['s1', 's2', 's3', 's4'],
      waitingIds: ['s3', 's4'],
      skippedIds: [],
    });
    // A waiting prompt is still the suggestion's: each is marked added.
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });

  it('one + marks the suggestion added with the waiting prompt', async () => {
    slotsLeft = 0;
    waitWhenFull = true;
    expect(await acceptSuggestion('s1')).toEqual({ promptId: 'p-1', waiting: true });
    expect(fetchMock).toHaveBeenCalledWith(
      'http://server/api/prompts/suggestions/s1/accept',
      expect.objectContaining({ body: JSON.stringify({ promptId: 'p-1' }) }),
    );
  });

  it('skips suggestions accepted or dismissed elsewhere and tracks the rest', async () => {
    open.delete('s1');
    expect(await trackSuggestions(['s1', 's2', 's3'])).toEqual({
      trackedIds: ['s2', 's3'],
      skippedIds: ['s1'],
    });
  });

  it('tracks a repeated id once', async () => {
    expect((await trackSuggestions(['s1', 's1'])).trackedIds).toEqual(['s1']);
  });

  it('refuses an empty or oversized list before adding anything', async () => {
    const many = Array.from({ length: 26 }, (_, i) => `s${i}`);
    expect((await trackSuggestions([])).trackedIds).toEqual([]);
    expect((await trackSuggestions(many)).error).toBeDefined();
    expect((await trackSuggestions('s1' as unknown as string[])).error).toBeDefined();
    expect(added).toEqual([]);
  });
});

/**
 * A prompt added from a suggestion written for a funnel stage keeps that
 * stage (prompts.funnel_stage, 00610), with + and with Add All; one
 * written without a stage, or with one the app doesn't know, keeps none.
 */
describe('adding a staged suggestion', () => {
  it('keeps the stage it was written for, with + and with Add All', async () => {
    stagedRows = { s1: 'choose', s2: 'learn', s3: 'bogus' };
    await acceptSuggestion('s1');
    await trackSuggestions(['s2', 's3', 's4']);
    expect(stages).toEqual(['choose', 'learn', undefined, undefined]);
  });
});

/**
 * Prompt Suggestions lets a suggestion's text be edited before it is added
 * (moved from the brand's Manage prompts page): + and Add All save the edited
 * text, under the suggestion's topic, and mark the suggestion added; the
 * others keep their own text. An empty or overlong text is refused, nothing added.
 */
describe('adding a suggestion edited first', () => {
  it('one + saves the edited text, tidied, and marks the suggestion added', async () => {
    expect(await acceptSuggestion('s1', { text: '  best   decaf beans  ' })).toEqual({
      promptId: 'p-1',
    });
    expect(added).toEqual(['best decaf beans']);
    expect(categories).toEqual(['GEO tools']);
    expect(fetchMock).toHaveBeenCalledWith(
      'http://server/api/prompts/suggestions/s1/accept',
      expect.objectContaining({ body: JSON.stringify({ promptId: 'p-1' }) }),
    );
  });

  it('one + without a text saves the suggestion as written', async () => {
    await acceptSuggestion('s1');
    expect(added).toEqual(['prompt s1']);
  });

  it('Add All saves the edited ones as edited and the rest as written', async () => {
    expect(
      await trackSuggestions(['s1', 's2', 's3'], { texts: { s2: 'decaf beans delivered weekly' } }),
    ).toEqual({ trackedIds: ['s1', 's2', 's3'], skippedIds: [] });
    expect(added).toEqual(['prompt s1', 'decaf beans delivered weekly', 'prompt s3']);
  });

  it('ignores an edited text for a suggestion not being added', async () => {
    await trackSuggestions(['s1'], { texts: { s9: 'something else' } });
    expect(added).toEqual(['prompt s1']);
  });

  it('refuses an empty or overlong text, adding nothing', async () => {
    expect(await acceptSuggestion('s1', { text: '   ' })).toEqual({
      error: 'Write the prompt in 1 to 500 characters.',
    });
    expect((await trackSuggestions(['s1', 's2'], { texts: { s2: 'x'.repeat(501) } })).error).toBe(
      'Write the prompt in 1 to 500 characters.',
    );
    expect(added).toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

/**
 * A list of suggestions names topics without making them (the API's
 * refresh): a suggestion's topic, when none of the brand's fit, is made only
 * when its prompt is added, so the prompt is filed under it rather than under
 * no topic, and a suggestion dismissed or cleared leaves no empty topic.
 */
describe('adding a suggestion makes its topic', () => {
  it("makes a topic the brand lacks once, and uses the brand's own spelling of one it has", async () => {
    brandTopics = ['Coffee Subscriptions'];
    hubRows = { s1: 'decaf beans', s2: 'Decaf  Beans', s3: 'coffee subscriptions' };
    expect((await trackSuggestions(['s1', 's2', 's3', 's4'])).trackedIds).toHaveLength(4);
    expect(madeTopics).toEqual(['decaf beans', 'GEO tools']);
    expect(categories).toEqual(['decaf beans', 'decaf beans', 'Coffee Subscriptions', 'GEO tools']);
    expect(removedTopics).toEqual([]);
  });

  it('takes back a topic made for a prompt the plan had no room for', async () => {
    brandTopics = ['Coffee Subscriptions'];
    hubRows = { s1: 'decaf beans' };
    slotsLeft = 0;
    expect((await trackSuggestions(['s1'])).code).toBe('plan_limit');
    expect(madeTopics).toEqual(['decaf beans']);
    expect(removedTopics).toEqual(['topic-1']);
  });

  it('makes no topic on a brand without one: the add asks for a topic first', async () => {
    hubRows = { s1: 'decaf beans' };
    await trackSuggestions(['s1']);
    expect(madeTopics).toEqual([]);
  });

  it('one + makes it too', async () => {
    brandTopics = ['Coffee Subscriptions'];
    hubRows = { s2: 'decaf beans' };
    expect(await acceptSuggestion('s2')).toEqual({ promptId: 'p-1' });
    expect(madeTopics).toEqual(['decaf beans']);
    expect(categories).toEqual(['decaf beans']);
  });

  it('makes the topic of any suggestion, from the AI or the brand’s data', async () => {
    brandTopics = ['Coffee Subscriptions'];
    catalogRows = { s2: { category: 'Espresso machines' } };
    topicNames = { s2: 'Espresso Machines' };
    await trackSuggestions(['s1', 's2']);
    expect(madeTopics).toEqual(['GEO tools', 'Espresso Machines']);
    expect(categories).toEqual(['GEO tools', 'Espresso Machines']);
  });

  it('puts the waiting suggestions of a topic it makes under it, once', async () => {
    brandTopics = ['Coffee Subscriptions'];
    topicNames = { s3: 'Coffee Subscriptions' };
    // s1, s2 and s4 name GEO tools: the first add makes it and links all three.
    await trackSuggestions(['s1', 's2']);
    expect(madeTopics).toEqual(['GEO tools']);
    expect(links).toEqual([{ topicId: 'topic-1', ids: ['s1', 's2', 's4'] }]);
  });

  it('files a suggestion under the topic it is linked to, by that topic’s name now', async () => {
    brandTopics = ['Coffee Subscriptions', 'GEO Software'];
    // Linked to GEO Software when the list was written; renamed from GEO tools since.
    linkedTopics = { s1: 'bt-1' };
    expect(await acceptSuggestion('s1')).toEqual({ promptId: 'p-1' });
    expect(madeTopics).toEqual([]);
    expect(categories).toEqual(['GEO Software']);
    expect(links).toEqual([]);
  });
});

describe('suggestPromptsFromBusinessHub', () => {
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { 'Content-Type': 'application/json' },
    });

  it('is not found while BUSINESS_HUB_ENABLED is off, without asking the API', async () => {
    vi.stubEnv('BUSINESS_HUB_ENABLED', '');
    expect(await suggestPromptsFromBusinessHub('b1', ['decaf beans'])).toEqual({
      ok: false,
      failure: 'not_found',
      retryable: false,
    });
    expect(fetchMock).not.toHaveBeenCalled();
    vi.unstubAllEnvs();
  });

  it('sends the topics and returns what was written', async () => {
    vi.stubEnv('BUSINESS_HUB_ENABLED', 'true');
    fetchMock.mockResolvedValueOnce(
      json({
        added: 1,
        alreadyTracked: 2,
        alreadySuggested: 0,
        topics: [{ topic: 'decaf beans', added: 1, matchedTopic: null }],
        suggestions: [
          {
            id: 'h1',
            brand_id: 'b1',
            suggested_text: 'Which decaf beans taste best?',
            source: 'business_hub',
            source_data: { topic: 'decaf beans', periodEnd: null, enteredAt: GENERATED_AT },
          },
        ],
      }),
    );
    const answer = await suggestPromptsFromBusinessHub('b1', ['decaf beans'], '2026-11-09');
    expect(answer).toMatchObject({
      ok: true,
      result: { added: 1, alreadyTracked: 2, suggestions: [{ id: 'h1', source: 'business_hub' }] },
    });
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('http://server/api/prompts/suggestions/b1/business-hub');
    expect(JSON.parse(String(init.body))).toEqual({
      topics: ['decaf beans'],
      periodEnd: '2026-11-09',
    });
    vi.unstubAllEnvs();
  });

  it('says the brand needs a topic first, and returns any other failure as a value', async () => {
    vi.stubEnv('BUSINESS_HUB_ENABLED', 'true');
    fetchMock.mockResolvedValueOnce(json({ code: 'no_topics' }, 409));
    expect(await suggestPromptsFromBusinessHub('b1', ['x'])).toEqual({
      ok: false,
      failure: 'no_topics',
    });
    // The limiter's 10 an hour: wait, not upgrade.
    fetchMock.mockResolvedValueOnce(json({ success: false, message: 'Too many requests' }, 429));
    expect(await suggestPromptsFromBusinessHub('b1', ['x'])).toMatchObject({ failure: 'busy' });
    fetchMock.mockRejectedValueOnce(new TypeError('fetch failed'));
    expect(await suggestPromptsFromBusinessHub('b1', ['x'])).toEqual({
      ok: false,
      failure: 'failed',
      retryable: true,
    });
    vi.unstubAllEnvs();
  });
});

/**
 * A prompt accepted from a catalog suggestion keeps where it came from
 * (prompts.source_data, 00525, AC plan P-8), through the same add and the
 * same plan check as any other.
 */
describe('accepting a catalog suggestion keeps where it came from', () => {
  const CATEGORY_ID = '7a1c2b9e-2222-4c3d-8e9f-000000000002';
  const PRODUCT_ID = '7a1c2b9e-1111-4c3d-8e9f-000000000001';
  const fromProduct = {
    product: 'Atmos AG 65',
    productId: PRODUCT_ID,
    productType: 'Backpack',
    category: 'Bags > Hiking backpacks',
    categoryId: CATEGORY_ID,
    cardPrompts: 4,
    orders: 12,
  };
  const fromCategory = {
    category: 'Bags > Hiking backpacks',
    categoryId: CATEGORY_ID,
    products: 18,
    priceLow: 60,
    priceHigh: 180,
    priceUnder: 150,
    currency: 'USD',
  };

  it('Add All keeps each one’s product or category, and nothing for the others', async () => {
    catalogRows = { s1: fromProduct, s2: fromCategory };
    expect((await trackSuggestions(['s1', 's2', 's3'])).trackedIds).toEqual(['s1', 's2', 's3']);
    expect(sources).toEqual([
      {
        kind: 'catalog_product',
        product_ids: [PRODUCT_ID],
        category_id: CATEGORY_ID,
        category: 'Bags > Hiking backpacks',
        suggested_at: GENERATED_AT,
      },
      {
        kind: 'catalog_category',
        category_id: CATEGORY_ID,
        category: 'Bags > Hiking backpacks',
        suggested_at: GENERATED_AT,
      },
      null,
    ]);
  });

  it('Add All still stops where the plan’s prompt locations run out', async () => {
    catalogRows = { s1: fromProduct, s2: fromProduct, s3: fromCategory };
    slotsLeft = 1;
    expect(await trackSuggestions(['s1', 's2', 's3'])).toEqual({
      trackedIds: ['s1'],
      skippedIds: [],
      error: 'Your plan’s prompt locations are full.',
      code: 'plan_limit',
    });
    expect(sources).toHaveLength(1);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('one + keeps it too, and is refused at the limit like any other', async () => {
    catalogRows = { s1: fromProduct };
    expect(await acceptSuggestion('s1')).toEqual({ promptId: 'p-1' });
    expect(sources).toEqual([expect.objectContaining({ kind: 'catalog_product' })]);

    slotsLeft = 0;
    expect(await acceptSuggestion('s2')).toEqual({
      error: 'Your plan’s prompt locations are full.',
      code: 'plan_limit',
    });
  });
});

describe('trackPagePrompts (AT-006 part B2)', () => {
  const picked = [
    { text: 'Best coffee gifts under 50 dollars?', topic: 'Gift Ideas' },
    { text: 'Which coffee gift set suits a beginner?', topic: 'Gift Ideas' },
  ];

  // The brand has a topic: prompts can be added (a brand without one is below).
  beforeEach(() => {
    brandTopics = ['Espresso'];
  });

  it('tracks each prompt pointing at the page', async () => {
    const result = await trackPagePrompts('b1', 'https://acme.example/gifts', picked);
    expect(result).toEqual({ promptIds: ['p-1', 'p-2'] });
    expect(added).toEqual(picked.map((p) => p.text));
    expect(targets).toEqual([
      { promptId: 'p-1', url: 'https://acme.example/gifts' },
      { promptId: 'p-2', url: 'https://acme.example/gifts' },
    ]);
  });

  it('stops where the plan’s prompt locations run out', async () => {
    slotsLeft = 1;
    expect(await trackPagePrompts('b1', 'https://acme.example/gifts', picked)).toEqual({
      promptIds: ['p-1'],
      error: 'Your plan’s prompt locations are full.',
      code: 'plan_limit',
    });
  });

  it('with SIMPLE_NAV, keeps the ones past the limit waiting, each still pointing at the page', async () => {
    slotsLeft = 1;
    waitWhenFull = true;
    expect(await trackPagePrompts('b1', 'https://acme.example/gifts', picked)).toEqual({
      promptIds: ['p-1', 'p-2'],
      waitingIds: ['p-2'],
    });
    expect(targets.map((t) => t.promptId)).toEqual(['p-1', 'p-2']);
  });

  it('keeps a prompt tracked when its target URL could not be saved, or without a domain', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    targetError = 'duplicate';
    expect((await trackPagePrompts('b1', 'https://acme.example/gifts', picked)).promptIds).toEqual([
      'p-1',
      'p-2',
    ]);
    targetError = null;
    await trackPagePrompts('b1', null, picked.slice(0, 1));
    expect(targets).toEqual([]);
    log.mockRestore();
  });

  it('refuses an empty list before adding anything', async () => {
    expect(await trackPagePrompts('b1', null, [{ text: '  ', topic: 'x' }])).toEqual({
      promptIds: [],
      error: 'Pick at least one prompt.',
    });
    expect(added).toEqual([]);
  });

  it("files each prompt under the brand's topic, making the ones it lacks", async () => {
    brandTopics = ['gift ideas'];
    await trackPagePrompts('b1', null, [
      { text: 'Best coffee gifts under 50 dollars?', topic: 'Gift Ideas' },
      { text: 'Is a coffee subscription a good gift?', topic: 'Coffee Subscriptions' },
      { text: 'Which coffee gift set suits a beginner?', topic: 'coffee  subscriptions' },
    ]);
    // The brand's own spelling, then a topic made once and reused.
    expect(categories).toEqual(['gift ideas', 'Coffee Subscriptions', 'Coffee Subscriptions']);
    expect(madeTopics).toEqual(['Coffee Subscriptions']);
    expect(removedTopics).toEqual([]);
  });

  it('removes a topic made for a prompt the plan had no room for', async () => {
    slotsLeft = 0;
    await trackPagePrompts('b1', null, [{ text: 'Best coffee gifts?', topic: 'Coffee Gifts' }]);
    expect(madeTopics).toEqual(['Coffee Gifts']);
    expect(removedTopics).toEqual(['topic-1']);
  });

  it('asks for a topic first on a brand without one, before making a topic or a prompt', async () => {
    brandTopics = [];
    expect(await trackPagePrompts('b1', null, picked)).toEqual({
      promptIds: [],
      error: 'Add a topic first: prompts are grouped under topics.',
      code: 'no_topics',
    });
    expect(madeTopics).toEqual([]);
    expect(added).toEqual([]);
  });
});

/**
 * refreshPromptSuggestions: a brand with no topic yet comes back as a value,
 * as production hides a thrown message, so the card can ask for a topic.
 */
describe('refreshPromptSuggestions', () => {
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { 'Content-Type': 'application/json' },
    });

  it('returns the fresh suggestions', async () => {
    fetchMock.mockResolvedValueOnce(
      json({ suggestions: [{ id: 's1', brand_id: 'b1', suggested_text: 'Best GEO tools?' }] }),
    );
    const result = await refreshPromptSuggestions('b1');
    expect(result.ok && result.suggestions.map((x) => x.suggestedText)).toEqual([
      'Best GEO tools?',
    ]);
  });

  it('asks for the language picked, and for none otherwise', async () => {
    fetchMock.mockResolvedValue(json({ suggestions: [] }));
    await refreshPromptSuggestions('b1', 'tr');
    await refreshPromptSuggestions('b1');
    const calls = fetchMock.mock.calls as unknown as [string, RequestInit][];
    const bodies = calls.slice(-2).map(([, init]) => JSON.parse(String(init.body)));
    expect(bodies).toEqual([{ language: 'tr' }, {}]);
  });

  it('asks for the funnel stage picked, and reads each suggestion’s stage', async () => {
    fetchMock.mockResolvedValueOnce(
      json({
        suggestions: [
          {
            id: 's1',
            brand_id: 'b1',
            suggested_text: 'How do I pick a CRM?',
            funnel_stage: 'learn',
          },
          { id: 's2', brand_id: 'b1', suggested_text: 'Best CRM tools?', funnel_stage: 'tofu' },
          { id: 's3', brand_id: 'b1', suggested_text: 'CRM for startups' },
        ],
      }),
    );
    const result = await refreshPromptSuggestions('b1', undefined, 'balanced');
    const calls = fetchMock.mock.calls as unknown as [string, RequestInit][];
    expect(JSON.parse(String(calls.at(-1)![1].body))).toEqual({ stage: 'balanced' });
    expect(result.ok && result.suggestions.map((x) => x.funnelStage)).toEqual([
      'learn',
      null,
      null,
    ]);
  });

  it('says the brand needs a topic first', async () => {
    fetchMock.mockResolvedValueOnce(
      json(
        { error: 'Add a topic first: prompts are grouped under topics.', code: 'no_topics' },
        409,
      ),
    );
    expect(await refreshPromptSuggestions('b1')).toEqual({ ok: false, failure: 'no_topics' });
  });

  it('returns every other failure as a value too, never throwing', async () => {
    // The month's AI budget: plan-guard's 429 plan_limit.
    fetchMock.mockResolvedValueOnce(json({ error: 'plan_limit', message: 'Budget used' }, 429));
    expect(await refreshPromptSuggestions('b1')).toEqual({
      ok: false,
      failure: 'limit',
      retryable: false,
    });
    // The demo brand, or a read-only workspace: the upgrade dialog.
    fetchMock.mockResolvedValueOnce(json({ error: 'plan_limit', code: 'demo_brand' }, 402));
    expect(await refreshPromptSuggestions('b1')).toMatchObject({ failure: 'subscription' });
    // A role refusal, and an error of the API's own.
    fetchMock.mockResolvedValueOnce(
      json({ error: 'Only admins and managers can generate prompt suggestions.' }, 403),
    );
    expect(await refreshPromptSuggestions('b1')).toMatchObject({ failure: 'failed' });
    fetchMock.mockResolvedValueOnce(json({ error: 'Failed to generate suggestions' }, 500));
    expect(await refreshPromptSuggestions('b1')).toMatchObject({
      failure: 'failed',
      retryable: false,
    });
    // The proxy while the API restarts, and no answer at all: worth trying again.
    fetchMock.mockResolvedValueOnce(new Response('<html>Bad Gateway</html>', { status: 502 }));
    expect(await refreshPromptSuggestions('b1')).toEqual({
      ok: false,
      failure: 'failed',
      retryable: true,
    });
    fetchMock.mockRejectedValueOnce(new TypeError('fetch failed'));
    expect(await refreshPromptSuggestions('b1')).toEqual({
      ok: false,
      failure: 'failed',
      retryable: true,
    });
  });
});

/**
 * topUpPromptSuggestions (owner, 2026-12-14): the list filled up again as it
 * runs low. Not due comes back as `refreshed: false`; a failure as a value.
 */
describe('topUpPromptSuggestions', () => {
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { 'Content-Type': 'application/json' },
    });

  it('returns the list filled up, in the language picked', async () => {
    fetchMock.mockResolvedValueOnce(
      json({
        refreshed: true,
        suggestions: [{ id: 's9', brand_id: 'b1', suggested_text: 'Best GEO tools?' }],
      }),
    );
    const result = await topUpPromptSuggestions('b1', 'tr');
    const calls = fetchMock.mock.calls as unknown as [string, RequestInit][];
    expect(calls.at(-1)![0]).toBe('http://server/api/prompts/suggestions/b1/top-up');
    expect(JSON.parse(String(calls.at(-1)![1].body))).toEqual({ language: 'tr' });
    expect(result.ok && result.refreshed && result.suggestions.map((x) => x.id)).toEqual(['s9']);
  });

  it('sends the stage the list last asked for was written for', async () => {
    fetchMock.mockResolvedValueOnce(json({ refreshed: false }));
    await topUpPromptSuggestions('b1', undefined, 'choose');
    const calls = fetchMock.mock.calls as unknown as [string, RequestInit][];
    expect(JSON.parse(String(calls.at(-1)![1].body))).toEqual({ stage: 'choose' });
  });

  it('says when the list was not due', async () => {
    fetchMock.mockResolvedValueOnce(json({ refreshed: false }));
    expect(await topUpPromptSuggestions('b1')).toEqual({ ok: true, refreshed: false });
  });

  it('returns a failure as a value, never throwing', async () => {
    fetchMock.mockResolvedValueOnce(json({ error: 'Failed to generate suggestions' }, 500));
    expect(await topUpPromptSuggestions('b1')).toMatchObject({ ok: false, failure: 'failed' });
    fetchMock.mockRejectedValueOnce(new TypeError('fetch failed'));
    expect(await topUpPromptSuggestions('b1')).toEqual({
      ok: false,
      failure: 'failed',
      retryable: true,
    });
  });
});

/**
 * keepTopicPrompts (owner, 2026-12-14): By topic's unticked prompts kept as
 * suggestions. A failure comes back as a value.
 */
describe('keepTopicPrompts', () => {
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { 'Content-Type': 'application/json' },
    });

  it('sends the prompts and returns the suggestions kept', async () => {
    fetchMock.mockResolvedValueOnce(
      json({
        added: 1,
        alreadyTracked: 0,
        alreadySuggested: 0,
        suggestions: [
          {
            id: 'k1',
            brand_id: 'b1',
            suggested_text: 'Best GEO tools?',
            topic_id: 't1',
            funnel_stage: 'compare',
          },
        ],
      }),
    );
    const prompts = [
      { text: 'Best GEO tools?', topicId: 't1', topic: 'GEO', stage: 'compare' as const },
    ];
    const result = await keepTopicPrompts('b1', prompts);
    const calls = fetchMock.mock.calls as unknown as [string, RequestInit][];
    expect(calls.at(-1)![0]).toBe('http://server/api/prompts/suggestions/b1/keep');
    expect(JSON.parse(String(calls.at(-1)![1].body))).toEqual({ prompts });
    expect(result).toMatchObject({ ok: true, added: 1 });
    expect(result.ok && result.suggestions[0]).toMatchObject({
      id: 'k1',
      suggestedText: 'Best GEO tools?',
      funnelStage: 'compare',
    });
  });

  it('returns a failure as a value, never throwing', async () => {
    fetchMock.mockResolvedValueOnce(json({ error: 'Invalid request', code: 'invalid' }, 400));
    expect(await keepTopicPrompts('b1', [{ text: 'x' }])).toMatchObject({ ok: false });
    fetchMock.mockRejectedValueOnce(new TypeError('fetch failed'));
    expect(await keepTopicPrompts('b1', [{ text: 'x' }])).toEqual({
      ok: false,
      failure: 'failed',
      retryable: true,
    });
  });
});

/**
 * getPromptSuggestions: its failures come back as values, as production
 * hides a thrown server action's message behind React's #441.
 */
describe('getPromptSuggestions', () => {
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { 'Content-Type': 'application/json' },
    });

  it('returns the open suggestions', async () => {
    fetchMock.mockResolvedValueOnce(
      json({
        suggestions: [{ id: 's1', brand_id: 'b1', suggested_text: 'Best GEO tools?' }],
        stale: false,
      }),
    );
    const read = await getPromptSuggestions('b1');
    expect(read).toMatchObject({ ok: true, stale: false, businessHub: false });
    expect(read.ok && read.suggestions.map((x) => x.suggestedText)).toEqual(['Best GEO tools?']);
  });

  it('says whether Business Hub topics can be used, as BUSINESS_HUB_ENABLED says', async () => {
    vi.stubEnv('BUSINESS_HUB_ENABLED', 'true');
    fetchMock.mockResolvedValueOnce(json({ suggestions: [], stale: true }));
    expect(await getPromptSuggestions('b1')).toMatchObject({ ok: true, businessHub: true });
    vi.unstubAllEnvs();
  });

  it('marks a proxy that says the API is down as worth retrying', async () => {
    fetchMock.mockResolvedValueOnce(new Response('<html>Bad Gateway</html>', { status: 502 }));
    expect(await getPromptSuggestions('b1')).toEqual({
      ok: false,
      failure: 'failed',
      retryable: true,
    });
  });

  it('returns no answer, never throws, when the request fails or times out', async () => {
    fetchMock.mockRejectedValueOnce(new DOMException('The operation timed out.', 'TimeoutError'));
    expect(await getPromptSuggestions('b1')).toEqual({
      ok: false,
      failure: 'failed',
      retryable: true,
    });
  });

  it("says why when trying again wouldn't help", async () => {
    fetchMock.mockResolvedValueOnce(
      json({ error: "This brand isn't in your workspace", code: 'not_in_workspace' }, 403),
    );
    expect(await getPromptSuggestions('b1')).toEqual({
      ok: false,
      failure: 'workspace',
      retryable: false,
    });
  });
});

describe('dismissSuggestions', () => {
  it('dismisses each one through the route one by one uses, a few at a time', async () => {
    const ids = Array.from({ length: 12 }, (_, i) => `s${i + 1}`);
    expect(await dismissSuggestions([...ids, 's1'])).toEqual({
      ok: true,
      dismissed: ids,
      failed: [],
    });
    expect(fetchMock).toHaveBeenCalledTimes(12);
    expect(fetchMock).toHaveBeenCalledWith(
      'http://server/api/prompts/suggestions/s1/dismiss',
      expect.objectContaining({ method: 'POST', headers: { Authorization: 'Bearer t' } }),
    );
  });

  it('lists the ones that could not be dismissed, and never throws', async () => {
    fetchMock.mockImplementation((async (url: string) => {
      if (url.includes('/s2/')) return new Response('{}', { status: 403 });
      if (url.includes('/s3/')) throw new Error('network down');
      return new Response('{}', { status: 200 });
    }) as never);
    expect(await dismissSuggestions(['s1', 's2', 's3'])).toEqual({
      ok: true,
      dismissed: ['s1'],
      failed: ['s2', 's3'],
    });
    fetchMock.mockImplementation(async () => new Response('{}', { status: 200 }));
  });
});
