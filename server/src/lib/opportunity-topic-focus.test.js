import { beforeEach, describe, expect, it, vi } from 'vitest';

// A topic-gap request ("Create content" on the Overview's first moves) keeps
// the topic as the subject: the model is told the topic, a page not about it
// isn't offered for a topic the brand isn't seen for, and a title about
// something else isn't saved. The database and the model are fakes.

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

const { mentionsTopic, topicFocusInstruction, topicPages, topicWords } =
  await import('./opportunity-topic-focus.js');
const { generateContentOpportunities } = await import('./opportunity-generator.js');

const TOPIC = '11111111-1111-4111-8111-111111111111';
const TOPIC_NAME = 'Conversational search analytics platforms';
const DRIFTED =
  'Expand the AEO platform page with performance tracking benchmarks for AI Overviews in 2026';

describe('mentionsTopic', () => {
  it('reads the words that carry a topic', () => {
    expect(topicWords(TOPIC_NAME)).toEqual(['conversational', 'search', 'analytics', 'platforms']);
    expect(topicWords('The best of AI visibility')).toEqual(['ai', 'visibility']);
  });

  it('takes a title naming the topic, a plural or a suffix included', () => {
    expect(mentionsTopic('Compare conversational search analytics platforms', TOPIC_NAME)).toBe(
      true,
    );
    expect(mentionsTopic('A guide to conversational search analytics', TOPIC_NAME)).toBe(true);
    expect(mentionsTopic('Conversational search analytics platformları', TOPIC_NAME)).toBe(true);
  });

  it('refuses a title that drifted to another subject', () => {
    expect(mentionsTopic(DRIFTED, TOPIC_NAME)).toBe(false);
  });

  it('holds nothing back for a name with no words', () => {
    expect(mentionsTopic('Anything', '—')).toBe(true);
  });
});

describe('topicPages', () => {
  it('keeps only the pages about the topic', () => {
    const pages = [
      { url: 'https://acme.test/solutions/answer-engine-optimization', title: 'AEO platform' },
      { url: 'https://acme.test/conversational-search-analytics', title: null },
    ];
    expect(topicPages(pages, TOPIC_NAME).map((p) => p.url)).toEqual([
      'https://acme.test/conversational-search-analytics',
    ]);
  });
});

describe('topicFocusInstruction', () => {
  it('names the topic and, when the brand is unseen, asks for a new page', () => {
    const seen = topicFocusInstruction({ name: TOPIC_NAME, unseen: false });
    expect(seen).toContain(`content on the topic "${TOPIC_NAME}"`);
    expect(seen).toContain(`its title names "${TOPIC_NAME}" as written`);
    expect(seen).not.toContain('decide "create"');
    expect(topicFocusInstruction({ name: TOPIC_NAME, unseen: true })).toContain(
      'decide "create", a new page about the topic',
    );
  });
});

describe('generateContentOpportunities for a topic', () => {
  beforeEach(() => {
    db.inserted = [];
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
      topics: [{ id: TOPIC, name: TOPIC_NAME }],
      prompts: [{ id: 'p1', text: 'Which tools benchmark performance tracking for AI answers?' }],
      // The brand is seen in none of the topic's answers; a competitor is.
      __metrics: [{ prompt_id: 'p1', cells: 4, visibility: 0, top_competitor_visibility: 62.6 }],
      __clusters: [
        {
          id: 'c1',
          topic_id: TOPIC,
          label: 'AI answer performance benchmarks',
          primary_intent: 'compare tools',
          prompt_ids: ['p1'],
        },
      ],
      site_pages: [
        {
          url: 'https://acme.test/solutions/answer-engine-optimization',
          title: 'Answer engine optimization platform: performance tracking',
          h1: null,
          description: null,
          lastmod: null,
          ai_citations: 0,
          ga_sessions: 0,
        },
      ],
    };
  });

  const answer = (title, decision = 'create', pageIndexes = []) => ({
    object: {
      opportunities: [
        {
          clusterIndex: 0,
          sameAs: null,
          title,
          description: 'People compare these tools and the brand has no page for it.',
          type: 'owned',
          impact: 'high',
          decision,
          pageIndexes,
          assetType: 'blog_post',
          supportingAssets: [],
        },
      ],
    },
  });

  it('tells the model the topic, and offers no page that is not about it', async () => {
    ai.generateObject.mockResolvedValueOnce(
      answer('Create a guide to conversational search analytics platforms'),
    );
    const result = await generateContentOpportunities('brand-1', { count: 1, topicId: TOPIC });

    const { prompt } = ai.generateObject.mock.calls.at(-1)[0];
    expect(prompt).toContain(`The user asked for content on the topic "${TOPIC_NAME}"`);
    expect(prompt).toContain('decide "create", a new page about the topic');
    expect(prompt).toContain('Brand pages that may cover this need:\nnone found');
    expect(result.opportunityIds).toEqual(['new-1']);
    expect(db.inserted).toHaveLength(1);
    expect(db.inserted[0]).toMatchObject({
      title: 'Create a guide to conversational search analytics platforms',
      decision: 'create',
    });
  });

  it('saves no opportunity whose title drifted off the topic', async () => {
    ai.generateObject.mockResolvedValueOnce(answer(DRIFTED, 'expand', [0]));
    const result = await generateContentOpportunities('brand-1', { count: 1, topicId: TOPIC });
    expect(result.generated).toBe(0);
    expect(result.opportunityIds).toEqual([]);
    expect(db.inserted).toEqual([]);
  });

  it('leaves a request with no topic as it was', async () => {
    ai.generateObject.mockResolvedValueOnce(answer(DRIFTED, 'expand', [0]));
    const result = await generateContentOpportunities('brand-1', { count: 1 });
    const { prompt } = ai.generateObject.mock.calls.at(-1)[0];
    expect(prompt).not.toContain('The user asked for content on the topic');
    expect(prompt).toContain('[P0] Answer engine optimization platform');
    expect(result.opportunityIds).toEqual(['new-1']);
  });
});
