import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';

/**
 * POST /api/prompts/from-topics, setup's prompts step: for an online store
 * (siteType 'ecommerce'), at least 2 of each topic's 5 prompts are buying
 * questions (Lacoste setup, 1 Dec 2026); the rules are otherwise the same.
 * "By topic" on Prompt Suggestions asks 5, 10 or 25 a topic for a brand:
 * its topics' tracked prompts go to the model, and repeats are dropped
 * (lib/topic-prompts-scale.js). The model is a stub; its instructions are
 * what is checked.
 */

const generateObject = vi.fn();
vi.mock('ai', () => ({ generateObject, NoObjectGeneratedError: class extends Error {} }));
const supabase = vi.hoisted(() => ({ from: vi.fn() }));
vi.mock('../config/supabase.js', () => ({ default: supabase }));
vi.mock('../lib/ai-provider.js', () => ({ resolveModel: vi.fn(() => 'model') }));
vi.mock('../lib/retry.js', () => ({ withRetry: (fn) => fn() }));
// The caller is an admin (the role rule's own tests: costly-roles.test.js).
vi.mock('../lib/access.js', () => ({
  MANAGER_ROLES: ['admin', 'manager'],
  allowRole: vi.fn(async () => true),
  assertBrandAccess: vi.fn(async () => ({ orgId: 'o1' })),
  assertRole: vi.fn(),
}));
vi.mock('../lib/plan-guard.js', () => ({
  PlanLimitError: class extends Error {},
  enforceFeature: vi.fn(),
  reserveAiBudget: vi.fn(),
  getImproveQuotaStatus: vi.fn(),
  requireFeature: () => (req, res, next) => next(),
  reserveRelevanceAllowance: vi.fn(),
  settleRelevanceUsage: vi.fn(),
}));

const { default: router } = await import('./prompts.js');
const { assertBrandAccess } = await import('../lib/access.js');

const BRAND = '6f1c2b8e-3a4d-4e5f-8a9b-0c1d2e3f4a5b';

/** A query answering `answer` whatever it's asked, its calls kept. */
function query(answer, calls = []) {
  const builder = new Proxy(
    {},
    {
      get(_target, method) {
        if (method === 'then') return (resolve) => resolve(answer);
        return (...args) => {
          calls.push([method, ...args]);
          return builder;
        };
      },
    },
  );
  return builder;
}

/** The brand's topics and tracked prompts, as the database answers. */
function tracked({ topics = [], prompts = [] } = {}) {
  const calls = { topics: [], prompts: [] };
  supabase.from.mockImplementation((table) =>
    query({ data: table === 'topics' ? topics : prompts, error: null }, calls[table]),
  );
  return calls;
}

let server;
let baseUrl;

beforeEach(async () => {
  vi.clearAllMocks();
  supabase.from.mockReset();
  generateObject.mockResolvedValue({
    object: { topicPrompts: [{ topic: 'Polo yaka tişört', prompts: [] }] },
  });
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    req.user = { id: 'u1' };
    req.log = { error: vi.fn(), info: vi.fn() };
    next();
  });
  app.use('/api/prompts', router);
  await new Promise((resolve) => {
    server = app.listen(0, resolve);
  });
  baseUrl = `http://127.0.0.1:${server.address().port}/api/prompts`;
});

afterEach(() => new Promise((resolve) => server.close(resolve)));

const fromTopics = (body) =>
  fetch(`${baseUrl}/from-topics`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      brandName: 'Lacoste',
      topics: ['Polo yaka tişört'],
      language: 'tr',
      ...body,
    }),
  });
const system = () => generateObject.mock.calls[0][0].system;
const userPrompt = () => generateObject.mock.calls[0][0].prompt;
const schema = () => generateObject.mock.calls[0][0].schema;
const prompts = (n, prefix = 'polo yaka tişört önerisi') =>
  Array.from({ length: n }, (_, i) => `${prefix} numara ${i + 1} için arama`);

describe('POST /api/prompts/from-topics', () => {
  it("asks an online store's buying questions, 2 of each topic's 5", async () => {
    const res = await fromTopics({ siteType: 'ecommerce' });
    expect(res.status).toBe(200);
    expect(system()).toContain(
      "- This brand is an online store: at least 2 of each topic's 5 prompts must be BUYING questions",
    );
    expect(system()).toContain('never the name "Lacoste"');
    // The other rules stay, the language last.
    expect(system()).toContain('- Do NOT use the brand name "Lacoste" in the prompts.');
    expect(system()).toMatch(/IMPORTANT: All prompts MUST be written in Turkish\.$/);
  });

  it("says which of a store's prompts are buying questions, each once and in range", async () => {
    const prompts = Array.from({ length: 5 }, (_, i) => `Polo yaka tişört sorusu numara ${i}`);
    generateObject.mockResolvedValue({
      object: { topicPrompts: [{ topic: 'Polo yaka tişört', prompts, buying: [3, 1, 3, 7] }] },
    });

    const res = await fromTopics({ siteType: 'ecommerce' });
    const { topicPrompts } = await res.json();
    expect(topicPrompts[0].buying).toEqual([1, 3]);
    expect(system()).toContain('In "buying", list the 0-based positions');
    const { schema } = generateObject.mock.calls[0][0];
    expect(schema.safeParse({ topicPrompts: [{ topic: 'x', prompts }] }).success).toBe(false);
  });

  it('writes no buying positions for another kind of site', async () => {
    const res = await fromTopics({ siteType: 'b2b' });
    const { topicPrompts } = await res.json();
    expect(topicPrompts[0]).not.toHaveProperty('buying');
  });

  it('keeps the rules as they were for another kind of site, or none', async () => {
    await fromTopics({ siteType: 'b2b' });
    await fromTopics({});
    for (const [{ system: rules }] of generateObject.mock.calls) {
      expect(rules).not.toContain('This brand is an online store');
      expect(rules).toContain('WHAT THE PERSON IS AFTER');
      expect(rules).toContain(
        '- Make prompts diverse: include comparisons, how-tos, best-of lists, recommendations, alternatives.\nIMPORTANT:',
      );
    }
  });

  it('writes setup’s prompts exactly as before: 5 a topic, nothing read, nothing dropped', async () => {
    generateObject.mockResolvedValue({
      object: {
        topicPrompts: [{ topic: 'Polo yaka tişört', prompts: ['same prompt', 'same prompt'] }],
      },
    });
    const res = await fromTopics({});
    expect(res.status).toBe(200);
    // What the model wrote comes back as it is, a repeat too.
    expect(await res.json()).toEqual({
      topicPrompts: [{ topic: 'Polo yaka tişört', prompts: ['same prompt', 'same prompt'] }],
    });
    expect(supabase.from).not.toHaveBeenCalled();
    expect(assertBrandAccess).not.toHaveBeenCalled();
    expect(system()).toMatch(
      /^You are an AEO \(Answer Engine Optimization\) expert\. Generate exactly 5 search prompts per topic/,
    );
    expect(system()).not.toContain('tracked prompts');
    expect(userPrompt()).toBe(`Brand: Lacoste
Industry: Not specified
Description: Not specified
Language: Turkish — write ALL prompts in this language.

Generate 5 search prompts for each of these topics:
1. Polo yaka tişört

Return the exact topic names as provided above.`);
    const answer = (n) => ({ topicPrompts: [{ topic: 'Polo yaka tişört', prompts: prompts(n) }] });
    expect(schema().safeParse(answer(5)).success).toBe(true);
    expect(schema().safeParse(answer(10)).success).toBe(false);
  });

  it('refuses a count other than 5, 10 or 25, and more than 100 prompts a call', async () => {
    for (const count of [3, 7, 50, '10']) {
      expect((await fromTopics({ count })).status).toBe(400);
    }
    const topics = (n) => Array.from({ length: n }, (_, i) => `Topic ${i + 1}`);
    expect((await fromTopics({ count: 25, topics: topics(5) })).status).toBe(400);
    expect((await fromTopics({ count: 10, topics: topics(11) })).status).toBe(400);
    expect((await fromTopics({ brandId: 'not-a-brand' })).status).toBe(400);
    expect(generateObject).not.toHaveBeenCalled();
  });

  it('asks for the count picked, and scales a store’s buying questions with it', async () => {
    const res = await fromTopics({ count: 25, siteType: 'ecommerce' });
    expect(res.status).toBe(200);
    expect(system()).toContain('Generate exactly 25 search prompts per topic');
    expect(system()).toContain("at least 10 of each topic's 25 prompts must be BUYING questions");
    expect(userPrompt()).toContain('Generate 25 search prompts for each of these topics:');
    // A store's answer says its buying questions too, by position among the 25.
    const answer = (n) => ({
      topicPrompts: [{ topic: 'Polo yaka tişört', prompts: prompts(n), buying: [0, 24] }],
    });
    expect(schema().safeParse(answer(25)).success).toBe(true);
    expect(schema().safeParse(answer(5)).success).toBe(false);
  });

  it('gives the model the topic’s tracked prompts, read within the caller’s organization', async () => {
    const calls = tracked({
      topics: [{ id: 't1', name: 'Polo yaka tişört' }],
      prompts: [
        { text: 'En iyi polo yaka tişört markaları', topic_id: 't1' },
        { text: 'Erkek polo tişört kumaş seçimi', topic_id: 't1' },
        { text: 'Another topic’s prompt', topic_id: 't9' },
      ],
    });
    const res = await fromTopics({ count: 10, brandId: BRAND });
    expect(res.status).toBe(200);
    expect(assertBrandAccess).toHaveBeenCalledExactlyOnceWith(BRAND, 'u1');
    expect(calls.prompts).toContainEqual(['eq', 'prompt_sets.brand_id', BRAND]);
    expect(calls.prompts).toContainEqual(['eq', 'prompt_sets.brands.organization_id', 'o1']);
    expect(calls.topics).toContainEqual(['eq', 'brands.organization_id', 'o1']);
    expect(system()).toContain(
      "- Some topics already have tracked prompts, listed under them below. Write NEW prompts from angles they don't cover yet: comparisons and alternatives, the best options for a use or a budget, how-tos and problems, buying decisions. Never repeat or rephrase a listed prompt.\nIMPORTANT:",
    );
    expect(userPrompt()).toContain(`1. Polo yaka tişört

Prompts these topics already track (write different ones):
Polo yaka tişört:
- En iyi polo yaka tişört markaları
- Erkek polo tişört kumaş seçimi

Return the exact topic names as provided above.`);
    expect(userPrompt()).not.toContain('Another topic’s prompt');
  });

  it('drops a prompt the brand already tracks, written another way', async () => {
    tracked({
      topics: [{ id: 't1', name: 'Polo yaka tişört' }],
      prompts: [{ text: 'En iyi polo yaka tişört markaları', topic_id: 't1' }],
    });
    generateObject.mockResolvedValue({
      object: {
        topicPrompts: [
          {
            topic: 'Polo yaka tişört',
            prompts: [
              'EN İYİ POLO YAKA TİŞÖRT MARKALARI?',
              'Polo yaka tişört nasıl yıkanır',
              'polo yaka tişört nasıl yıkanır!',
            ],
          },
        ],
      },
    });
    const res = await fromTopics({ brandId: BRAND });
    expect(await res.json()).toEqual({
      topicPrompts: [{ topic: 'Polo yaka tişört', prompts: ['Polo yaka tişört nasıl yıkanır'] }],
    });
  });

  it('asks a store’s buying positions over the count, and keeps them on their prompts as repeats go', async () => {
    tracked({
      topics: [{ id: 't1', name: 'Polo yaka tişört' }],
      prompts: [{ text: 'En iyi polo yaka tişört markaları', topic_id: 't1' }],
    });
    const written = prompts(10);
    written[0] = 'EN İYİ POLO YAKA TİŞÖRT MARKALARI?';
    generateObject.mockResolvedValue({
      object: {
        topicPrompts: [{ topic: 'Polo yaka tişört', prompts: written, buying: [0, 3, 9, 9, 12] }],
      },
    });
    const res = await fromTopics({ count: 10, brandId: BRAND, siteType: 'ecommerce' });
    const { topicPrompts } = await res.json();
    // The first repeated a tracked prompt: the rest move up one place, and so do their positions.
    expect(topicPrompts[0].prompts).toEqual(written.slice(1));
    expect(topicPrompts[0].buying).toEqual([2, 8]);
    expect(system()).toContain("at least 4 of each topic's 10 prompts must be BUYING questions");
    expect(system()).toContain('In "buying", list the 0-based positions');
    const answer = (buying) => ({
      topicPrompts: [{ topic: 'Polo yaka tişört', prompts: prompts(10), buying }],
    });
    expect(schema().safeParse(answer([9])).success).toBe(true);
    expect(schema().safeParse(answer([10])).success).toBe(false);
  });

  it('asks every prompt for the stage picked, and says each one’s stage', async () => {
    generateObject.mockResolvedValue({
      object: { topicPrompts: [{ topic: 'Polo yaka tişört', prompts: prompts(5) }] },
    });
    const res = await fromTopics({ stage: 'compare' });
    expect(res.status).toBe(200);
    expect(system()).toContain('- FUNNEL STAGE: every prompt must be a COMPARE');
    expect(system()).not.toContain('- Make prompts diverse');
    const { topicPrompts } = await res.json();
    expect(topicPrompts[0].stages).toEqual(Array(5).fill('compare'));
    expect((await fromTopics({ stage: 'tofu' })).status).toBe(400);
  });

  it('asks a balanced topic in stage order, and keeps each stage on its prompt as repeats go', async () => {
    tracked({
      topics: [{ id: 't1', name: 'Polo yaka tişört' }],
      prompts: [{ text: 'Polo yaka tişört nasıl ütülenir', topic_id: 't1' }],
    });
    const written = prompts(10);
    written[0] = 'POLO YAKA TİŞÖRT NASIL ÜTÜLENİR?';
    generateObject.mockResolvedValue({
      object: { topicPrompts: [{ topic: 'Polo yaka tişört', prompts: written }] },
    });
    const res = await fromTopics({ count: 10, brandId: BRAND, stage: 'balanced' });
    expect(system()).toContain('first 3 for LEARN, then 3 for COMPARE, then 4 for CHOOSE');
    expect(system()).toContain('Write NEW prompts for the funnel stage asked');
    const { topicPrompts } = await res.json();
    expect(topicPrompts[0].prompts).toEqual(written.slice(1));
    expect(topicPrompts[0].stages).toEqual([
      'learn',
      'learn',
      'compare',
      'compare',
      'compare',
      'choose',
      'choose',
      'choose',
      'choose',
    ]);
  });

  it('asks a store no buying questions at Learn, and 4 of every 5 at Choose', async () => {
    const learn = await fromTopics({ siteType: 'ecommerce', stage: 'learn' });
    expect((await learn.json()).topicPrompts[0]).not.toHaveProperty('buying');
    expect(system()).not.toContain('online store');
    generateObject.mockClear();
    await fromTopics({ siteType: 'ecommerce', stage: 'choose', count: 10 });
    expect(system()).toContain("at least 8 of each topic's 10 prompts must be BUYING questions");
  });

  it('writes no context for a brand whose topics track nothing yet', async () => {
    tracked({ topics: [{ id: 't1', name: 'Polo yaka tişört' }], prompts: [] });
    await fromTopics({ brandId: BRAND });
    expect(system()).not.toContain('tracked prompts');
    expect(userPrompt()).not.toContain('already track');
  });

  it('answers as access does for a brand the caller can’t reach, and writes nothing', async () => {
    assertBrandAccess.mockRejectedValueOnce(
      Object.assign(new Error('Brand not found'), { status: 404 }),
    );
    const res = await fromTopics({ brandId: BRAND });
    expect(res.status).toBe(404);
    expect(supabase.from).not.toHaveBeenCalled();
    expect(generateObject).not.toHaveBeenCalled();
  });
});
