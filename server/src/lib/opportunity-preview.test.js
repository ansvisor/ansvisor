import { beforeEach, describe, expect, it, vi } from 'vitest';

// Preview → Firm (Action Center maturity plan, PR 5): the pure parts, and the
// reads and writes against a fake database that records what it was asked.

const db = vi.hoisted(() => ({
  tables: /** @type {Record<string, object[]>} */ ({}),
  updates: /** @type {{ table: string, values: object, filters: object[] }[]} */ ([]),
  queries: /** @type {{ table: string, filters: object[] }[]} */ ([]),
  answerDays: null,
}));

vi.mock('../config/supabase.js', () => {
  const builder = (table) => {
    const filters = [];
    let update = null;
    let head = false;
    const rows = () => db.tables[table] ?? [];
    const result = () => {
      if (update) {
        db.updates.push({ table, values: update, filters });
        return { data: null, error: null };
      }
      db.queries.push({ table, filters });
      return head ? { count: rows().length, error: null } : { data: rows(), error: null };
    };
    const b = new Proxy(
      {},
      {
        get(_, prop) {
          if (prop === 'then') return (res, rej) => Promise.resolve(result()).then(res, rej);
          if (prop === 'select') {
            return (_columns, opts) => {
              head = !!opts?.head;
              return b;
            };
          }
          if (prop === 'update') {
            return (values) => {
              update = values;
              return b;
            };
          }
          return (...args) => {
            filters.push([prop, ...args]);
            return b;
          };
        },
      },
    );
    return b;
  };
  return { default: { from: builder } };
});
vi.mock('./brand-answer-days.js', async (importOriginal) => ({
  ...(await importOriginal()),
  loadBrandAnswerDays: async () => db.answerDays,
}));

const {
  ANSWER_FIELDS,
  FIRMED_NOTICE_DAYS,
  PREVIEW_WEIGHTS,
  SUGGESTION_SHARED_WORDS,
  firmUpPreviews,
  firmedSource,
  isPreview,
  loadOpportunityMaturity,
  maturityNotice,
  opportunityMaturity,
  previewComponents,
  previewMark,
  previewScore,
  previewSource,
  rankMoves,
  suggestedDemand,
} = await import('./opportunity-preview.js');

const NOW = Date.parse('2026-12-10T09:00:00Z');
const DAY = 86_400_000;

describe('opportunityMaturity', () => {
  it('is a preview while the answers are short and nothing was ranked on them', () => {
    expect(opportunityMaturity({ answerDays: { firm: false }, rankedOnAnswers: false })).toBe(
      'preview',
    );
  });

  it('is firm once every prompt × platform has a week of answers', () => {
    expect(opportunityMaturity({ answerDays: { firm: true }, rankedOnAnswers: false })).toBe(
      'firm',
    );
  });

  it('stays firm for a brand already ranked on answers when it adds a prompt', () => {
    expect(opportunityMaturity({ answerDays: { firm: false }, rankedOnAnswers: true })).toBe(
      'firm',
    );
  });

  it('is firm when the answer days could not be read, as generation always was', () => {
    expect(opportunityMaturity({ answerDays: null, rankedOnAnswers: false })).toBe('firm');
  });
});

describe('isPreview', () => {
  it('reads the mark on a stored row or a row read with it', () => {
    expect(isPreview({ source_data: { preview: { answerDays: 1 } } })).toBe(true);
    expect(isPreview({ preview: { answerDays: 1 } })).toBe(true);
    expect(isPreview({ preview: null, source_data: {} })).toBe(false);
    expect(isPreview({ source_data: { firmed: { at: 'x' } } })).toBe(false);
  });
});

describe('suggestedDemand', () => {
  const clusters = [
    {
      id: 'c1',
      topic_id: 't1',
      label: 'Onboarding checklist for new hires',
      promptTexts: ['best onboarding checklist template for new hires'],
    },
    {
      id: 'c2',
      topic_id: 't2',
      label: 'Payroll software comparison',
      promptTexts: ['compare payroll software for small teams'],
    },
  ];

  it("gives a suggestion's demand to the need it shares the most words with", () => {
    const demand = suggestedDemand(clusters, [
      { suggested_text: 'onboarding checklist for remote hires', topic_id: 't1', est_volume: 400 },
      { suggested_text: 'payroll software with time tracking', topic_id: null, est_volume: 250 },
      { suggested_text: 'payroll software pricing', topic_id: 't2', est_volume: null },
    ]);
    expect(Object.fromEntries(demand)).toEqual({
      c1: { count: 1, volume: 400 },
      c2: { count: 2, volume: 250 },
    });
  });

  it('needs shared words, and keeps to its topic', () => {
    expect(SUGGESTION_SHARED_WORDS).toBe(2);
    const demand = suggestedDemand(clusters, [
      { suggested_text: 'onboarding', topic_id: 't1', est_volume: 900 },
      { suggested_text: 'onboarding checklist for new hires', topic_id: 't2', est_volume: 900 },
    ]);
    expect(demand.size).toBe(0);
  });
});

describe('previewComponents and previewScore', () => {
  const base = { demand: 10_000, intent: 'comparison', tested: 0, topCompetitorVisibility: 0 };

  it('weighs demand first, with the suggested prompts about the need', () => {
    expect(PREVIEW_WEIGHTS).toEqual({ demand: 70, earlyCitations: 20, intent: 10 });
    const alone = previewComponents(base, undefined);
    const withSuggestions = previewComponents(base, { count: 3, volume: 90_000 });
    expect(withSuggestions.demand).toBeGreaterThan(alone.demand);
    expect(alone).toMatchObject({ earlyCitations: 0, intent: 100 });
    expect(previewScore(withSuggestions)).toBeGreaterThan(previewScore(alone));
  });

  it('counts a competitor in the first answers only when there are answers', () => {
    expect(previewComponents({ ...base, topCompetitorVisibility: 40 }).earlyCitations).toBe(0);
    expect(
      previewComponents({ ...base, tested: 2, topCompetitorVisibility: 40 }).earlyCitations,
    ).toBe(40);
  });

  it('ranks a need with more demand above one with less', () => {
    const high = previewScore(previewComponents({ ...base, demand: 50_000 }));
    const low = previewScore(previewComponents({ ...base, demand: 200 }));
    expect(high).toBeGreaterThan(low);
  });

  it('marks what the preview was made from', () => {
    const { score, mark } = previewMark(base, { count: 2, volume: 300 }, { days: 2, need: 7 });
    expect(score).toBe(previewScore(mark.components));
    expect(mark).toMatchObject({ answerDays: 2, need: 7, suggestions: 2 });
  });
});

describe('previewSource', () => {
  it('leaves out the figures answers give, and an empty competitor list', () => {
    const sd = previewSource(
      {
        promptText: 'q',
        visibilityScore: 0,
        topCompetitorVisibility: 0,
        competitorGap: 0,
        scoreComponents: { demand: 1 },
        competitorsCited: [],
        estAiVolume: 500,
      },
      { answerDays: 1 },
    );
    for (const key of ANSWER_FIELDS) expect(sd).not.toHaveProperty(key);
    expect(sd).not.toHaveProperty('competitorsCited');
    expect(sd).toMatchObject({ promptText: 'q', estAiVolume: 500, preview: { answerDays: 1 } });
  });

  it('keeps competitors already cited in the first answers', () => {
    expect(previewSource({ competitorsCited: ['rival.test'] }, {}).competitorsCited).toEqual([
      'rival.test',
    ]);
  });
});

describe('rankMoves', () => {
  it("gives each row its place before and after, ties in the list's id order", () => {
    const moves = rankMoves([
      { id: 'a', before: 90, after: 40 },
      { id: 'b', before: 80, after: 70 },
      { id: 'c', before: 80, after: 75 },
    ]);
    expect(Object.fromEntries(moves)).toEqual({
      a: { from: 1, to: 3 },
      b: { from: 2, to: 2 },
      c: { from: 3, to: 1 },
    });
  });
});

describe('firmedSource', () => {
  it('takes the answer figures, drops the mark and says what changed', () => {
    const sd = firmedSource(
      { promptText: 'q', preview: { answerDays: 6 }, targetPages: [] },
      {
        metrics: {
          visibility: 25,
          topCompetitorVisibility: 60,
          competitorGap: 35,
          competitorsCited: ['rival.test'],
          tested: 4,
          seen: 2,
        },
        components: { demand: 50, visibilityGap: 75, competitorGap: 35, intent: 100 },
      },
      { at: '2026-12-10T09:00:00.000Z', answerDays: 7, move: { from: 2, to: 3 } },
    );
    expect(sd).not.toHaveProperty('preview');
    expect(sd).toMatchObject({
      promptText: 'q',
      targetPages: [],
      visibilityScore: 25,
      competitorGap: 35,
      scoreComponents: { visibilityGap: 75 },
      firmed: {
        at: '2026-12-10T09:00:00.000Z',
        answerDays: 7,
        from: 2,
        to: 3,
        prompts: 4,
        seen: 2,
        competitor: 'rival.test',
      },
    });
  });

  it('records no place for one no longer open', () => {
    const sd = firmedSource(
      {},
      { metrics: { tested: 1, competitorsCited: [] }, components: {} },
      { at: 'x', answerDays: 7 },
    );
    expect(sd.firmed).not.toHaveProperty('from');
    expect(sd.firmed).not.toHaveProperty('competitor');
  });
});

describe('maturityNotice', () => {
  const firmedAt = new Date(NOW - DAY).toISOString();
  const row = (id, title, firmed) => ({ id, title, firmed: { at: firmedAt, ...firmed } });

  it('says how many days of answers a preview has', () => {
    expect(
      maturityNotice({ previews: 3, answerDays: { days: 2, need: 7 }, firmed: [], now: NOW }),
    ).toEqual({ state: 'preview', days: 2, need: 7 });
  });

  it('never says more days than it waits for', () => {
    expect(
      maturityNotice({ previews: 1, answerDays: { days: 9, need: 7 }, firmed: [], now: NOW }),
    ).toMatchObject({ days: 7 });
  });

  it('names what moved after firming up, the biggest move first', () => {
    const notice = maturityNotice({
      previews: 0,
      answerDays: null,
      firmed: [
        row('a', 'Small move', { from: 2, to: 3, prompts: 4, seen: 2 }),
        row('b', 'Big move', { from: 1, to: 4, prompts: 5, seen: 3 }),
        row('c', 'Stayed', { from: 5, to: 5 }),
        row('d', 'Done before', {}),
      ],
      now: NOW,
    });
    expect(notice).toMatchObject({ state: 'firm', need: 7, firmedAt });
    expect(notice.moves.map((m) => m.title)).toEqual(['Big move', 'Small move']);
    expect(notice.moves[0]).toEqual({
      id: 'b',
      title: 'Big move',
      from: 1,
      to: 4,
      prompts: 5,
      seen: 3,
      competitor: null,
    });
  });

  it('says it firmed up with nothing moved as an empty list', () => {
    const notice = maturityNotice({
      previews: 0,
      answerDays: null,
      firmed: [row('c', 'Stayed', { from: 1, to: 1 })],
      now: NOW,
    });
    expect(notice).toMatchObject({ state: 'firm', moves: [] });
  });

  it(`says nothing ${FIRMED_NOTICE_DAYS} days after firming up, or for a brand never in preview`, () => {
    const old = { id: 'a', title: 'Old', firmed: { at: new Date(NOW - 8 * DAY).toISOString() } };
    expect(maturityNotice({ previews: 0, answerDays: null, firmed: [old], now: NOW })).toBeNull();
    expect(maturityNotice({ previews: 0, answerDays: null, firmed: [], now: NOW })).toBeNull();
  });
});

describe('firmUpPreviews', () => {
  beforeEach(() => {
    db.updates = [];
    db.queries = [];
  });

  it('scores each preview on its answers and records the moves of the open ones', async () => {
    db.tables.content_opportunities = [
      {
        id: 'o1',
        status: 'new',
        cluster_id: 'c1',
        related_cluster_ids: [],
        opportunity_score: 80,
        source_data: { preview: { answerDays: 6 }, promptText: 'one' },
      },
      {
        id: 'o2',
        status: 'reviewed',
        cluster_id: 'c2',
        related_cluster_ids: ['c3'],
        opportunity_score: 60,
        source_data: { preview: { answerDays: 6 } },
      },
      {
        id: 'o3',
        status: 'dismissed',
        cluster_id: 'c4',
        related_cluster_ids: [],
        opportunity_score: 70,
        source_data: { preview: { answerDays: 6 } },
      },
    ];
    const scores = { c1: 40, 'c2,c3': 75, c4: 90 };
    const measure = vi.fn((ids) => ({
      score: scores[ids.join(',')],
      metrics: { visibility: 10, tested: 2, seen: 1, competitorsCited: [] },
      components: { demand: 1 },
    }));

    const firmed = await firmUpPreviews('brand-1', {
      measure,
      answerDays: { days: 7 },
      now: NOW,
    });

    expect(firmed).toBe(3);
    expect(measure).toHaveBeenCalledWith(['c2', 'c3']);
    const byId = Object.fromEntries(
      db.updates.map((u) => [u.filters.find((f) => f[1] === 'id')[2], u.values]),
    );
    expect(byId.o1).toMatchObject({
      opportunity_score: 40,
      source_data: { promptText: 'one', firmed: { from: 1, to: 2, answerDays: 7 } },
    });
    expect(byId.o1.source_data).not.toHaveProperty('preview');
    expect(byId.o2.source_data.firmed).toMatchObject({ from: 2, to: 1 });
    // Dismissed: firmed up, with no place in the list.
    expect(byId.o3.source_data.firmed).not.toHaveProperty('from');
    // Each write is held to the brand.
    for (const u of db.updates) expect(u.filters).toContainEqual(['eq', 'brand_id', 'brand-1']);
  });

  it('does nothing without previews', async () => {
    db.tables.content_opportunities = [];
    expect(await firmUpPreviews('brand-1', { measure: vi.fn(), answerDays: { days: 7 } })).toBe(0);
    expect(db.updates).toEqual([]);
  });
});

describe('loadOpportunityMaturity', () => {
  beforeEach(() => {
    db.queries = [];
    db.answerDays = { days: 3, need: 7, firm: false };
  });

  it("reads the answer days while previews are listed, the brand's only", async () => {
    db.tables.content_opportunities = [{ id: 'o1' }, { id: 'o2' }];
    expect(await loadOpportunityMaturity('brand-1', { now: NOW })).toEqual({
      state: 'preview',
      days: 3,
      need: 7,
    });
    for (const q of db.queries) expect(q.filters).toContainEqual(['eq', 'brand_id', 'brand-1']);
  });

  it('says nothing for a brand ranked on answers from the start', async () => {
    db.tables.content_opportunities = [];
    expect(await loadOpportunityMaturity('brand-1', { now: NOW })).toBeNull();
  });
});
