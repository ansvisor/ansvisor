import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';

/**
 * POST /track/:trackingCode and the conversions card's status (00615): an
 * event from a tag with conversions notes that the tag works, at most once
 * per brand every ten minutes; a test from the card's Test link (test: 1)
 * notes its conversion on the brand, and is never stored as a journey's
 * event or a visit. Always for the brand the tracking code names.
 */

const inserted = [];
const updated = [];
let conversionsOn = true;
// The brands reads' filters: which brand each read and write was for.
const brandFilters = [];

vi.mock('../config/supabase.js', () => ({
  default: {
    from: (table) => {
      const chain = {
        select: (columns) => {
          chain.columns = columns;
          return chain;
        },
        eq: (col, val) => {
          if (table === 'brands') brandFilters.push([chain.columns, col, val]);
          return chain;
        },
        is: () => chain,
        gte: () => chain,
        order: () => chain,
        limit: () =>
          table === 'ai_traffic_events' ? Promise.resolve({ data: [], error: null }) : chain,
        single: async () =>
          chain.columns === 'conversions_enabled'
            ? { data: { conversions_enabled: conversionsOn }, error: null }
            : { data: { id: 'b1', organization_id: 'o1' }, error: null },
        maybeSingle: async () => ({ data: null, error: null }),
        insert: async (row) => {
          inserted.push({ table, row });
          return { error: null };
        },
        update: (fields) => ({
          eq: async (col, val) => {
            updated.push({ table, fields, [col]: val });
            return { error: null };
          },
        }),
      };
      return chain;
    },
  },
}));
vi.mock('../middleware/rate-limiter.js', () => ({
  trafficLimiter: (req, res, next) => next(),
  journeyEventLimiter: (req, res, next) => next(),
}));
vi.mock('../lib/logger.js', () => {
  const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
  return { default: logger, logger };
});
const findVisitOf = vi.fn();
vi.mock('../lib/traffic-visits.js', () => ({ findVisitOf: (...args) => findVisitOf(...args) }));
vi.mock('../lib/active-subscriptions.js', () => ({ isOrgActiveCached: async () => true }));
vi.mock('../lib/visitor-key.js', () => ({ visitorKey: async () => 'vk-b1' }));

const { clearConversionTagNotes } = await import('../lib/conversion-tag-status.js');

let server;
let baseUrl;

beforeAll(async () => {
  const { default: router } = await import('./traffic.js');
  const app = express();
  app.use(router);
  await new Promise((resolve) => {
    server = app.listen(0, resolve);
  });
  baseUrl = `http://127.0.0.1:${server.address().port}/track/abcdef123`;
});

afterAll(() => new Promise((resolve) => server.close(resolve)));

beforeEach(() => {
  inserted.length = 0;
  updated.length = 0;
  brandFilters.length = 0;
  conversionsOn = true;
  findVisitOf.mockReset();
  clearConversionTagNotes();
});

const send = (body) =>
  fetch(baseUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=UTF-8', 'X-Forwarded-For': '203.0.113.7' },
    body: JSON.stringify(body),
  });

const journey = (extra) =>
  send({
    id: 'Vq3xT0mZ8kLp2RwYbN5sQa',
    u: 'https://acme.example/thanks?email=ann@example.com',
    f: { s: 'chatgpt.com', u: 'https://acme.example/blog/crm', at: Date.now() - 60_000 },
    ...extra,
  });

const test = (extra) =>
  send({
    id: 'ansvisor-test-abc12345',
    u: 'https://acme.example/thanks?email=ann@example.com',
    f: { s: 'test', u: 'https://acme.example/pricing', at: Date.now() - 60_000 },
    test: 1,
    ...extra,
  });

const tagWrites = () => updated.filter(({ table }) => table === 'brands');

describe('POST /track/:trackingCode: the conversions tag’s status (00615)', () => {
  it('notes a test’s conversion on the brand, never storing it as an event or a visit', async () => {
    expect((await test({ k: 'cv', g: 'signup', o: 'form' })).status).toBe(204);
    expect(inserted).toEqual([]);
    expect(findVisitOf).not.toHaveBeenCalled();
    expect(tagWrites()).toEqual([
      {
        table: 'brands',
        fields: {
          conversion_tag_seen_at: expect.any(String),
          conversion_test_at: expect.any(String),
          conversion_test_goal: 'signup',
          // The page's path, never its query string.
          conversion_test_path: '/thanks',
        },
        // The brand the tracking code names, read by its code.
        id: 'b1',
      },
    ]);
    expect(brandFilters).toContainEqual(['id, organization_id', 'tracking_code', 'abcdef123']);
  });

  it('notes a test’s page as the tag seen, and stores nothing', async () => {
    expect((await test({ k: 'pv' })).status).toBe(204);
    expect(inserted).toEqual([]);
    expect(tagWrites().map(({ fields }) => Object.keys(fields))).toEqual([
      ['conversion_tag_seen_at'],
    ]);
  });

  it('notes the tag seen from a journey’s events at most once in ten minutes, and stores them', async () => {
    await journey({ k: 'pv' });
    await journey({ k: 'cv', g: 'demo' });
    expect(inserted.map(({ table }) => table)).toEqual(['ai_traffic_events', 'ai_traffic_events']);
    expect(tagWrites()).toEqual([
      { table: 'brands', fields: { conversion_tag_seen_at: expect.any(String) }, id: 'b1' },
    ]);
  });

  it('doesn’t take the Shopify pixel’s order for the tag', async () => {
    await journey({ k: 'cv', g: 'order', o: 'shopify', ref: '1001' });
    expect(inserted).toHaveLength(1);
    expect(tagWrites()).toEqual([]);
  });

  it('notes nothing while the brand has conversions off, and nothing malformed', async () => {
    conversionsOn = false;
    await test({ k: 'cv', g: 'signup' });
    await journey({ k: 'pv' });
    conversionsOn = true;
    await test({ k: 'cv' });
    await test({ k: 'cv', g: 'signup', test: 2 });
    expect(tagWrites()).toEqual([]);
    expect(inserted).toEqual([]);
  });

  it('never counts a visit marked as a test', async () => {
    const res = await send({
      u: 'https://acme.example/pricing?ansvisor_test=1',
      r: 'https://chatgpt.com/',
      s: 'chatgpt.com',
      a: 'Mozilla/5.0',
      test: 1,
    });
    expect(res.status).toBe(204);
    expect(inserted).toEqual([]);
    expect(findVisitOf).not.toHaveBeenCalled();
  });

  it('keeps no thank-you survey answer sent from a test', async () => {
    const res = await send({
      k: 'sv',
      id: 'ansvisor-test-abc12345',
      u: 'https://acme.example/thanks',
      a: 'chatgpt',
      s: 'test',
      g: 'signup',
      o: 'form',
      test: 1,
    });
    expect(res.status).toBe(204);
    expect(inserted).toEqual([]);
    expect(tagWrites()).toEqual([]);
  });
});
