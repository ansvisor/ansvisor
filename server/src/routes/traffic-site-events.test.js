import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';
import { orderKey } from '../lib/traffic-events.js';

/**
 * POST /track/:trackingCode and the page's own events (00619): a GA4
 * purchase or generate_lead the snippet read ('analytics') and an embedded
 * form ('embed') are stored through record_site_event_conversion, which
 * says whether they are one already counted, and then take a thank-you
 * page's conversion of their goal away. A call, a form or a Shopify order
 * stored takes the visitor's analytics and embedded conversions of its
 * class away, and one that names the order an analytics event named first
 * takes its place. Always for the brand the tracking code names; nothing
 * the body carries beyond what the schema reads.
 */

const inserted = [];
const updated = [];
const rpcs = [];
let conversionsOn = true;
/** Each insert's error in turn (null: stored). */
let insertErrors = [];
/** What each function answers. */
let answers = {};

vi.mock('../config/supabase.js', () => ({
  default: {
    from: (table) => {
      const chain = {
        select: (columns) => {
          chain.columns = columns;
          return chain;
        },
        eq: () => chain,
        is: () => chain,
        gte: () => chain,
        order: () => chain,
        limit: async () => ({ data: [], error: null }),
        single: async () =>
          chain.columns === 'conversions_enabled'
            ? { data: { conversions_enabled: conversionsOn }, error: null }
            : { data: { id: 'b1', organization_id: 'o1' }, error: null },
        maybeSingle: async () => ({ data: null, error: null }),
        insert: async (row) => {
          const error = insertErrors.shift() ?? null;
          if (error) return { error };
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
      return { data: name in answers ? answers[name] : true, error: null };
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
  conversionsOn = true;
  insertErrors = [];
  answers = {};
  clearConversionTagNotes();
  clearThankYouPages();
});

const VISITOR = 'Vq3xT0mZ8kLp2RwYbN5sQa';
const DUPLICATE = { code: '23505', message: 'duplicate key value violates unique constraint' };

const send = (body) =>
  fetch(baseUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
    body: JSON.stringify(body),
  });

const conversion = (extra) =>
  send({
    k: 'cv',
    id: VISITOR,
    u: 'https://shop.example/checkout/thanks',
    f: { s: 'chatgpt.com', u: 'https://shop.example/blog/gift-guide', at: Date.now() - 60_000 },
    ...extra,
  });

const purchase = (extra) =>
  conversion({ g: 'order', o: 'analytics', ref: 'T1001', val: 129.5, cur: 'EUR', ...extra });

const names = () => rpcs.map((r) => r.name);
const callsOf = (name) => rpcs.filter((r) => r.name === name);

describe('the page’s own purchase and lead events (00619)', () => {
  it('stores a purchase as an order with its amount, through the database’s rules', async () => {
    expect((await purchase()).status).toBe(204);
    expect(inserted).toEqual([]);
    expect(names()).toEqual(['record_site_event_conversion', 'drop_thank_you_conversions']);
    expect(callsOf('record_site_event_conversion')[0].args).toEqual({
      p_brand_id: 'b1',
      p_visitor_id: VISITOR,
      p_origin: 'analytics',
      p_goal: 'order',
      p_label: null,
      p_url: 'https://shop.example/checkout/thanks',
      p_value: 129.5,
      p_currency: 'EUR',
      p_order_ref: orderKey('b1', 'T1001'),
      p_first_source: 'chatgpt.com',
      p_first_url: 'https://shop.example/blog/gift-guide',
      p_first_at: expect.any(String),
    });
    // The thank-you page of the same goal gives way to it.
    expect(callsOf('drop_thank_you_conversions')[0].args).toEqual({
      p_brand_id: 'b1',
      p_visitor_id: VISITOR,
      p_goal: 'order',
    });
    // It came from the tag: the tag works.
    expect(updated[0]?.fields).toHaveProperty('conversion_tag_seen_at');
  });

  it('stores a generate_lead as a signup form', async () => {
    await conversion({ g: 'signup', o: 'analytics' });
    expect(callsOf('record_site_event_conversion')[0].args).toMatchObject({
      p_origin: 'analytics',
      p_goal: 'signup',
      p_order_ref: null,
    });
  });

  it('counts an order once: a reload names the same order, which the database has already', async () => {
    await purchase();
    answers.record_site_event_conversion = false;
    await purchase();
    const [first, again] = callsOf('record_site_event_conversion');
    expect(again.args.p_order_ref).toBe(first.args.p_order_ref);
    // Not stored the second time: nothing more follows.
    expect(names()).toEqual([
      'record_site_event_conversion',
      'drop_thank_you_conversions',
      'record_site_event_conversion',
    ]);
  });

  it('drops a purchase without its transaction id: a reload would count it again', async () => {
    await purchase({ ref: undefined });
    expect(rpcs).toEqual([]);
    expect(inserted).toEqual([]);
  });

  it('lets the site’s own order win: its call takes the analytics order’s place', async () => {
    // The same order, told first by the analytics: the call's insert meets its id.
    insertErrors = [DUPLICATE];
    answers.drop_site_event_conversions = 1;
    await conversion({ g: 'order', o: 'call', ref: 'T1001', val: 130, cur: 'EUR' });
    expect(callsOf('drop_site_event_conversions')[0].args).toEqual({
      p_brand_id: 'b1',
      p_visitor_id: VISITOR,
      p_goal: 'order',
    });
    expect(inserted).toEqual([
      {
        table: 'ai_traffic_events',
        row: expect.objectContaining({
          origin: 'call',
          value: 130,
          order_ref: orderKey('b1', 'T1001'),
        }),
      },
    ]);
    expect(names()).toContain('drop_thank_you_conversions');
  });

  it('counts an order the call or the pixel sent again once, as before', async () => {
    insertErrors = [DUPLICATE];
    answers.drop_site_event_conversions = 0;
    await conversion({ g: 'order', o: 'shopify', ref: '1001', val: 59, cur: 'USD' });
    expect(inserted).toEqual([]);
    expect(names()).toEqual(['drop_site_event_conversions']);
  });

  it('takes the visitor’s analytics and embedded conversions of its class away after a form', async () => {
    await conversion({ u: 'https://acme.example/contact', g: 'demo', o: 'form', n: 'contact' });
    expect(inserted).toHaveLength(1);
    expect(names()).toEqual(['drop_thank_you_conversions', 'drop_site_event_conversions']);
    expect(callsOf('drop_site_event_conversions')[0].args.p_goal).toBe('demo');
  });

  it('stores nothing, and asks nothing, with conversions off', async () => {
    conversionsOn = false;
    await purchase();
    await conversion({ g: 'demo', o: 'embed', n: 'Calendly' });
    expect(rpcs).toEqual([]);
    expect(inserted).toEqual([]);
  });

  it('notes a test purchase as the test’s conversion, and stores nothing', async () => {
    await send({
      k: 'cv',
      id: 'ansvisor-test-abc12345',
      u: 'https://shop.example/checkout/thanks',
      f: { s: 'test', u: 'https://shop.example/', at: Date.now() - 60_000 },
      g: 'order',
      o: 'analytics',
      ref: 'T1001',
      test: 1,
    });
    expect(rpcs).toEqual([]);
    expect(updated[0].fields).toMatchObject({
      conversion_test_goal: 'order',
      conversion_test_path: '/checkout/thanks',
    });
  });
});

describe('embedded forms (00619)', () => {
  it('stores a booking with its vendor’s name, never anything the body adds', async () => {
    await conversion({
      u: 'https://acme.example/book?email=ann@example.com',
      g: 'demo',
      o: 'embed',
      n: 'Calendly',
      // Nothing a page should send, and none of it is read.
      email: 'ann@example.com',
      fields: [{ name: 'phone', value: '+90 555 000 00 00' }],
    });
    expect(callsOf('record_site_event_conversion')[0].args).toMatchObject({
      p_origin: 'embed',
      p_goal: 'demo',
      p_label: 'Calendly',
      p_url: 'https://acme.example/book',
      p_order_ref: null,
    });
    // The whole number: a random id can hold 555 by chance.
    expect(JSON.stringify(rpcs)).not.toMatch(/ann@example|555 000/);
  });
});
