import { beforeEach, describe, expect, it, vi } from 'vitest';

// "+ New" at one funnel stage (owner, 2026-12-13): only the needs whose
// question is at that stage are written for, the model is told the stage,
// and the new opportunity keeps its question's intent, so the list's stage
// label and filter show it. The database and the model are fakes.

const db = vi.hoisted(() => ({
  tables: /** @type {Record<string, object[]>} */ ({}),
  inserted: /** @type {object[]} */ ([]),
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
  loadClusterOpportunities: async () => [],
  loadOpportunityBaskets: async () => [],
}));
// A brand with weeks of answers: its ranking is firm (opportunity-preview.js).
vi.mock('./brand-answer-days.js', async (importOriginal) => ({
  ...(await importOriginal()),
  loadBrandAnswerDays: async () => ({
    days: 30,
    need: 7,
    firm: true,
    cells: 1,
    prompts: new Map(),
  }),
}));
vi.mock('./plan-guard.js', () => ({
  claimOpportunitySlots: async () => ({ unlimited: true, ids: [] }),
  linkOpportunitySlots: async () => {},
  releaseOpportunitySlots: async () => {},
}));

const { opportunityStageInstruction, stageOfIntent } = await import('./opportunity-stage.js');
const { generateContentOpportunities } = await import('./opportunity-generator.js');

describe('stageOfIntent', () => {
  it('reads the stage of each intent, and none for one no stage holds', () => {
    expect(stageOfIntent('how-to')).toBe('learn');
    expect(stageOfIntent('vs-review')).toBe('compare');
    expect(stageOfIntent('recommendation')).toBe('choose');
    expect(stageOfIntent('other')).toBeNull();
    expect(stageOfIntent(undefined)).toBeNull();
  });
});

describe('opportunityStageInstruction', () => {
  it('names the stage, and nothing without one', () => {
    expect(opportunityStageInstruction('compare')).toContain('COMPARE (middle of the funnel)');
    expect(opportunityStageInstruction(null)).toBe('');
  });
});

describe('generateContentOpportunities at a stage', () => {
  beforeEach(() => {
    db.inserted = [];
    ai.generateObject.mockReset();
    db.tables = {
      brands: [
        {
          id: 'brand-1',
          name: 'Acme',
          industry: 'saas',
          language: 'en',
          organization_id: 'org-1',
          site_type: 'b2b',
          shopping_mode_enabled: false,
        },
      ],
      topics: [],
      prompts: [
        { id: 'p1', text: 'Acme vs Globex for answer tracking?' },
        { id: 'p2', text: 'How do I track my brand in AI answers?' },
      ],
      prompt_volumes: [
        { prompt_id: 'p1', est_ai_volume: 900, intent: 'vs-review', keywords: [] },
        { prompt_id: 'p2', est_ai_volume: 100, intent: 'how-to', keywords: [] },
      ],
      __metrics: [
        { prompt_id: 'p1', cells: 4, visibility: 0, top_competitor_visibility: 60 },
        { prompt_id: 'p2', cells: 4, visibility: 0, top_competitor_visibility: 60 },
      ],
      __clusters: [
        {
          id: 'c1',
          topic_id: null,
          label: 'Acme vs Globex',
          primary_intent: 'compare',
          prompt_ids: ['p1'],
        },
        {
          id: 'c2',
          topic_id: null,
          label: 'Tracking how-to',
          primary_intent: 'learn',
          prompt_ids: ['p2'],
        },
      ],
      site_pages: [],
    };
  });

  const answer = (count) => ({
    object: {
      opportunities: Array.from({ length: count }, (_, i) => ({
        clusterIndex: i,
        sameAs: null,
        title: [
          'Compare Acme with Globex for answer tracking',
          'A beginner guide to brand tracking in AI',
        ][i],
        description: 'People ask this and the brand has no page for it.',
        type: 'owned',
        impact: 'high',
        decision: 'create',
        pageIndexes: [],
        assetType: 'blog_post',
        supportingAssets: [],
      })),
    },
  });

  it("writes only for the stage's needs, tells the model the stage, and keeps the intent", async () => {
    ai.generateObject.mockResolvedValueOnce(answer(1));
    const result = await generateContentOpportunities('brand-1', { count: 2, stage: 'learn' });

    const { prompt } = ai.generateObject.mock.calls.at(-1)[0];
    expect(prompt).toContain('LEARN (top of the funnel)');
    expect(prompt).toContain('Tracking how-to');
    expect(prompt).not.toContain('Acme vs Globex');
    expect(result.scope).toMatchObject({ needs: 1 });
    expect(db.inserted).toHaveLength(1);
    expect(db.inserted[0]).toMatchObject({ cluster_id: 'c2', source_data: { intent: 'how-to' } });
  });

  it('leaves a request with no stage as it was', async () => {
    ai.generateObject.mockResolvedValueOnce(answer(2));
    await generateContentOpportunities('brand-1', { count: 2 });

    const { prompt } = ai.generateObject.mock.calls.at(-1)[0];
    expect(prompt).not.toContain('stage of the buyer');
    expect(prompt).toContain('Tracking how-to');
    expect(prompt).toContain('Acme vs Globex');
    expect(db.inserted.map((row) => row.source_data.intent).sort()).toEqual([
      'how-to',
      'vs-review',
    ]);
  });
});
