import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';

/**
 * POST /api/prompts/from-topics, setup's prompts step: for an online store
 * (siteType 'ecommerce'), at least 2 of each topic's 5 prompts are buying
 * questions (Lacoste setup, 1 Dec 2026); the rules are otherwise the same.
 * The model is a stub; its instructions are what is checked.
 */

const generateObject = vi.fn();
vi.mock('ai', () => ({ generateObject, NoObjectGeneratedError: class extends Error {} }));
vi.mock('../config/supabase.js', () => ({ default: { from: vi.fn() } }));
vi.mock('../lib/ai-provider.js', () => ({ resolveModel: vi.fn(() => 'model') }));
vi.mock('../lib/retry.js', () => ({ withRetry: (fn) => fn() }));
// The caller is an admin (the role rule's own tests: costly-roles.test.js).
vi.mock('../lib/access.js', () => ({
  MANAGER_ROLES: ['admin', 'manager'],
  allowRole: vi.fn(async () => true),
  assertBrandAccess: vi.fn(),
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

let server;
let baseUrl;

beforeEach(async () => {
  vi.clearAllMocks();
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
      expect(rules).not.toContain('online store');
      expect(rules).toContain(
        '- Make prompts diverse: include comparisons, how-tos, best-of lists, recommendations, alternatives.\nIMPORTANT:',
      );
    }
  });
});
