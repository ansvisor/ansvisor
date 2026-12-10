import { beforeEach, describe, expect, it, vi } from 'vitest';

// A brand's first week (opportunity-preview.js): generation writes from
// demand, with needs that have no answers yet, marks what it writes as a
// preview, and tells the model not to guess visibility. Once the answers are
// in, the next run firms the previews up first. The database and the model
// are fakes.

const db = vi.hoisted(() => ({
  tables: /** @type {Record<string, object[]>} */ ({}),
  inserted: /** @type {object[]} */ ([]),
  existing: /** @type {object[]} */ ([]),
  answerDays: /** @type {object | null} */ (null),
}));

vi.mock('../config/supabase.js', () => {
  const builder = (table) => {
    let insertRows = null;
    const result = () =>
      insertRows
        ? { data: insertRows.map((_, i) => ({ id: `new-${i + 1}` })), error: null }
        : { data: db.tables[table] ?? [], error: null };
    const b = new Proxy(
      {},
      {
        get(_, prop) {
          if (prop === 'then') return (res, rej) => Promise.resolve(result()).then(res, rej);
          if (prop === 'single' || prop === 'maybeSingle') {
            return () =>
              Promise.resolve({ data: (db.tables[table] ?? [])[0] ?? null, error: null });
          }
          if (prop === 'insert') {
            return (rows) => {
              insertRows = rows;
              db.inserted.push(...rows);
              return b;
            };
          }
          return () => b;
        },
      },
    );
    return b;
  };
  return { default: { from: builder, rpc: () => builder('__metrics') } };
});
vi.mock('./ai-provider.js', () => ({ resolveModel: () => 'test-model' }));
const ai = vi.hoisted(() => ({ generateObject: vi.fn() }));
vi.mock('ai', () => ({ generateObject: ai.generateObject }));
vi.mock('./prompt-clusters.js', () => ({ loadClusters: async () => db.tables.__clusters }));
vi.mock('./open-opportunities.js', () => ({
  loadClusterOpportunities: async () => db.existing,
  loadOpportunityBaskets: async () => [],
}));
vi.mock('./plan-guard.js', () => ({
  claimOpportunitySlots: async () => ({ unlimited: true, ids: [] }),
  linkOpportunitySlots: async () => {},
  releaseOpportunitySlots: async () => {},
}));
vi.mock('./brand-answer-days.js', async (importOriginal) => ({
  ...(await importOriginal()),
  loadBrandAnswerDays: async () => db.answerDays,
}));
const firmUp = vi.hoisted(() => vi.fn(async () => 1));
vi.mock('./opportunity-preview.js', async (importOriginal) => ({
  ...(await importOriginal()),
  firmUpPreviews: firmUp,
}));

const { generateContentOpportunities, PREVIEW_INSTRUCTION } =
  await import('./opportunity-generator.js');
const { ANSWER_FIELDS } = await import('./opportunity-preview.js');

const brand = (siteType) => ({
  id: 'brand-1',
  name: 'Example',
  industry: null,
  language: 'en',
  organization_id: 'org-1',
  site_type: siteType,
  shopping_mode_enabled: false,
});

const answer = (count) => ({
  object: {
    opportunities: Array.from({ length: count }, (_, i) => ({
      clusterIndex: i,
      sameAs: null,
      title: `Opportunity ${i + 1}`,
      description: 'People ask this and no page answers it yet.',
      type: 'owned',
      impact: 'medium',
      decision: 'create',
      pageIndexes: [],
      assetType: 'blog_post',
      supportingAssets: [],
    })),
  },
});

beforeEach(() => {
  ai.generateObject.mockReset();
  firmUp.mockClear();
  db.inserted = [];
  db.existing = [];
  db.answerDays = { days: 2, need: 7, firm: false, cells: 4, prompts: new Map() };
  db.tables = {
    brands: [brand('b2b')],
    topics: [
      { id: 't1', name: 'Getting started' },
      { id: 't2', name: 'Pricing' },
    ],
    prompts: [
      { id: 'p1', text: 'How do I get started with a setup checklist?' },
      { id: 'p2', text: 'What does a plan cost per month?' },
    ],
    // Demand needs no answers: the first need is asked about far more.
    prompt_volumes: [
      { prompt_id: 'p1', est_ai_volume: 12_000, intent: 'how-to', keywords: [] },
      { prompt_id: 'p2', est_ai_volume: 300, intent: 'how-to', keywords: [] },
    ],
    // No answers yet.
    __metrics: [],
    __clusters: [
      {
        id: 'c-low',
        topic_id: 't2',
        label: 'Plan cost',
        primary_intent: 'price',
        prompt_ids: ['p2'],
      },
      {
        id: 'c-high',
        topic_id: 't1',
        label: 'Setup checklist',
        primary_intent: 'get started',
        prompt_ids: ['p1'],
      },
    ],
  };
});

describe('generateContentOpportunities in the first week', () => {
  it('writes for needs with no answers yet, ranked on demand, marked as a preview', async () => {
    ai.generateObject.mockResolvedValueOnce(answer(2));
    const result = await generateContentOpportunities('brand-1');

    expect(result.generated).toBe(2);
    const { prompt } = ai.generateObject.mock.calls[0][0];
    expect(prompt).toContain(PREVIEW_INSTRUCTION);
    expect(prompt).toContain('Brand visibility: not measured yet');
    // Highest demand first.
    expect(prompt.indexOf('Setup checklist')).toBeLessThan(prompt.indexOf('Plan cost'));

    const [first, second] = db.inserted;
    expect(first.cluster_id).toBe('c-high');
    expect(first.opportunity_score).toBeGreaterThan(second.opportunity_score);
    expect(first.source_data.preview).toMatchObject({ answerDays: 2, need: 7, suggestions: 0 });
    for (const key of ANSWER_FIELDS) expect(first.source_data).not.toHaveProperty(key);
  });

  it('says no need lacks answers, so a request is not turned away', async () => {
    ai.generateObject.mockResolvedValueOnce(answer(1));
    const result = await generateContentOpportunities('brand-1', { count: 1 });
    expect(result.scope).toMatchObject({ needs: 2, noAnswers: 0 });
  });

  it.each([['ecommerce'], ['b2b'], ['b2c'], ['app'], [null]])(
    'reads the same for a %s site: demand, no store words',
    async (siteType) => {
      db.tables.brands = [brand(siteType)];
      ai.generateObject.mockResolvedValueOnce(answer(2));
      await generateContentOpportunities('brand-1');
      const { prompt } = ai.generateObject.mock.calls[0][0];
      expect(prompt).toContain(PREVIEW_INSTRUCTION);
      expect(PREVIEW_INSTRUCTION).not.toMatch(/product|category|cart|shop|store/i);
      expect(db.inserted.every((row) => row.source_data.preview)).toBe(true);
    },
  );
});

describe('generateContentOpportunities after the first week', () => {
  beforeEach(() => {
    db.answerDays = { days: 7, need: 7, firm: true, cells: 4, prompts: new Map() };
    db.tables.__metrics = [
      { prompt_id: 'p1', cells: 14, visibility: 50, top_competitor_visibility: 60 },
      { prompt_id: 'p2', cells: 14, visibility: 0, top_competitor_visibility: 70 },
    ];
  });

  it('firms the previews up before writing more, then ranks on answers', async () => {
    db.existing = [
      {
        id: 'o1',
        status: 'new',
        cluster_id: 'c-high',
        related_cluster_ids: [],
        opportunity_score: 70,
        preview: { answerDays: 6 },
      },
    ];
    ai.generateObject.mockResolvedValueOnce(answer(1));
    await generateContentOpportunities('brand-1');

    expect(firmUp).toHaveBeenCalledTimes(1);
    const [brandId, { measure, answerDays }] = firmUp.mock.calls[0];
    expect(brandId).toBe('brand-1');
    expect(answerDays.firm).toBe(true);
    expect(measure(['c-high']).metrics.visibility).toBe(50);

    const { prompt } = ai.generateObject.mock.calls[0][0];
    expect(prompt).not.toContain(PREVIEW_INSTRUCTION);
    expect(db.inserted[0].cluster_id).toBe('c-low');
    expect(db.inserted[0].source_data).not.toHaveProperty('preview');
    expect(db.inserted[0].source_data.visibilityScore).toBe(0);
  });

  it('has nothing to firm up for a brand ranked on answers from the start', async () => {
    ai.generateObject.mockResolvedValueOnce(answer(2));
    await generateContentOpportunities('brand-1');
    expect(firmUp).not.toHaveBeenCalled();
  });

  it('stays firm when a brand ranked on answers adds a prompt', async () => {
    db.answerDays = { days: 0, need: 7, firm: false, cells: 5, prompts: new Map() };
    db.existing = [
      {
        id: 'o9',
        status: 'done',
        cluster_id: 'c-gone',
        related_cluster_ids: [],
        opportunity_score: 50,
        preview: null,
      },
    ];
    ai.generateObject.mockResolvedValueOnce(answer(2));
    await generateContentOpportunities('brand-1');
    const { prompt } = ai.generateObject.mock.calls[0][0];
    expect(prompt).not.toContain(PREVIEW_INSTRUCTION);
    expect(db.inserted.some((row) => row.source_data.preview)).toBe(false);
  });

  it('goes on as it always has when the answer days cannot be read', async () => {
    db.answerDays = null;
    db.tables.__metrics = [];
    const result = await generateContentOpportunities('brand-1');
    // No answers and no preview: nothing to write from, as before.
    expect(result.generated).toBe(0);
    expect(ai.generateObject).not.toHaveBeenCalled();
  });
});
