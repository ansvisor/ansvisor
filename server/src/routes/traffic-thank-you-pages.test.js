import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';

/**
 * POST /track/:trackingCode and the brand's thank-you pages (00616): a
 * journey's pageview stored on one of them is counted as its conversion
 * (record_thank_you_conversion), a call, a form or a Shopify order stored
 * after it drops the page's conversions of its goal
 * (drop_thank_you_conversions), and a test pageview on one notes a test
 * conversion of its goal and stores nothing. Always for the brand the
 * tracking code names.
 */

const inserted = [];
const updated = [];
const rpcs = [];
const pagesReads = [];
let conversionsOn = true;
let earlierCount = 0;
let insertError = null;

vi.mock('../config/supabase.js', () => ({
  default: {
    from: (table) => {
      const filters = [];
      const chain = {
        select: (columns) => {
          chain.columns = columns;
          return chain;
        },
        eq: (col, val) => {
          filters.push([col, val]);
          return chain;
        },
        is: () => chain,
        gte: () => chain,
        order: () => chain,
        limit: async () => {
          if (table === 'brand_thank_you_pages') {
            pagesReads.push(filters);
            return {
              data: [
                { id: 'r-thanks', goal: 'demo', match_key: '/thank-you' },
                { id: 'r-sent', goal: 'signup', match_key: '/contact?sent=1' },
              ],
              error: null,
            };
          }
          return { data: Array(earlierCount).fill({ id: 'e' }), error: null };
        },
        single: async () =>
          chain.columns === 'conversions_enabled'
            ? { data: { conversions_enabled: conversionsOn }, error: null }
            : { data: { id: 'b1', organization_id: 'o1' }, error: null },
        maybeSingle: async () => ({ data: null, error: null }),
        insert: async (row) => {
          if (insertError) return { error: insertError };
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
    rpc: async (name, args) => {
      rpcs.push({ name, args });
      return { data: true, error: null };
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
vi.mock('../lib/traffic-visits.js', () => ({ findVisitOf: vi.fn() }));
vi.mock('../lib/active-subscriptions.js', () => ({ isOrgActiveCached: async () => true }));
vi.mock('../lib/visitor-key.js', () => ({ visitorKey: async () => 'vk-b1' }));

const { clearConversionTagNotes } = await import('../lib/conversion-tag-status.js');
const { clearThankYouPages } = await import('../lib/thank-you-pages.js');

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
  rpcs.length = 0;
  pagesReads.length = 0;
  conversionsOn = true;
  earlierCount = 0;
  insertError = null;
  clearConversionTagNotes();
  clearThankYouPages();
});

const VISITOR = 'Vq3xT0mZ8kLp2RwYbN5sQa';

const send = (body) =>
  fetch(baseUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
    body: JSON.stringify(body),
  });

const journey = (u, extra) =>
  send({
    id: VISITOR,
    u,
    f: { s: 'chatgpt.com', u: 'https://acme.example/blog/crm', at: Date.now() - 60_000 },
    ...extra,
  });

const test = (u, extra) =>
  send({
    id: 'ansvisor-test-abc12345',
    u,
    f: { s: 'test', u: 'https://acme.example/pricing', at: Date.now() - 60_000 },
    test: 1,
    ...extra,
  });

const names = () => rpcs.map(({ name }) => name);

describe('POST /track/:trackingCode: thank-you pages (00616)', () => {
  it('stores the pageview, then counts it as the page’s conversion for the brand', async () => {
    expect(
      (await journey('https://acme.example/thank-you?email=ann@example.com', { k: 'pv' })).status,
    ).toBe(204);
    expect(inserted.map(({ row }) => [row.kind, row.url])).toEqual([
      ['page', 'https://acme.example/thank-you'],
    ]);
    expect(rpcs).toEqual([
      {
        name: 'record_thank_you_conversion',
        args: expect.objectContaining({
          p_brand_id: 'b1',
          p_rule_id: 'r-thanks',
          p_target: '/thank-you?email=ann@example.com',
          p_visitor_id: VISITOR,
          p_url: 'https://acme.example/thank-you',
          p_first_source: 'chatgpt.com',
        }),
      },
    ]);
    // The brand's pages, read by the brand the tracking code names.
    expect(pagesReads).toEqual([[['brand_id', 'b1']]]);
  });

  it('reads the brand’s pages once a minute, not per pageview', async () => {
    await journey('https://acme.example/thank-you', { k: 'pv' });
    await journey('https://acme.example/pricing', { k: 'pv' });
    await journey('https://acme.example/contact?sent=1', { k: 'pv' });
    expect(pagesReads).toHaveLength(1);
    expect(rpcs.map(({ args }) => args.p_rule_id)).toEqual(['r-thanks', 'r-sent']);
  });

  it('call wins, page first: a call stored after the page drops the page’s conversions of its goal', async () => {
    await journey('https://acme.example/thank-you', { k: 'pv' });
    await journey('https://acme.example/thank-you', { k: 'cv', g: 'demo', o: 'call' });
    // And the page's own analytics and embedded forms of its class (00619, site-events.js).
    expect(names()).toEqual([
      'record_thank_you_conversion',
      'drop_thank_you_conversions',
      'drop_site_event_conversions',
    ]);
    expect(rpcs[1].args).toEqual({ p_brand_id: 'b1', p_visitor_id: VISITOR, p_goal: 'demo' });
  });

  it('call wins, call first: the page’s conversion is still asked of the database, which keeps the rule', async () => {
    await journey('https://acme.example/demo', { k: 'cv', g: 'demo', o: 'form' });
    await journey('https://acme.example/thank-you', { k: 'pv' });
    // The form drops nothing yet; record_thank_you_conversion finds the form and writes none (00616).
    expect(names()).toEqual([
      'drop_thank_you_conversions',
      'drop_site_event_conversions',
      'record_thank_you_conversion',
    ]);
  });

  it('drops for a Shopify order too, and for nothing that wasn’t stored', async () => {
    await journey('https://acme.example/thank-you', {
      k: 'cv',
      g: 'order',
      o: 'shopify',
      ref: '1001',
    });
    expect(names()).toEqual(['drop_thank_you_conversions', 'drop_site_event_conversions']);
    rpcs.length = 0;
    insertError = { code: '23505', message: 'duplicate key' };
    await journey('https://acme.example/thank-you', {
      k: 'cv',
      g: 'order',
      o: 'shopify',
      ref: '1001',
    });
    await journey('https://acme.example/thank-you', { k: 'pv' });
    // An order sent again only asks whether the page's analytics told it first (00619): it
    // didn't (no row went), so nothing is retried and no thank-you page is dropped.
    expect(names()).toEqual(['drop_site_event_conversions']);
  });

  it('counts nothing for a pageview past the visitor’s limit, nor with conversions off', async () => {
    earlierCount = 300;
    await journey('https://acme.example/thank-you', { k: 'pv' });
    earlierCount = 0;
    conversionsOn = false;
    await journey('https://acme.example/thank-you', { k: 'pv' });
    expect(inserted).toEqual([]);
    expect(rpcs).toEqual([]);
  });

  it('notes a test pageview on a page as a test conversion of its goal, storing nothing', async () => {
    expect((await test('https://acme.example/contact/?sent=1', { k: 'pv' })).status).toBe(204);
    expect(inserted).toEqual([]);
    expect(rpcs).toEqual([]);
    expect(updated).toEqual([
      {
        table: 'brands',
        fields: {
          conversion_tag_seen_at: expect.any(String),
          conversion_test_at: expect.any(String),
          conversion_test_goal: 'signup',
          // The page's path, never its query string.
          conversion_test_path: '/contact/',
        },
        id: 'b1',
      },
    ]);
  });

  it('notes a test pageview on any other page as the tag seen only', async () => {
    await test('https://acme.example/pricing', { k: 'pv' });
    expect(updated.map(({ fields }) => Object.keys(fields))).toEqual([['conversion_tag_seen_at']]);
    expect(inserted).toEqual([]);
  });
});
