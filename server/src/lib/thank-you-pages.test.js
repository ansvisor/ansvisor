import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Thank-you pages (00616): a pageview's address against the brand's pages,
 * the pages remembered a minute, a match written through
 * record_thank_you_conversion, a site's own conversion dropping the page's
 * through drop_thank_you_conversions, and a test on a page made a test
 * conversion of its goal.
 */

const reads = [];
const rpcs = [];
let pages = [];
let readError = null;

vi.mock('../config/supabase.js', () => ({
  default: {
    from: (table) => {
      const read = { table, filters: [] };
      const chain = {
        select: (columns) => {
          read.columns = columns;
          return chain;
        },
        eq: (column, value) => {
          read.filters.push([column, value]);
          return chain;
        },
        limit: async (n) => {
          read.limit = n;
          reads.push(read);
          return readError ? { data: null, error: readError } : { data: pages, error: null };
        },
      };
      return chain;
    },
    rpc: async (name, args) => {
      rpcs.push({ name, args });
      return { data: true, error: null };
    },
  },
}));
vi.mock('./logger.js', () => {
  const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
  return { default: logger, logger };
});

const {
  RULES_TTL_MS,
  clearThankYouPages,
  countThankYouPages,
  dropThankYouPages,
  matchingPages,
  pageTarget,
  thankYouPagesOf,
  thankYouTest,
} = await import('./thank-you-pages.js');

beforeEach(() => {
  reads.length = 0;
  rpcs.length = 0;
  readError = null;
  pages = [
    { id: 'r-thanks', goal: 'demo', match_key: '/thank-you' },
    { id: 'r-sent', goal: 'signup', match_key: '/contact?sent=1' },
  ];
  clearThankYouPages();
});

const ROW = {
  brand_id: 'b1',
  visitor_id: 'Vq3xT0mZ8kLp2RwYbN5sQa',
  kind: 'page',
  url: 'https://acme.example/thank-you',
  first_source: 'chatgpt.com',
  first_url: 'https://acme.example/blog/crm',
  first_at: '2026-12-13T10:00:00.000Z',
};

describe('pageTarget', () => {
  it('is the path and the query string, lowercased, never the host', () => {
    expect(pageTarget('https://Acme.Example/Thank-You?Plan=Pro#done')).toBe('/thank-you?plan=pro');
    expect(pageTarget('https://thank-you.example/')).toBe('/');
  });

  it('keys the path as the journeys’ page keys do: decoded, without a trailing slash', () => {
    expect(pageTarget('https://acme.example/te%C5%9Fekk%C3%BCrler/')).toBe('/teşekkürler');
    expect(pageTarget('https://acme.example/contact/?sent=1')).toBe('/contact?sent=1');
    expect(pageTarget('https://acme.example/a%ZZ')).toBe('/a%zz');
  });

  it('is null for what isn’t an http(s) address', () => {
    expect(pageTarget('javascript:alert(1)')).toBeNull();
    expect(pageTarget('not a url')).toBeNull();
    expect(pageTarget(undefined)).toBeNull();
  });
});

describe('matchingPages', () => {
  const keyed = [
    { id: 'a', goal: 'demo', key: '/thank-you' },
    { id: 'b', goal: 'signup', key: '?sent=1' },
  ];

  it('takes the pages whose key the address contains, case set aside', () => {
    expect(matchingPages(keyed, pageTarget('https://acme.example/THANK-YOU/demo'))).toEqual([
      keyed[0],
    ]);
    expect(matchingPages(keyed, pageTarget('https://acme.example/contact?SENT=1&x=2'))).toEqual([
      keyed[1],
    ]);
  });

  it('never matches the host, and nothing without a target', () => {
    expect(matchingPages(keyed, pageTarget('https://thank-you.example/pricing'))).toEqual([]);
    expect(matchingPages(keyed, null)).toEqual([]);
    expect(matchingPages([{ id: 'c', goal: 'demo', key: '' }], '/anything')).toEqual([]);
  });
});

describe('thankYouPagesOf', () => {
  it('reads the brand’s pages by its id, and remembers them a minute', async () => {
    const now = Date.parse('2026-12-13T12:00:00Z');
    expect(await thankYouPagesOf('b1', { now })).toEqual([
      { id: 'r-thanks', goal: 'demo', key: '/thank-you' },
      { id: 'r-sent', goal: 'signup', key: '/contact?sent=1' },
    ]);
    expect(reads).toEqual([
      {
        table: 'brand_thank_you_pages',
        columns: 'id, goal, match_key',
        filters: [['brand_id', 'b1']],
        limit: 20,
      },
    ]);
    await thankYouPagesOf('b1', { now: now + RULES_TTL_MS - 1 });
    expect(reads).toHaveLength(1);
    await thankYouPagesOf('b1', { now: now + RULES_TTL_MS });
    expect(reads).toHaveLength(2);
  });

  it('reads again at once when asked for fresh pages (a test)', async () => {
    await thankYouPagesOf('b1');
    await thankYouPagesOf('b1', { fresh: true });
    expect(reads).toHaveLength(2);
  });

  it('reads a failed read as none, and remembers that too', async () => {
    readError = { message: 'relation "brand_thank_you_pages" does not exist' };
    expect(await thankYouPagesOf('b1')).toEqual([]);
    await thankYouPagesOf('b1');
    expect(reads).toHaveLength(1);
  });
});

describe('countThankYouPages', () => {
  it('writes a matching page’s conversion through record_thank_you_conversion', async () => {
    await countThankYouPages('b1', ROW, 'https://acme.example/thank-you?email=ann@example.com');
    expect(rpcs).toEqual([
      {
        name: 'record_thank_you_conversion',
        args: {
          p_brand_id: 'b1',
          p_rule_id: 'r-thanks',
          p_target: '/thank-you?email=ann@example.com',
          p_visitor_id: ROW.visitor_id,
          p_url: ROW.url,
          p_first_source: 'chatgpt.com',
          p_first_url: 'https://acme.example/blog/crm',
          p_first_at: ROW.first_at,
        },
      },
    ]);
  });

  it('matches the query string the stored address leaves out', async () => {
    await countThankYouPages(
      'b1',
      { ...ROW, url: 'https://acme.example/contact' },
      'https://acme.example/contact?sent=1',
    );
    expect(rpcs.map(({ args }) => args.p_rule_id)).toEqual(['r-sent']);
  });

  it('writes nothing for a page that is none of them', async () => {
    await countThankYouPages('b1', ROW, 'https://acme.example/pricing');
    await countThankYouPages('b1', ROW, 'https://acme.example/contact');
    expect(rpcs).toEqual([]);
  });
});

describe('dropThankYouPages', () => {
  const conversion = (origin) => ({ ...ROW, kind: 'conversion', goal: 'demo', origin });

  it('drops the page conversions of a call’s, a form’s or an order’s goal', async () => {
    await dropThankYouPages('b1', conversion('call'));
    await dropThankYouPages('b1', conversion('form'));
    await dropThankYouPages('b1', conversion('shopify'));
    expect(rpcs).toEqual(
      Array(3).fill({
        name: 'drop_thank_you_conversions',
        args: { p_brand_id: 'b1', p_visitor_id: ROW.visitor_id, p_goal: 'demo' },
      }),
    );
  });

  it('leaves pageviews and page conversions alone', async () => {
    await dropThankYouPages('b1', ROW);
    await dropThankYouPages('b1', conversion('page'));
    expect(rpcs).toEqual([]);
  });
});

describe('thankYouTest', () => {
  const testPage = { kind: 'page', goal: null, path: '/thank-you/demo' };

  it('makes a test pageview on a page a test conversion of its goal, read fresh', async () => {
    await thankYouPagesOf('b1');
    pages = [...pages, { id: 'r-demo', goal: 'booking', match_key: '/thank-you/demo' }];
    expect(await thankYouTest('b1', testPage, 'https://acme.example/thank-you/demo')).toEqual({
      kind: 'conversion',
      // The page that names it the most closely.
      goal: 'booking',
      path: '/thank-you/demo',
    });
    expect(reads).toHaveLength(2);
  });

  it('leaves any other test as it was', async () => {
    expect(await thankYouTest('b1', testPage, 'https://acme.example/pricing')).toBe(testPage);
    const conversion = { kind: 'conversion', goal: 'signup', path: '/thank-you' };
    expect(await thankYouTest('b1', conversion, 'https://acme.example/thank-you')).toBe(conversion);
    expect(await thankYouTest('b1', null, 'https://acme.example/thank-you')).toBeNull();
    expect(rpcs).toEqual([]);
  });
});
