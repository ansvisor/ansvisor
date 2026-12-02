import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';

/**
 * POST /api/competitors/suggest: the brand's competitors from a web search
 * of its site and market, and whether the brand itself sells products
 * online, which setup uses to turn on Shopping mode.
 */

const generateObject = vi.fn();
const webResearch = vi.fn();
vi.mock('ai', () => ({ generateObject }));
vi.mock('../lib/ai-provider.js', () => ({ resolveModel: vi.fn(() => 'model') }));
vi.mock('../lib/web-research.js', () => ({ webResearch }));
vi.mock('../lib/retry.js', () => ({ withRetry: (fn) => fn() }));
// The caller may (the role rule's own tests: run-roles.test.js).
vi.mock('../lib/access.js', () => ({
  MANAGER_ROLES: ['admin', 'manager'],
  allowRole: vi.fn(async () => true),
}));

const { default: router } = await import('./competitors.js');

const competitors = [
  { name: 'Blue Bottle', domain: 'bluebottlecoffee.com' },
  { name: 'Trade', domain: 'drinktrade.com' },
  { name: 'Atlas Coffee Club', domain: 'atlascoffeeclub.com' },
];

let server;
let baseUrl;

beforeEach(async () => {
  vi.clearAllMocks();
  webResearch.mockResolvedValue({ text: 'research', searched: true, sources: 3 });
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    req.user = { id: 'u1' };
    req.log = { error: vi.fn(), info: vi.fn() };
    next();
  });
  app.use('/api/competitors', router);
  await new Promise((resolve) => {
    server = app.listen(0, resolve);
  });
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

afterEach(() => new Promise((resolve) => server.close(resolve)));

const suggest = (body) =>
  fetch(`${baseUrl}/api/competitors/suggest`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

describe('POST /api/competitors/suggest', () => {
  it('returns the competitors and whether the brand sells online', async () => {
    generateObject.mockResolvedValue({ object: { competitors, isEcommerce: true } });
    const res = await suggest({
      brandName: 'Acme Coffee',
      website: 'acmecoffee.com',
      region: 'US',
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ competitors, isEcommerce: true });

    // The research asks it, and the structuring step reads it from there.
    const [, researchPrompt] = webResearch.mock.calls[0];
    expect(researchPrompt).toContain(
      '"Acme Coffee" itself sells products that shoppers buy online',
    );
    // Optional, so an answer without it still structures the competitors.
    const { schema } = generateObject.mock.calls[0][0];
    expect(schema.safeParse({ competitors }).success).toBe(true);
    expect(schema.shape.isEcommerce.safeParse(true).success).toBe(true);
  });

  it('says no when the answer has no verdict', async () => {
    generateObject.mockResolvedValue({ object: { competitors } });
    const res = await suggest({ brandName: 'Acme Analytics' });
    expect(await res.json()).toEqual({ competitors, isEcommerce: false });
  });

  it('needs a brand name', async () => {
    expect((await suggest({})).status).toBe(400);
    expect(webResearch).not.toHaveBeenCalled();
  });

  it('refuses a body past the setup limits before asking any model (#1611)', async () => {
    const res = await suggest({ brandName: 'Acme Coffee', description: 'x'.repeat(2001) });
    expect(res.status).toBe(400);
    expect(webResearch).not.toHaveBeenCalled();
    expect(generateObject).not.toHaveBeenCalled();
  });

  it("asks for the category's global leaders and the local rivals in the market", async () => {
    generateObject.mockResolvedValue({ object: { competitors, isEcommerce: true } });
    await suggest({ brandName: 'Lacoste', website: 'www.lacoste.com.tr', region: 'TR' });
    const [, researchPrompt] = webResearch.mock.calls[0];
    expect(researchPrompt).toContain('in two groups, and include both');
    expect(researchPrompt).toContain(
      `1. Global category leaders: 2-4 of the best-known brands worldwide in "Lacoste"'s main category`,
    );
    // The runtime's English name: Türkiye, or Turkey in an older one.
    expect(researchPrompt).toMatch(/as long as they also sell in (Türkiye|Turkey)\./);
    expect(researchPrompt).toMatch(
      /2\. Local rivals: 3-6 companies a customer in (Türkiye|Turkey) would actually compare it with/,
    );
    expect(researchPrompt).toContain('List each company once');
    // No longer told to leave global brands out.
    expect(researchPrompt).not.toContain('over global brands outside that market');
    const { system } = generateObject.mock.calls[0][0];
    expect(system).toContain('Keep both the global category leaders and the local rivals');
  });

  it('returns each company once, never the brand itself', async () => {
    generateObject.mockResolvedValue({
      object: {
        competitors: [
          { name: 'Ralph Lauren', domain: 'ralphlauren.com' },
          { name: 'U.S. Polo Assn.', domain: 'uspoloassn.com.tr' },
          { name: 'Ralph Lauren', domain: 'ralphlauren.com.tr' },
          { name: 'Lacoste', domain: 'lacoste.com' },
          { name: 'US Polo Assn', domain: 'uspoloassn.com.tr' },
        ],
        isEcommerce: true,
      },
    });
    const res = await suggest({
      brandName: 'Lacoste',
      website: 'www.lacoste.com.tr',
      region: 'TR',
    });
    expect((await res.json()).competitors).toEqual([
      { name: 'Ralph Lauren', domain: 'ralphlauren.com' },
      { name: 'U.S. Polo Assn.', domain: 'uspoloassn.com.tr' },
    ]);
  });
});
