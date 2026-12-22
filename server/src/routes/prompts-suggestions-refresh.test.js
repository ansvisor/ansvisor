import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';

/**
 * POST /api/prompts/suggestions/:brandId/refresh with relevance (VIS-011).
 * Rating rides along in the same model call only once its worst case is
 * reserved against the org's monthly allowance (0.1% of the plan price), and
 * the reservation is then settled to every attempt made, so the month can't
 * pass the budget.
 */

const reserveRelevanceAllowance = vi.fn();
const settleRelevanceUsage = vi.fn();
const generateObject = vi.fn();
let db;

function table(name) {
  let op = 'select';
  let row = null;
  const filters = {};
  const result = (single = false) => {
    if (op === 'insert') {
      db.inserts.push({ table: name, row });
      if (name !== 'prompt_suggestions') return { data: null, error: null };
      if (db.insertError) return { data: null, error: db.insertError };
      return { data: row.map((r, i) => ({ id: `new-${i}`, ...r })), error: null };
    }
    if (op === 'update') {
      db.updates.push({ table: name, row, filters });
      return { data: { ...row, id: filters.id }, error: null };
    }
    if (op === 'delete') {
      db.deletes.push({ table: name, filters });
      return { data: null, error: null };
    }
    // The undecided batch the refresh replaces.
    if (name === 'prompt_suggestions') {
      return { data: db.current, count: db.everCount ?? 0, error: null };
    }
    if (name === 'brands') {
      const brand = { id: 'b1', name: 'Acme', language: 'en', organization_id: 'o1' };
      return { data: brand, error: null };
    }
    if (name === 'profiles') return { data: { organization_id: 'o1', role: 'admin' }, error: null };
    // The topic lookup for each suggestion finds one (none for a brand
    // without topics); the topic list is empty.
    if (name === 'topics') {
      return { data: single && !db.noTopics ? { id: 't1' } : single ? null : [], error: null };
    }
    // The brand's prompts, whose texts a suggestion mustn't repeat.
    if (name === 'prompts') return { data: db.prompts, error: null };
    return { data: [], error: null };
  };
  const chain = new Proxy(
    {},
    {
      get: (_t, prop) => {
        if (prop === 'then') {
          return (resolve, reject) => Promise.resolve(result()).then(resolve, reject);
        }
        if (prop === 'single' || prop === 'maybeSingle') return async () => result(true);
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
        if (prop === 'update') {
          return (r) => {
            op = 'update';
            row = r;
            return chain;
          };
        }
        if (prop === 'eq' || prop === 'in') {
          return (column, value) => {
            filters[column] = value;
            return chain;
          };
        }
        return () => chain;
      },
    },
  );
  return chain;
}

vi.mock('../config/supabase.js', () => ({ default: { from: (name) => table(name) } }));
vi.mock('../lib/plan-guard.js', () => ({
  PlanLimitError: class extends Error {},
  enforceFeature: vi.fn(),
  reserveAiBudget: vi.fn(),
  getImproveQuotaStatus: vi.fn(),
  requireFeature: () => (req, res, next) => next(),
  reserveRelevanceAllowance,
  settleRelevanceUsage,
  // A plan that tracks up to 50 prompts: a refresh writes 50 in two parts.
  getOrgPlan: vi.fn(async () => ({ limits: { maxPrompts: 50 } })),
}));
vi.mock('ai', () => ({ generateObject, NoObjectGeneratedError: class extends Error {} }));
vi.mock('../lib/ai-provider.js', () => ({ resolveModel: vi.fn(() => 'model') }));
vi.mock('../lib/gsc-suggestions.js', () => ({ getGscSuggestionCandidates: async () => [] }));
vi.mock('../lib/ga-suggestions.js', () => ({ getGaSuggestionCandidates: async () => [] }));
const getCatalogSuggestionCandidates = vi.fn();
const getCatalogProductCandidates = vi.fn();
vi.mock('../lib/catalog-suggestions.js', () => ({
  advanceCatalogRotation: async () => {},
  getCatalogSuggestionCandidates,
  getCatalogProductCandidates,
}));
// Retries without the real backoff delay.
vi.mock('../lib/retry.js', () => ({
  withRetry: async (fn, { attempts }) => {
    let last;
    for (let i = 0; i < attempts; i += 1) {
      try {
        return await fn();
      } catch (err) {
        last = err;
      }
    }
    throw last;
  },
}));

const { ratingCostUsd } = await import('../lib/suggestion-relevance.js');
const { resetTopUps } = await import('../lib/suggestion-top-up.js');
const { default: router } = await import('./prompts.js');

const MODEL = 'google/gemini-3-flash-preview';
const suggestion = (i, extra = {}) => ({
  text: `how do teams track brand visibility in ai answers ${i}`,
  topic: 'AI visibility',
  reason: 'Competitors are already cited for this question in AI answers.',
  estVolume: 1000 + i,
  ...extra,
});
const answer = (extra) => ({
  object: { suggestions: Array.from({ length: 15 }, (_, i) => suggestion(i, extra)) },
  usage: { inputTokens: 5000, outputTokens: 2400 },
});

let server;
let baseUrl;
const modelEnv = process.env.PROMPT_SUGGESTION_MODEL;

beforeEach(async () => {
  vi.clearAllMocks();
  resetTopUps();
  delete process.env.PROMPT_SUGGESTION_MODEL;
  db = {
    inserts: [],
    updates: [],
    deletes: [],
    current: [],
    insertError: null,
    noTopics: false,
    prompts: [],
  };
  reserveRelevanceAllowance.mockResolvedValue({ unlimited: false, id: 'r1' });
  getCatalogSuggestionCandidates.mockResolvedValue([]);
  getCatalogProductCandidates.mockResolvedValue([]);
  settleRelevanceUsage.mockResolvedValue();
  generateObject.mockResolvedValue(answer({ relevance: 8 }));

  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    req.user = { id: 'u1' };
    req.log = { error: vi.fn(), info: vi.fn(), warn: vi.fn() };
    next();
  });
  app.use('/api/prompts', router);
  await new Promise((resolve) => {
    server = app.listen(0, resolve);
  });
  baseUrl = `http://127.0.0.1:${server.address().port}/api/prompts`;
});

afterEach(async () => {
  await new Promise((resolve) => server.close(resolve));
  if (modelEnv === undefined) delete process.env.PROMPT_SUGGESTION_MODEL;
  else process.env.PROMPT_SUGGESTION_MODEL = modelEnv;
});

const refresh = (body) =>
  fetch(`${baseUrl}/suggestions/b1/refresh`, {
    method: 'POST',
    ...(body && { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }),
  });
const insertsInto = (name) => db.inserts.filter((i) => i.table === name).map((i) => i.row);
const askedForRelevance = (call = 0) => {
  const { schema, system } = generateObject.mock.calls[call][0];
  return {
    schema: 'relevance' in schema.shape.suggestions.element.shape,
    rule: /- relevance:/.test(system),
  };
};

describe('suggestion refresh relevance', () => {
  it('reserves the worst case, rates in the same call, then settles to what it cost', async () => {
    const res = await refresh();

    expect(res.status).toBe(200);
    // Two parts of 25 side by side, each rated in its own call.
    expect(generateObject).toHaveBeenCalledTimes(2);
    expect(askedForRelevance()).toEqual({ schema: true, rule: true });
    expect(reserveRelevanceAllowance).toHaveBeenCalledWith('o1', {
      brandId: 'b1',
      modelId: MODEL,
      costUsd: ratingCostUsd(MODEL, { suggestions: 25, attempts: 3 }),
    });

    const [rows] = insertsInto('prompt_suggestions');
    expect(rows.every((r) => r.relevance === 0.8)).toBe(true);
    expect(settleRelevanceUsage).toHaveBeenCalledWith('r1', {
      attempts: 1,
      usage: { inputTokens: 5000, outputTokens: 2400 },
      costUsd: ratingCostUsd(MODEL, { suggestions: 25, attempts: 1 }),
    });
  });

  it('leaves relevance out when the allowance can’t cover a refresh', async () => {
    reserveRelevanceAllowance.mockResolvedValue({ unlimited: false, id: null });
    generateObject.mockResolvedValue(answer());

    expect((await refresh()).status).toBe(200);
    expect(askedForRelevance()).toEqual({ schema: false, rule: false });
    const [rows] = insertsInto('prompt_suggestions');
    expect(rows.every((r) => r.relevance === null)).toBe(true);
    expect(settleRelevanceUsage).not.toHaveBeenCalled();
  });

  it('rates nothing when the allowance can’t be reserved', async () => {
    reserveRelevanceAllowance.mockRejectedValue(new Error('db down'));
    generateObject.mockResolvedValue(answer());

    expect((await refresh()).status).toBe(200);
    expect(askedForRelevance()).toEqual({ schema: false, rule: false });
    expect(settleRelevanceUsage).not.toHaveBeenCalled();
  });

  it('rates without charging anything on an unlimited plan', async () => {
    reserveRelevanceAllowance.mockResolvedValue({ unlimited: true, id: null });

    expect((await refresh()).status).toBe(200);
    expect(askedForRelevance()).toEqual({ schema: true, rule: true });
    expect(settleRelevanceUsage).not.toHaveBeenCalled();
  });

  it('settles every attempt, a failed one too', async () => {
    generateObject
      .mockRejectedValueOnce(new Error('No object generated'))
      .mockResolvedValueOnce(answer({ relevance: 7 }));

    expect((await refresh()).status).toBe(200);
    expect(settleRelevanceUsage).toHaveBeenCalledWith('r1', {
      attempts: 2,
      usage: { inputTokens: 5000, outputTokens: 2400 },
      costUsd: ratingCostUsd(MODEL, { suggestions: 25, attempts: 2 }),
    });
  });

  it('settles the attempts of a refresh that failed outright', async () => {
    generateObject.mockRejectedValue(new Error('No object generated'));

    expect((await refresh()).status).toBe(500);
    // Each of the two parts tries three times.
    expect(generateObject).toHaveBeenCalledTimes(6);
    expect(settleRelevanceUsage).toHaveBeenCalledWith('r1', {
      attempts: 3,
      usage: undefined,
      costUsd: ratingCostUsd(MODEL, { suggestions: 25, attempts: 3 }),
    });
  });

  it('still answers when settling fails, leaving the worst case charged', async () => {
    settleRelevanceUsage.mockRejectedValue(new Error('db down'));
    expect((await refresh()).status).toBe(200);
  });
});

describe('suggestion refresh from the catalog (ECOM-003)', () => {
  const packs = {
    category: 'Bags > Hiking backpacks',
    products: 18,
    priceLow: 60,
    priceHigh: 180,
    priceUnder: 150,
    currency: 'USD',
  };

  it('asks for shopping questions from the categories, and keeps the one each came from', async () => {
    getCatalogSuggestionCandidates.mockResolvedValue([packs]);
    const suggestions = Array.from({ length: 15 }, (_, i) => suggestion(i));
    suggestions[0] = suggestion(0, { sourceCategory: 'bags > hiking backpacks ' });
    // A category the catalog never offered: a plain suggestion.
    suggestions[1] = suggestion(1, { sourceCategory: 'Tents' });
    generateObject.mockResolvedValue({ object: { suggestions }, usage: {} });

    expect((await refresh()).status).toBe(200);
    const { system, prompt } = generateObject.mock.calls[0][0];
    expect(system).toContain('WHAT THE BRAND SELLS');
    // One category over the list's two parts: four questions, two a part.
    expect(system).toContain(
      'Derive at least 2 shopping suggestions from those categories, spread over all of them',
    );
    expect(prompt).toContain(
      '"Bags > Hiking backpacks" — 18 products, 60–180 USD (most under 150 USD)',
    );
    const [rows] = insertsInto('prompt_suggestions');
    expect(rows[0]).toMatchObject({ source: 'catalog', source_data: packs });
    expect(rows[1]).toMatchObject({ source: 'llm', source_data: null });
  });

  it('leaves the catalog out of the prompt for a brand without one', async () => {
    expect((await refresh()).status).toBe(200);
    const { system, prompt } = generateObject.mock.calls[0][0];
    expect(system).not.toContain('WHAT THE BRAND SELLS');
    expect(prompt).not.toContain('product catalog categories');
    expect(system).not.toContain("THE BRAND'S TOP PRODUCTS");
    expect(prompt).not.toContain('top products');
  });
});

describe('suggestion refresh from the top products (AC plan P-8)', () => {
  const atmos = {
    productId: '7a1c2b9e-1111-4c3d-8e9f-000000000001',
    product: 'Atmos AG 65',
    productType: 'Backpack',
    category: 'Bags > Hiking backpacks',
    categoryId: '7a1c2b9e-2222-4c3d-8e9f-000000000002',
    cardPrompts: 4,
    orders: 12,
    aiVisits: 30,
  };

  it('asks for buyer questions about them in the same call, and keeps the product each is about', async () => {
    getCatalogProductCandidates.mockResolvedValue([atmos]);
    getCatalogSuggestionCandidates.mockResolvedValue([
      {
        category: 'Bags > Hiking backpacks',
        categoryId: atmos.categoryId,
        products: 18,
        priceLow: 60,
        priceHigh: 180,
        priceUnder: 150,
        currency: 'USD',
      },
    ]);
    const suggestions = Array.from({ length: 15 }, (_, i) => suggestion(i));
    // A product says more than its category: the product wins.
    suggestions[0] = suggestion(0, {
      sourceProduct: 'atmos ag 65',
      sourceCategory: 'Bags > Hiking backpacks',
    });
    suggestions[1] = suggestion(1, { sourceCategory: 'Bags > Hiking backpacks' });
    // A product the catalog never offered: a plain suggestion.
    suggestions[2] = suggestion(2, { sourceProduct: 'Exos 48' });
    generateObject.mockResolvedValue({ object: { suggestions }, usage: {} });

    expect((await refresh()).status).toBe(200);
    // One model call for every source.
    expect(generateObject).toHaveBeenCalledTimes(2); // two parts; the first holds the product
    const { system, prompt } = generateObject.mock.calls[0][0];
    expect(system).toContain("THE BRAND'S TOP PRODUCTS");
    expect(system).toContain('Derive at least 1 buyer suggestions');
    expect(prompt).toContain(
      '"Atmos AG 65" — in "Bags > Hiking backpacks", type: Backpack; shown on shopping cards for 4 tracked prompts, 12 orders, 30 AI visits',
    );

    const [rows] = insertsInto('prompt_suggestions');
    expect(rows[0]).toMatchObject({
      source: 'catalog',
      source_data: {
        product: 'Atmos AG 65',
        productId: atmos.productId,
        productType: 'Backpack',
        category: 'Bags > Hiking backpacks',
        categoryId: atmos.categoryId,
        cardPrompts: 4,
        orders: 12,
      },
    });
    // A category's suggestion keeps the category's id too.
    expect(rows[1]).toMatchObject({
      source: 'catalog',
      source_data: { category: 'Bags > Hiking backpacks', categoryId: atmos.categoryId },
    });
    expect(rows[2]).toMatchObject({ source: 'llm', source_data: null });
  });

  it("tells the products' reader which prompts the brand has, so a named product isn't offered", async () => {
    db.prompts = [{ text: 'Is the Atmos AG 65 good for long hikes?' }];
    expect((await refresh()).status).toBe(200);
    expect(getCatalogProductCandidates).toHaveBeenCalledWith('b1', {
      trackedTexts: ['Is the Atmos AG 65 good for long hikes?'],
      // Find New Prompts keeps the waiting suggestions: their comparisons aren't asked again.
      waiting: true,
    });
  });
});

describe('suggestion refresh never repeats a prompt the brand has', () => {
  it('leaves out a suggestion whose text is a prompt of the brand, case and spacing aside', async () => {
    db.prompts = [{ text: `${suggestion(4).text.toUpperCase()}  ?` }, { text: 'something else' }];

    expect((await refresh()).status).toBe(200);
    const [rows] = insertsInto('prompt_suggestions');
    expect(rows).toHaveLength(14);
    expect(rows.some((r) => r.suggested_text === suggestion(4).text)).toBe(false);
  });
});

describe('suggestion refresh for a brand without topics', () => {
  it('asks for a topic first, before anything is generated, reserved or written', async () => {
    db.noTopics = true;
    const res = await refresh();

    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({
      error: 'Add a topic first: prompts are grouped under topics.',
      code: 'no_topics',
    });
    expect(generateObject).not.toHaveBeenCalled();
    expect(reserveRelevanceAllowance).not.toHaveBeenCalled();
    expect(db.inserts).toEqual([]);
  });
});

describe('suggestion refresh keeps the list', () => {
  const old = (id, text) => ({ id, brand_id: 'b1', suggested_text: text, status: 'new' });
  const deletedIds = () =>
    db.deletes.filter((d) => d.table === 'prompt_suggestions').flatMap((d) => d.filters.id);

  it('adds the new batch on top, and the old one stays below it (owner, 2026-12-22)', async () => {
    db.current = [old('o1', 'an old question'), old('o2', 'another old question')];

    const res = await refresh();

    expect(res.status).toBe(200);
    const [rows] = insertsInto('prompt_suggestions');
    expect(rows).toHaveLength(15);
    expect(deletedIds()).toEqual([]);
    const { suggestions } = await res.json();
    expect(suggestions).toHaveLength(17);
    expect(suggestions.slice(-2).map((s) => s.id)).toEqual(['o1', 'o2']);
  });

  it('takes picked items only with at least one and at most 25 of them', async () => {
    const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
    expect((await refresh({ source: 'picked' })).status).toBe(400);
    expect(
      (await refresh({ source: 'picked', productIds: Array.from({ length: 26 }, (_, i) => id(i)) }))
        .status,
    ).toBe(400);
    expect((await refresh({ source: 'picked', productIds: ['not-an-id'] })).status).toBe(400);
    expect((await refresh({ source: 'elsewhere' })).status).toBe(400);
    expect((await refresh({ source: 'picked', pages: [''] })).status).toBe(400);
    expect(generateObject).not.toHaveBeenCalled();
  });

  it('takes a count from the menu, and refuses one it does not offer', async () => {
    expect((await refresh({ count: 30 })).status).toBe(400);
    expect(generateObject).not.toHaveBeenCalled();
    expect((await refresh({ count: 25 })).status).toBe(200);
  });

  it('refuses a new batch once the list holds 500, before writing anything', async () => {
    db.current = Array.from({ length: 500 }, (_, i) => old(`o${i}`, `old question ${i}`));

    const res = await refresh();

    expect(res.status).toBe(409);
    expect((await res.json()).code).toBe('list_full');
    expect(insertsInto('prompt_suggestions')).toEqual([]);
  });

  it('leaves the old batch in place when the insert fails', async () => {
    db.current = [old('o1', 'an old question')];
    // A database without 00362 turns down source 'catalog'.
    db.insertError = { code: '23514', message: 'violates check constraint' };

    expect((await refresh()).status).toBe(500);
    expect(db.deletes).toEqual([]);
    expect(db.updates).toEqual([]);
  });

  it('refreshes a text it already has in its own row, not a second one', async () => {
    const repeated = suggestion(3).text;
    db.current = [old('o1', repeated.toUpperCase()), old('o2', 'an old question')];

    const res = await refresh();

    expect(res.status).toBe(200);
    const [rows] = insertsInto('prompt_suggestions');
    expect(rows).toHaveLength(14);
    expect(rows.some((r) => r.suggested_text === repeated)).toBe(false);
    expect(db.updates).toHaveLength(1);
    expect(db.updates[0]).toMatchObject({
      row: { suggested_text: repeated, status: 'new' },
      filters: { id: 'o1', status: 'new' },
    });
    expect(deletedIds()).toEqual([]);
    const { suggestions } = await res.json();
    expect(suggestions).toHaveLength(16);
    expect(suggestions[3]).toMatchObject({ id: 'o1', suggested_text: repeated });
    expect(suggestions.at(-1)).toMatchObject({ id: 'o2' });
  });
});

describe('suggestion refresh keeps the Business Hub suggestions (00527)', () => {
  const DAY = 24 * 60 * 60 * 1000;
  const hub = (id, text, expiresInDays = 20) => ({
    id,
    brand_id: 'b1',
    suggested_text: text,
    status: 'new',
    source: 'business_hub',
    source_data: { topic: 'office coffee', periodEnd: null, enteredAt: '2026-11-01T00:00:00Z' },
    expires_at: new Date(Date.now() + expiresInDays * DAY).toISOString(),
  });
  const old = (id, text) => ({ id, brand_id: 'b1', suggested_text: text, status: 'new' });
  const deletedIds = () =>
    db.deletes.filter((d) => d.table === 'prompt_suggestions').flatMap((d) => d.filters.id);

  it('neither removes nor rewrites one, and lists it after the new batch', async () => {
    db.current = [hub('h1', 'which office coffee subscription is best'), old('o1', 'an old one')];

    const res = await refresh();

    expect(res.status).toBe(200);
    expect(deletedIds()).toEqual([]);
    expect(db.updates).toEqual([]);
    const { suggestions } = await res.json();
    expect(suggestions).toHaveLength(17);
    expect(suggestions.at(-1)).toMatchObject({ id: 'h1', source: 'business_hub' });
  });

  it('leaves out a refreshed text one of them has, and keeps that one as it is', async () => {
    const repeated = suggestion(2).text;
    db.current = [hub('h1', repeated.toUpperCase())];

    const res = await refresh();

    expect(res.status).toBe(200);
    const [rows] = insertsInto('prompt_suggestions');
    expect(rows).toHaveLength(14);
    expect(rows.some((r) => r.suggested_text === repeated)).toBe(false);
    expect(db.updates).toEqual([]);
    expect(deletedIds()).toEqual([]);
    const { suggestions } = await res.json();
    expect(suggestions.filter((s) => s.id === 'h1')).toHaveLength(1);
  });

  it('removes one past its 30 days with the old batch', async () => {
    db.current = [hub('h1', 'which office coffee subscription is best', -1)];

    expect((await refresh()).status).toBe(200);
    expect(deletedIds()).toEqual(['h1']);
  });
});

describe('the suggestions list', () => {
  it('leaves out a Business Hub suggestion past its 30 days, and reads staleness from the batch', async () => {
    const day = 24 * 60 * 60 * 1000;
    const at = (days) => new Date(Date.now() + days * day).toISOString();
    db.current = [
      { id: 'h1', source: 'business_hub', status: 'new', expires_at: at(10) },
      { id: 'h2', source: 'business_hub', status: 'new', expires_at: at(-1) },
      { id: 'l1', source: 'llm', status: 'new', expires_at: at(-1) },
    ];

    const res = await fetch(`${baseUrl}/suggestions/b1`);

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.suggestions.map((s) => s.id)).toEqual(['h1', 'l1']);
    // The refresh's batch is past its 48 hours: stale, whatever Business Hub's say.
    expect(body.stale).toBe(true);
    expect(body.everGenerated).toBe(true);
  });

  it('says whether the brand ever had a list, so a first visit writes one', async () => {
    db.current = [];
    db.everCount = 0;
    expect((await (await fetch(`${baseUrl}/suggestions/b1`)).json()).everGenerated).toBe(false);

    // Every suggestion decided: no list now, but the brand had one.
    db.everCount = 12;
    expect((await (await fetch(`${baseUrl}/suggestions/b1`)).json()).everGenerated).toBe(true);
  });
});

describe('suggestion refresh language', () => {
  const post = (body) =>
    fetch(`${baseUrl}/suggestions/b1/refresh`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  const asked = () => generateObject.mock.calls.map((c) => c[0].system).join('\n');

  it("writes in the brand's language when none is picked", async () => {
    expect((await refresh()).status).toBe(200);
    expect(asked()).toContain('written in English');
  });

  it('writes in the language picked for this refresh', async () => {
    expect((await post({ language: 'tr' })).status).toBe(200);
    expect(asked()).toContain('written in Turkish');
    expect(asked()).not.toContain('written in English');
  });

  it('refuses a language it does not know, before anything is generated', async () => {
    for (const language of ['xx', 'constructor']) {
      expect((await post({ language })).status).toBe(400);
    }
    expect(generateObject).not.toHaveBeenCalled();
  });
});

describe('the suggestion list filled up as it runs low (owner, 2026-12-14)', () => {
  const old = (id, text) => ({ id, brand_id: 'b1', suggested_text: text, status: 'new' });
  const topUp = (body = {}) =>
    fetch(`${baseUrl}/suggestions/b1/top-up`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  // Each part writes its own 25, so the list's size decides how many are kept.
  const distinctParts = () => {
    let call = 0;
    generateObject.mockImplementation(async () => {
      const part = call++;
      return {
        object: {
          suggestions: Array.from({ length: 25 }, (_, i) => suggestion(part * 100 + i)),
        },
        usage: { inputTokens: 5000, outputTokens: 2400 },
      };
    });
  };

  it('fills the list back to the plan’s size around the ones waiting, removing none', async () => {
    distinctParts();
    db.current = [old('o1', 'an old question'), old('o2', 'another old question')];
    // The ones waiting, as the count reads them.
    db.everCount = 2;

    const res = await topUp();

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.refreshed).toBe(true);
    // A plan of 50 prompts: 48 new beside the 2 waiting.
    const [rows] = insertsInto('prompt_suggestions');
    expect(rows).toHaveLength(48);
    // Written for "balanced": each row keeps the stage its suggestion says.
    expect(rows.every((r) => r.status === 'new' && 'funnel_stage' in r)).toBe(true);
    expect(db.deletes).toEqual([]);
    expect(body.suggestions).toHaveLength(50);
    expect(body.suggestions.slice(-2).map((r) => r.id)).toEqual(['o1', 'o2']);
  });

  it('leaves a list of 20 or more as it is', async () => {
    db.everCount = 20;

    const res = await topUp();

    expect(await res.json()).toEqual({ refreshed: false });
    expect(generateObject).not.toHaveBeenCalled();
    expect(db.inserts).toEqual([]);
  });

  it('fills a brand’s list once a day', async () => {
    db.everCount = 3;

    expect((await (await topUp()).json()).refreshed).toBe(true);
    generateObject.mockClear();
    expect(await (await topUp()).json()).toEqual({ refreshed: false });
    expect(generateObject).not.toHaveBeenCalled();
  });

  it('asks nothing of a brand without topics, and refuses nothing either', async () => {
    db.noTopics = true;
    db.everCount = 0;

    const res = await topUp();

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ refreshed: false });
    expect(generateObject).not.toHaveBeenCalled();
  });

  it('writes in the language picked on the page, and refuses one it does not know', async () => {
    db.everCount = 0;
    expect((await topUp({ language: 'xx' })).status).toBe(400);
    expect(generateObject).not.toHaveBeenCalled();

    expect((await topUp({ language: 'tr' })).status).toBe(200);
    const asked = generateObject.mock.calls.map((c) => c[0].system).join('\n');
    expect(asked).toContain('written in Turkish');
  });

  it('writes for the stage last picked in New prompts, and refuses one it does not know', async () => {
    db.everCount = 0;
    expect((await topUp({ stage: 'later' })).status).toBe(400);
    expect(generateObject).not.toHaveBeenCalled();

    const res = await topUp({ stage: 'choose' });

    expect((await res.json()).refreshed).toBe(true);
    const [rows] = insertsInto('prompt_suggestions');
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every((r) => r.funnel_stage === 'choose')).toBe(true);
  });
});
