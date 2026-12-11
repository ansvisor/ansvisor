import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';
import { BRAND_SETUP_LIMITS, promptsFromTopicsSchema } from '../lib/brand-setup-input.js';

/**
 * POST /api/topics/suggest: the topics setup offers come back short enough
 * for /prompts/from-topics to take, whatever length the model gave them
 * (#1611 follow-up). The model is a stub; its research and structuring are
 * the route's only calls.
 */

const generateObject = vi.fn();
const webResearch = vi.fn();

let server;
let baseUrl;

async function startApp() {
  vi.resetModules();
  vi.doMock('ai', () => ({ generateObject }));
  // Generating topic ideas is a manager's (2026-10-29): the caller is one here.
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
  vi.doMock('../lib/web-research.js', () => ({ webResearch }));
  vi.doMock('../lib/logger.js', () => {
    const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn(), fatal: vi.fn() };
    return { default: logger, logger };
  });
  vi.doMock('../config/supabase.js', () => ({ default: { from: vi.fn() } }));

  const { default: router } = await import('./topics.js');
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    req.user = { id: 'u1' };
    req.log = { error: vi.fn(), info: vi.fn() };
    next();
  });
  app.use('/api/topics', router);

  await new Promise((resolve) => {
    server = app.listen(0, resolve);
  });
  baseUrl = `http://127.0.0.1:${server.address().port}/api/topics`;
}

const suggest = (body) =>
  fetch(`${baseUrl}/suggest`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

beforeEach(async () => {
  vi.clearAllMocks();
  webResearch.mockResolvedValue({ text: 'research', searched: true, sources: [] });
  await startApp();
});

afterEach(async () => {
  await new Promise((resolve) => server.close(resolve));
});

describe('POST /api/topics/suggest', () => {
  it('cuts a topic name longer than a prompts call takes at a word, and drops an empty one', async () => {
    const long =
      'Best specialty coffee subscription services for remote teams, offices, and coworking spaces across Europe';
    generateObject.mockResolvedValue({
      object: {
        topics: [{ name: 'Coffee subscriptions' }, { name: long }, { name: '   ' }],
      },
    });

    const res = await suggest({ brandName: 'Acme Coffee', website: 'acme.com' });

    expect(res.status).toBe(200);
    const { topics } = await res.json();
    const names = topics.map((topic) => topic.name);
    expect(names).toEqual([
      'Coffee subscriptions',
      'Best specialty coffee subscription services for remote teams, offices, and coworking spaces across',
    ]);
    expect(long.length).toBeGreaterThan(BRAND_SETUP_LIMITS.topic);
    // Every one chosen can ask for its prompts.
    expect(
      promptsFromTopicsSchema.safeParse({ brandName: 'Acme Coffee', topics: names }).success,
    ).toBe(true);
  });

  it('asks for the 5 most important topics for setup, and keeps at most 5', async () => {
    const names = ['Espresso', 'Cold brew', 'Decaf', 'Oat milk', 'Grinders', 'Kettles', 'Filters'];
    generateObject.mockResolvedValue({ object: { topics: names.map((name) => ({ name })) } });

    const res = await suggest({ brandName: 'Acme Coffee', website: 'acme.com' });

    expect(res.status).toBe(200);
    expect((await res.json()).topics.map((topic) => topic.name)).toEqual(names.slice(0, 5));
    expect(webResearch.mock.calls[0][1]).toContain('Find the 5 most relevant TOPICS');
    const { system, schema } = generateObject.mock.calls[0][0];
    expect(system).toMatch(/^Extract the 5 most important AEO tracking topics/);
    // Three still show; fewer runs the research again.
    const of = (n) => ({ topics: Array.from({ length: n }, (_, i) => ({ name: `Topic ${i}` })) });
    expect(schema.safeParse(of(3)).success).toBe(true);
    expect(schema.safeParse(of(2)).success).toBe(false);
  });

  describe("an online store's buying topics", () => {
    beforeEach(() => {
      generateObject.mockResolvedValue({ object: { topics: [{ name: 'Polo yaka tişört' }] } });
    });
    const asked = () => ({
      research: webResearch.mock.calls[0][1],
      structuring: generateObject.mock.calls[0][0].system,
    });
    const brand = { brandName: 'Lacoste', website: 'lacoste.com.tr', language: 'tr' };

    it('asks a third of them as the product categories a store sells, short', async () => {
      expect((await suggest({ ...brand, siteType: 'ecommerce' })).status).toBe(200);
      const { research, structuring } = asked();
      expect(research).toContain(
        '"Lacoste" sells products online, so at least a third of the topics must be PRODUCT CATEGORIES it sells',
      );
      expect(research).toContain('a category or product type of 1-3 words');
      expect(research).toContain('never the name "Lacoste"');
      expect(research).toContain('Write them in Turkish');
      expect(structuring).toContain('This brand is an online store');
    });

    it('lets the research decide while the kind of site is unknown', async () => {
      await suggest(brand);
      const { research, structuring } = asked();
      expect(research).toContain('if your research shows "Lacoste" sells products online');
      expect(structuring).toContain('If the research says the brand sells products online');
    });

    it('keeps the rules as they were for another kind of site', async () => {
      await suggest({ ...brand, siteType: 'b2b' });
      const { research, structuring } = asked();
      expect(research).not.toContain('BUYING');
      expect(research).toContain('Topics should be diverse');
      expect(structuring).not.toContain('online store');
    });

    it('refuses a kind of site it does not know', async () => {
      expect((await suggest({ ...brand, siteType: 'shop' })).status).toBe(400);
      expect(webResearch).not.toHaveBeenCalled();
    });
  });
});
