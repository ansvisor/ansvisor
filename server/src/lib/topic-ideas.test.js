import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * A new brand's first topic ideas (topic suggestions mockup, 2026-12-11):
 * written once its first answers are in, only for a brand that never had
 * one, on a plan with topic suggestions and an active subscription. The
 * refresh itself is the route's (topics-suggestions-refresh.test.js); here
 * the model is a stub and the database canned.
 */

const generateObject = vi.fn();
vi.mock('ai', () => ({ generateObject }));
vi.mock('./web-research.js', () => ({ webResearch: vi.fn(async () => ({ text: 'research' })) }));
vi.mock('./ai-provider.js', () => ({ resolveModel: vi.fn(() => 'model') }));
vi.mock('./retry.js', () => ({ withRetry: (fn) => fn() }));
vi.mock('./catalog-suggestions.js', () => ({ getCatalogTopicCandidates: vi.fn(async () => []) }));

let db;

/** A chain that records what it did and resolves to the table's canned read. */
function query(table) {
  const q = { table, head: false, insert: null, deleting: false };
  const read = () => {
    if (q.insert) {
      db.inserts.push(q.insert);
      return { data: q.insert.map((row, i) => ({ id: `new-${i}`, ...row })), error: null };
    }
    if (q.deleting) return { error: null };
    if (table === 'topic_suggestions' && q.head) return { count: db.ever, error: null };
    if (table === 'brands') return { data: db.brand, error: null };
    if (table === 'brand_domains') return { data: null, error: null };
    return { data: [], error: null };
  };
  const chain = {
    select: (_cols, opts) => ((q.head = !!opts?.head), chain),
    insert: (rows) => ((q.insert = rows), chain),
    delete: () => ((q.deleting = true), chain),
    eq: () => chain,
    neq: () => chain,
    in: () => chain,
    not: () => chain,
    order: () => chain,
    limit: () => chain,
    single: async () => read(),
    maybeSingle: async () => read(),
    then: (resolve, reject) => Promise.resolve(read()).then(resolve, reject),
  };
  return chain;
}

vi.mock('../config/supabase.js', () => ({
  default: {
    from: (table) => query(table),
    rpc: vi.fn(async () => ({ data: [], error: null })),
  },
}));

const { firstTopicIdeas } = await import('./topic-ideas.js');

const plan = { limits: { features: ['topic_suggestions'] } };
const log = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
const first = (over = {}) => firstTopicIdeas('b1', { plan, log, ...over });

beforeEach(() => {
  vi.clearAllMocks();
  db = {
    ever: 0,
    brand: { name: 'Little Steps', industry: 'Kids clothing', description: '', language: 'en' },
    inserts: [],
  };
  generateObject.mockResolvedValue({
    object: { topics: [{ name: 'School uniforms' }, { name: 'Raincoats' }, { name: 'Pyjamas' }] },
  });
});

afterEach(() => vi.unstubAllEnvs());

describe('firstTopicIdeas', () => {
  it('writes the first ideas for a brand that never had one', async () => {
    await expect(first()).resolves.toEqual({ written: true, count: 3 });
    expect(db.inserts).toHaveLength(1);
    expect(db.inserts[0].map((row) => [row.name, row.source, row.status])).toEqual([
      ['School uniforms', 'llm', 'new'],
      ['Raincoats', 'llm', 'new'],
      ['Pyjamas', 'llm', 'new'],
    ]);
  });

  it('leaves a brand that had ideas, decided or not, and a plan without them', async () => {
    db.ever = 4;
    await expect(first()).resolves.toEqual({ written: false });
    db.ever = 0;
    await expect(first({ plan: { limits: { features: [] } } })).resolves.toEqual({
      written: false,
    });
    expect(generateObject).not.toHaveBeenCalled();
    expect(db.inserts).toEqual([]);
  });

  it('starts no cost for a workspace without an active subscription (read-only)', async () => {
    vi.stubEnv('IS_CLOUD', 'true');
    await expect(first({ subscriptionStatus: 'canceled' })).resolves.toEqual({ written: false });
    expect(generateObject).not.toHaveBeenCalled();
    await expect(first({ subscriptionStatus: 'trialing' })).resolves.toMatchObject({
      written: true,
    });
  });

  it('writes them once when two runs finish together', async () => {
    let finish;
    generateObject.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    const one = first();
    const two = first();
    await expect(two).resolves.toEqual({ written: false });
    finish({ object: { topics: [{ name: 'A1' }, { name: 'B2' }, { name: 'C3' }] } });
    await expect(one).resolves.toMatchObject({ written: true });
    expect(generateObject).toHaveBeenCalledOnce();
  });

  it('never throws: a failure is logged', async () => {
    generateObject.mockRejectedValue(new Error('model down'));
    await expect(first()).resolves.toEqual({ written: false });
    expect(log.error).toHaveBeenCalled();
  });
});
