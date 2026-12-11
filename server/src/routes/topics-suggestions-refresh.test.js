import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';

/**
 * POST /api/topics/suggestions/:brandId/refresh puts the new batch in before
 * it removes the undecided one, so a failed insert leaves the list as it was
 * rather than empty. An online store's catalog adds its categories no topic
 * covers (AC plan P-8), first, then the topics from the brand's Search
 * Console and GA4 data (topic plan item 4). The model is a stub.
 */

const generateObject = vi.fn();
const getCatalogTopicCandidates = vi.fn();
const getDataTopicCandidates = vi.fn();
let db;

function table(name) {
  let op = 'select';
  let row = null;
  const filters = [];
  const result = () => {
    if (op === 'insert') {
      db.inserts.push(row);
      const error = db.insertErrors.shift() ?? db.insertError;
      if (error) return { data: null, error };
      return { data: row.map((r, i) => ({ id: `new-${i}`, ...r })), error: null };
    }
    if (op === 'delete') {
      db.deletes.push(filters);
      return { data: null, error: null };
    }
    if (name === 'brands') return { data: { name: 'Acme', language: 'en' }, error: null };
    // The brand's topics, which are never suggested again.
    if (name === 'topics') return { data: db.topics, error: null };
    return { data: null, error: null };
  };
  const chain = new Proxy(
    {},
    {
      get: (_t, prop) => {
        if (prop === 'then') {
          return (resolve, reject) => Promise.resolve(result()).then(resolve, reject);
        }
        if (prop === 'single' || prop === 'maybeSingle') return async () => result();
        if (prop === 'insert') {
          return (r) => {
            op = 'insert';
            row = r;
            return chain;
          };
        }
        if (prop === 'delete') {
          return () => {
            op = 'delete';
            return chain;
          };
        }
        if (prop === 'eq' || prop === 'not') {
          return (...args) => {
            filters.push([prop, ...args]);
            return chain;
          };
        }
        return () => chain;
      },
    },
  );
  return chain;
}

let server;
let baseUrl;

beforeEach(async () => {
  vi.clearAllMocks();
  vi.resetModules();
  db = { inserts: [], deletes: [], insertError: null, insertErrors: [], topics: [], fanout: [] };
  getCatalogTopicCandidates.mockResolvedValue([]);
  vi.doMock('../lib/catalog-suggestions.js', () => ({ getCatalogTopicCandidates }));
  getDataTopicCandidates.mockResolvedValue([]);
  vi.doMock('../lib/topic-data-suggestions.js', () => ({ getDataTopicCandidates }));
  generateObject.mockResolvedValue({
    object: { topics: [{ name: 'Coffee subscriptions' }, { name: 'Office coffee' }] },
  });
  vi.doMock('ai', () => ({ generateObject }));
  vi.doMock('../lib/access.js', () => ({
    MANAGER_ROLES: ['admin', 'manager'],
    assertBrandAccess: vi.fn(),
    assertRole: vi.fn(async () => 'manager'),
  }));
  vi.doMock('../lib/action-center/from-topic-opportunity.js', () => ({
    sendTopicOpportunityToActionCenter: vi.fn(),
  }));
  vi.doMock('../lib/action-center/from-topic-gap.js', () => ({
    sendTopicGapToActionCenter: vi.fn(),
  }));
  vi.doMock('../lib/plan-guard.js', () => ({ requireFeature: () => (req, res, next) => next() }));
  vi.doMock('../lib/ai-provider.js', () => ({ resolveModel: vi.fn() }));
  vi.doMock('../lib/web-research.js', () => ({
    webResearch: vi.fn(async () => ({ text: 'research', searched: true, sources: [] })),
  }));
  vi.doMock('../lib/logger.js', () => {
    const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn(), fatal: vi.fn() };
    return { default: logger, logger };
  });
  vi.doMock('../config/supabase.js', () => ({
    default: {
      from: (name) => table(name),
      // The brand's fan-out searches: [prompt id, search, answers] per prompt.
      rpc: vi.fn(async (fn, args) => {
        db.rpcCalls = [...(db.rpcCalls ?? []), [fn, args]];
        return { data: db.fanout, error: null };
      }),
    },
  }));

  const { default: router } = await import('./topics.js');
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    req.user = { id: 'u1' };
    req.log = { error: vi.fn(), info: vi.fn(), warn: vi.fn() };
    next();
  });
  app.use('/api/topics', router);
  await new Promise((resolve) => {
    server = app.listen(0, resolve);
  });
  baseUrl = `http://127.0.0.1:${server.address().port}/api/topics`;
});

afterEach(async () => {
  await new Promise((resolve) => server.close(resolve));
});

const refresh = () => fetch(`${baseUrl}/suggestions/b1/refresh`, { method: 'POST' });

describe('POST /api/topics/suggestions/:brandId/refresh', () => {
  it('adds the new batch, then removes the undecided rows it didn’t just add', async () => {
    const res = await refresh();

    expect(res.status).toBe(200);
    expect(db.inserts).toHaveLength(1);
    expect(db.inserts[0].map((r) => r.name)).toEqual(['Coffee subscriptions', 'Office coffee']);
    expect(db.deletes).toEqual([
      [
        ['eq', 'brand_id', 'b1'],
        ['eq', 'status', 'new'],
        ['not', 'id', 'in', '(new-0,new-1)'],
      ],
    ]);
    const { suggestions } = await res.json();
    expect(suggestions.map((s) => s.id)).toEqual(['new-0', 'new-1']);
  });

  it('leaves the undecided batch in place when the insert fails', async () => {
    db.insertError = { code: '57014', message: 'canceling statement due to statement timeout' };

    expect((await refresh()).status).toBe(500);
    expect(db.deletes).toEqual([]);
  });
});

describe('topic suggestions from the catalog (AC plan P-8)', () => {
  const tents = {
    name: 'Tents',
    category: 'Camping > Tents',
    categoryId: 'c-tents',
    products: 9,
    inStock: 7,
  };

  it("asks the research for ten short topics, not setup's five", async () => {
    expect((await refresh()).status).toBe(200);
    const { webResearch } = await import('../lib/web-research.js');
    const research = webResearch.mock.calls[0][1];
    expect(research).toContain('Find the 10 most relevant TOPICS');
    expect(research).toContain('a short category or area of 1-3 words');
    const { system, schema } = generateObject.mock.calls[0][0];
    expect(system).toMatch(/^Extract the 10 most important AEO tracking topics/);
    expect(system).toContain('Never a question or a sentence');
    // A short answer still shows; fewer than three runs the research again.
    const of = (n) => ({ topics: Array.from({ length: n }, (_, i) => ({ name: `Topic ${i}` })) });
    expect(schema.safeParse(of(2)).success).toBe(false);
    expect(schema.safeParse(of(3)).success).toBe(true);
  });

  it("tells the model the brand's topics, so no synonym of one comes back", async () => {
    db.topics = [{ name: 'Kids clothing' }, { name: 'School uniforms' }];
    expect((await refresh()).status).toBe(200);
    const { webResearch } = await import('../lib/web-research.js');
    const research = webResearch.mock.calls[0][1];
    expect(research).toContain('nor a synonym or near-duplicate of one');
    expect(research).toContain('• Kids clothing');
    expect(research).toContain('• School uniforms');
  });

  it("writes ten at most, the catalog's first", async () => {
    getCatalogTopicCandidates.mockResolvedValue(
      ['Tents', 'Sleeping bags', 'Lanterns'].map((name, i) => ({
        ...tents,
        name,
        categoryId: `c-${i}`,
      })),
    );
    generateObject.mockResolvedValue({
      object: { topics: Array.from({ length: 12 }, (_, i) => ({ name: `Idea ${i + 1}` })) },
    });

    expect((await refresh()).status).toBe(200);
    const names = db.inserts[0].map((r) => r.name);
    expect(names).toHaveLength(10);
    expect(names.slice(0, 3)).toEqual(['Tents', 'Sleeping bags', 'Lanterns']);
    expect(names.at(-1)).toBe('Idea 7');
  });

  it('puts the categories no topic covers first, each with its category', async () => {
    getCatalogTopicCandidates.mockResolvedValue([tents]);

    expect((await refresh()).status).toBe(200);
    expect(getCatalogTopicCandidates).toHaveBeenCalledWith('b1');
    // No model call of their own: the one research call, as before.
    expect(generateObject).toHaveBeenCalledTimes(1);
    expect(db.inserts[0]).toEqual([
      {
        brand_id: 'b1',
        name: 'Tents',
        source: 'catalog',
        source_data: {
          category: 'Camping > Tents',
          categoryId: 'c-tents',
          products: 9,
          inStock: 7,
        },
        status: 'new',
      },
      { brand_id: 'b1', name: 'Coffee subscriptions', source: 'llm', status: 'new' },
      { brand_id: 'b1', name: 'Office coffee', source: 'llm', status: 'new' },
    ]);
  });

  it('still adds them, without their category, on a database without 00525', async () => {
    getCatalogTopicCandidates.mockResolvedValue([tents]);
    db.insertErrors = [
      {
        code: 'PGRST204',
        message:
          "Could not find the 'source_data' column of 'topic_suggestions' in the schema cache",
      },
    ];

    expect((await refresh()).status).toBe(200);
    expect(db.inserts).toHaveLength(2);
    expect(db.inserts[1][0]).toEqual({
      brand_id: 'b1',
      name: 'Tents',
      source: 'catalog',
      status: 'new',
    });
  });

  it('writes no source data for a brand without a catalog', async () => {
    expect((await refresh()).status).toBe(200);
    expect(db.inserts[0].some((row) => 'source_data' in row)).toBe(false);
  });

  it('never suggests a topic the brand has, or the same name twice', async () => {
    db.topics = [{ name: 'tents' }];
    getCatalogTopicCandidates.mockResolvedValue([
      tents,
      { ...tents, name: 'Office Coffee', category: 'Office Coffee', categoryId: 'c-office' },
    ]);

    expect((await refresh()).status).toBe(200);
    expect(db.inserts[0].map((row) => [row.name, row.source])).toEqual([
      ['Office Coffee', 'catalog'],
      ['Coffee subscriptions', 'llm'],
    ]);
  });
});

describe("topic suggestions from the AI engines' searches (2026-12-11)", () => {
  it('lists the searches the answers made most, summed across prompts', async () => {
    db.fanout = [
      ['p1', 'school uniforms for girls', 3],
      ['p2', 'School  uniforms for girls', 2],
      ['p1', 'kids raincoats', 2],
    ];
    expect((await refresh()).status).toBe(200);
    const [fn, args] = db.rpcCalls[0];
    expect(fn).toBe('brand_prompt_fanout_queries');
    expect(args).toMatchObject({ p_brand_id: 'b1', p_min_answers: 2 });
    const { webResearch } = await import('../lib/web-research.js');
    const research = webResearch.mock.calls[0][1];
    expect(research).toContain('Searches AI engines made while answering');
    expect(research.indexOf('"school uniforms for girls" (5)')).toBeLessThan(
      research.indexOf('"kids raincoats" (2)'),
    );
    const { schema, prompt } = generateObject.mock.calls[0][0];
    expect(prompt).toContain('"kids raincoats" (2)');
    expect(
      schema.safeParse({
        topics: [{ name: 'A', fromSearch: 'x' }, { name: 'B', fromSearch: null }, { name: 'C' }],
      }).success,
    ).toBe(true);
  });

  it('keeps the search behind an idea, and puts those after the catalog and before the rest', async () => {
    db.fanout = [['p1', 'kids raincoats', 4]];
    getCatalogTopicCandidates.mockResolvedValue([
      { name: 'Tents', category: 'Tents', categoryId: 'c1', products: 9, inStock: 7 },
    ]);
    generateObject.mockResolvedValue({
      object: {
        topics: [
          { name: 'Party outfits', fromSearch: null },
          { name: 'Raincoats', fromSearch: 'Kids Raincoats' },
          { name: 'Gift ideas', fromSearch: 'a search not listed' },
        ],
      },
    });

    expect((await refresh()).status).toBe(200);
    expect(db.inserts[0].map((r) => [r.name, r.source])).toEqual([
      ['Tents', 'catalog'],
      ['Raincoats', 'fanout'],
      ['Party outfits', 'llm'],
      ['Gift ideas', 'llm'],
    ]);
    expect(db.inserts[0][1].source_data).toEqual({ query: 'kids raincoats', answers: 4 });
    expect(db.inserts[0][2]).not.toHaveProperty('source_data');
    expect(db.inserts[0][2]).not.toHaveProperty('fromSearch');
  });

  it('puts them after Search Console and GA4, before the model research', async () => {
    db.fanout = [['p1', 'kids raincoats', 4]];
    getDataTopicCandidates.mockResolvedValue([
      { name: 'School uniforms', source: 'gsc', query: 'school uniform girls', impressions: 1240 },
    ]);
    generateObject.mockResolvedValue({
      object: {
        topics: [
          { name: 'Party outfits', fromSearch: null },
          { name: 'Raincoats', fromSearch: 'kids raincoats' },
          { name: 'Gift ideas', fromSearch: null },
        ],
      },
    });

    expect((await refresh()).status).toBe(200);
    expect(db.inserts[0].map((r) => [r.name, r.source])).toEqual([
      ['School uniforms', 'gsc'],
      ['Raincoats', 'fanout'],
      ['Party outfits', 'llm'],
      ['Gift ideas', 'llm'],
    ]);
  });

  it('asks as before when no search was made twice', async () => {
    expect((await refresh()).status).toBe(200);
    const { webResearch } = await import('../lib/web-research.js');
    expect(webResearch.mock.calls[0][1]).not.toContain('Searches AI engines made');
    expect(generateObject.mock.calls[0][0].prompt).toBe('research');
  });
});

describe("topic suggestions from the brand's Search Console and GA4 (topic plan item 4)", () => {
  const tents = {
    name: 'Tents',
    category: 'Camping > Tents',
    categoryId: 'c-tents',
    products: 9,
    inStock: 7,
  };
  const fromSearch = {
    name: 'Cold brew',
    source: 'gsc',
    query: 'cold brew ratio',
    impressions: 1240,
  };
  const fromPage = {
    name: 'Latte art',
    source: 'ga',
    page: '/guides/latte-art',
    title: 'How to pour latte art',
    sessions: 320,
  };

  it("hands them the brand's names and the catalog's, with its domain", async () => {
    db.topics = [{ name: 'Espresso' }];
    getCatalogTopicCandidates.mockResolvedValue([tents]);

    expect((await refresh()).status).toBe(200);
    expect(getDataTopicCandidates).toHaveBeenCalledExactlyOnceWith('b1', {
      brandName: 'Acme',
      language: 'en',
      domain: undefined,
      takenNames: ['Espresso'],
      alsoSuggested: ['Tents'],
    });
  });

  it("writes them after the catalog's and before the model's, each with its evidence", async () => {
    getCatalogTopicCandidates.mockResolvedValue([tents]);
    getDataTopicCandidates.mockResolvedValue([fromSearch, fromPage]);

    expect((await refresh()).status).toBe(200);
    expect(db.inserts[0].map((row) => [row.name, row.source])).toEqual([
      ['Tents', 'catalog'],
      ['Cold brew', 'gsc'],
      ['Latte art', 'ga'],
      ['Coffee subscriptions', 'llm'],
      ['Office coffee', 'llm'],
    ]);
    expect(db.inserts[0][1]).toEqual({
      brand_id: 'b1',
      name: 'Cold brew',
      source: 'gsc',
      source_data: { query: 'cold brew ratio', impressions: 1240 },
      status: 'new',
    });
    expect(db.inserts[0][2].source_data).toEqual({
      page: '/guides/latte-art',
      title: 'How to pour latte art',
      sessions: 320,
    });
  });

  it("keeps a page's evidence without a title when it had none", async () => {
    const { title, ...untitled } = fromPage;
    expect(title).toBeTruthy();
    getDataTopicCandidates.mockResolvedValue([untitled]);

    expect((await refresh()).status).toBe(200);
    expect(db.inserts[0][0].source_data).toEqual({ page: '/guides/latte-art', sessions: 320 });
  });

  it("lets the measured ones take the ten, the model's filling what is left", async () => {
    getCatalogTopicCandidates.mockResolvedValue(
      ['Tents', 'Stoves', 'Lanterns', 'Chairs', 'Tables'].map((name, i) => ({
        ...tents,
        name,
        categoryId: `c-${i}`,
      })),
    );
    getDataTopicCandidates.mockResolvedValue(
      ['Hiking', 'Camping food', 'Trail maps', 'Fishing', 'Kayaks'].map((name, i) => ({
        ...(i < 3 ? fromSearch : fromPage),
        name,
      })),
    );

    expect((await refresh()).status).toBe(200);
    const sources = db.inserts[0].map((row) => row.source);
    expect(sources).toHaveLength(10);
    expect(sources).not.toContain('llm');
  });

  it('drops a model idea naming one of them another way, and a topic the brand has', async () => {
    db.topics = [{ name: 'Latte art' }];
    getDataTopicCandidates.mockResolvedValue([fromSearch, fromPage]);
    generateObject.mockResolvedValue({
      object: { topics: [{ name: 'Cold brews' }, { name: 'Office coffee' }] },
    });

    expect((await refresh()).status).toBe(200);
    expect(db.inserts[0].map((row) => [row.name, row.source])).toEqual([
      ['Cold brew', 'gsc'],
      ['Office coffee', 'llm'],
    ]);
  });

  it('still adds them, without their evidence, on a database without 00525', async () => {
    getDataTopicCandidates.mockResolvedValue([fromSearch]);
    db.insertErrors = [
      {
        code: '42703',
        message: 'column "source_data" of relation "topic_suggestions" does not exist',
      },
    ];

    expect((await refresh()).status).toBe(200);
    expect(db.inserts[1][0]).toEqual({
      brand_id: 'b1',
      name: 'Cold brew',
      source: 'gsc',
      status: 'new',
    });
  });
});
