import { beforeEach, describe, expect, it, vi } from 'vitest';
import { resolve } from '../../../config/action-engine.js';

vi.mock('../../../config/supabase.js', () => ({ default: { from: vi.fn(), rpc: vi.fn() } }));

import {
  MAX_LINK_FROM,
  MAX_WORK_PROMPTS,
  addressForms,
  linkFromPages,
  FANOUT_ANSWERS_READ,
  PLACE_ROWS_READ,
  SOURCE_ANSWERS_READ,
  readWorkContext,
  signalPromptIds,
  workPromptIds,
} from './work-context.js';

/**
 * What an action's tasks can name beyond its payload (AC maturity plan,
 * PR 2), read with the admin client: its kept prompts are read back as the
 * brand's own, so an id on the payload never reaches another brand's rows.
 */

const BRAND = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const P1 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';
const P2 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2';
const P3 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa3';

let queries;
let rows;
let errors;

/** A stand-in for the admin client that records each query's calls. */
const db = {
  from: (table) => {
    const query = { table, calls: [] };
    queries.push(query);
    const chain = {};
    for (const method of ['select', 'eq', 'neq', 'not', 'in', 'gte', 'order', 'limit']) {
      chain[method] = (...args) => {
        query.calls.push([method, ...args]);
        return chain;
      };
    }
    const result = () => ({
      data: errors[table] ? null : (rows[table] ?? []),
      error: errors[table] ?? null,
    });
    chain.then = (resolve) => resolve(result());
    chain.maybeSingle = async () => {
      const { data, error } = result();
      return { data: data?.[0] ?? null, error };
    };
    return chain;
  },
};

const callsOf = (table, method) =>
  (queries.find((q) => q.table === table)?.calls ?? []).filter((call) => call[0] === method);

beforeEach(() => {
  queries = [];
  errors = {};
  rows = {
    prompts: [
      { id: P1, text: ' First prompt ' },
      { id: P2, text: 'Second prompt' },
    ],
    brands: [{ site_type: null, industry: null, shopping_mode_enabled: false }],
    site_pages: [{ url: 'https://site.example/guides/a', title: 'A', h1: null, description: null }],
  };
});

describe('workPromptIds', () => {
  it('keeps valid ids once, at most as many as the action keeps', () => {
    const many = Array.from(
      { length: 60 },
      (_, i) => `aaaaaaaa-aaaa-4aaa-8aaa-${String(i).padStart(12, '0')}`,
    );
    expect(workPromptIds({ promptIds: [P1, P1, 'nope', 7, P2] })).toEqual([P1, P2]);
    expect(workPromptIds({ promptIds: many })).toHaveLength(MAX_WORK_PROMPTS);
    expect(workPromptIds({})).toEqual([]);
  });
});

describe('readWorkContext', () => {
  it("reads its prompts back as the brand's own, in the payload's order", async () => {
    const out = await readWorkContext(BRAND, { promptIds: [P3, P2, P1] }, { db });
    expect(callsOf('prompts', 'eq')).toEqual([['eq', 'prompt_sets.brand_id', BRAND]]);
    expect(callsOf('prompts', 'in')).toEqual([['in', 'id', [P3, P2, P1]]]);
    expect(callsOf('prompts', 'select')[0][1]).toContain('prompt_sets!inner(brand_id)');
    expect(callsOf('brands', 'eq')).toEqual([['eq', 'id', BRAND]]);
    // P3 isn't the brand's: it isn't named.
    expect(out.prompts).toEqual([
      { id: P2, text: 'Second prompt' },
      { id: P1, text: 'First prompt' },
    ]);
  });

  it('reads no prompts for an action that keeps none', async () => {
    const out = await readWorkContext(BRAND, {}, { db });
    expect(queries.some((q) => q.table === 'prompts')).toBe(false);
    expect(out.prompts).toEqual([]);
  });

  it("reads the brand's pages only when the work writes a new page", async () => {
    const out = await readWorkContext(BRAND, { contentExists: false }, { db });
    expect(callsOf('site_pages', 'eq')).toEqual([['eq', 'brand_id', BRAND]]);
    expect(callsOf('site_pages', 'limit')).toEqual([['limit', 500]]);
    expect(out.pages).toHaveLength(1);

    queries = [];
    const update = await readWorkContext(BRAND, { pages: ['https://site.example/a'] }, { db });
    expect(queries.some((q) => q.table === 'site_pages')).toBe(false);
    expect(update.pages).toEqual([]);
  });

  it('says the kind of site only when something does', async () => {
    expect((await readWorkContext(BRAND, {}, { db })).siteType).toBeNull();

    rows.brands = [{ site_type: 'app', industry: null, shopping_mode_enabled: true }];
    expect((await readWorkContext(BRAND, {}, { db })).siteType).toBe('app');

    rows.brands = [{ site_type: null, industry: 'SaaS', shopping_mode_enabled: true }];
    expect((await readWorkContext(BRAND, {}, { db })).siteType).toBe('ecommerce');

    rows.brands = [{ site_type: null, industry: 'Travel & Hospitality' }];
    expect((await readWorkContext(BRAND, {}, { db })).siteType).toBe('b2c');
  });

  it('throws on a failed read, so the caller plans without it', async () => {
    errors.site_pages = { message: 'boom' };
    await expect(readWorkContext(BRAND, { contentExists: false }, { db })).rejects.toThrow(
      'site_pages read: boom',
    );
  });
});

/** AC queue 1b: what a page action's signals don't keep about its pages. */
describe('readWorkContext for a page action', () => {
  const pages = (...paths) => ({
    targetEntity: 'pages',
    targetCount: paths.length,
    targets: paths.map((path) => ({
      id: `https://site.example${path}`,
      label: `https://site.example${path}`,
    })),
  });

  it("names F01's failing checks from each page's latest audit, the brand's own", async () => {
    rows.site_audits = [
      { id: 'old', url: 'https://site.example/a', final_url: null, completed_at: '2026-11-01' },
      { id: 'new', url: 'https://site.example/a/', final_url: null, completed_at: '2026-12-01' },
      { id: 'b', url: 'https://site.example/b', final_url: null, completed_at: '2026-12-02' },
    ];
    rows.audit_signal_results = [
      { audit_id: 'new', signal_key: 'faq-schema' },
      { audit_id: 'b', signal_key: 'faq-schema' },
      { audit_id: 'b', signal_key: 'freshness' },
    ];

    const out = await readWorkContext(BRAND, pages('/a', '/b'), { db, kind: 'fix_low_scores' });

    // Every site_audits read is the brand's, and the results are read only
    // for its pages' latest audits.
    const audits = queries.filter((q) => q.table === 'site_audits');
    expect(audits).toHaveLength(2);
    for (const q of audits) expect(q.calls).toContainEqual(['eq', 'brand_id', BRAND]);
    expect(callsOf('audit_signal_results', 'in')[0][2].sort()).toEqual(['b', 'new']);
    expect(callsOf('audit_signal_results', 'eq')).toEqual([['eq', 'status', 'fail']]);
    // The check two pages fail first.
    expect(out.checks).toHaveLength(2);
    expect(out.checks[0]).not.toBe('faq-schema');
    expect(out.checks[0]).toMatch(/faq/i);
    expect(out).toMatchObject({ linkFrom: [], pages: [] });
  });

  it("reads F04's mapped prompts back as the brand's own, in the pages' order", async () => {
    rows.prompt_target_urls = [
      { prompt_id: P2, url: 'https://site.example/b' },
      { prompt_id: P1, url: 'https://site.example/a/' },
      { prompt_id: 'not-a-prompt', url: 'https://site.example/a' },
    ];

    const out = await readWorkContext(BRAND, pages('/a', '/b'), { db, kind: 'fix_content_gaps' });

    expect(callsOf('prompt_target_urls', 'in')[0][2]).toEqual(
      addressForms(['https://site.example/a', 'https://site.example/b']),
    );
    expect(callsOf('prompts', 'eq')).toEqual([['eq', 'prompt_sets.brand_id', BRAND]]);
    expect(callsOf('prompts', 'in')).toEqual([['in', 'id', [P1, P2]]]);
    expect(out.prompts.map((p) => p.id)).toEqual([P1, P2]);
  });

  it('keeps the prompts an action already names, over the mapped ones', async () => {
    const payload = { ...pages('/a'), promptIds: [P3] };
    await readWorkContext(BRAND, payload, { db, kind: 'fix_content_gaps' });
    expect(queries.some((q) => q.table === 'prompt_target_urls')).toBe(false);
  });

  it("names F10's pages to link from, the brand's pages on the same subject", async () => {
    rows.site_pages = [
      { url: 'https://site.example/guides/crm-pricing', title: 'CRM pricing explained' },
      { url: 'https://site.example/blog/crm-pricing-tips', title: 'Tips on CRM pricing plans' },
      { url: 'https://site.example/careers', title: 'Careers at Example' },
    ];

    const out = await readWorkContext(BRAND, pages('/guides/crm-pricing'), {
      db,
      kind: 'fix_internal_connectivity',
    });

    expect(callsOf('site_pages', 'eq')).toEqual([['eq', 'brand_id', BRAND]]);
    expect(out.linkFrom).toEqual(['https://site.example/blog/crm-pricing-tips']);
    // A page to link from isn't a new page's: the pages stay unread for that.
    expect(out.pages).toEqual([]);
  });

  it('reads none of them for another kind, or an action not about pages', async () => {
    const out = await readWorkContext(BRAND, pages('/a'), { db, kind: 'fix_canonical_tags' });
    expect(out).toMatchObject({ checks: [], linkFrom: [] });
    await readWorkContext(BRAND, { promptIds: [P1] }, { db, kind: 'fix_low_scores' });
    const tables = new Set(queries.map((q) => q.table));
    for (const table of [
      'site_audits',
      'audit_signal_results',
      'prompt_target_urls',
      'site_pages',
    ]) {
      expect(tables.has(table)).toBe(false);
    }
  });

  it('throws on a failed read, so the tasks are planned without it', async () => {
    errors.site_audits = { message: 'boom' };
    await expect(
      readWorkContext(BRAND, pages('/a'), { db, kind: 'fix_low_scores' }),
    ).rejects.toThrow('site_audits read: boom');
  });
});

describe('linkFromPages', () => {
  it('leaves out the action’s own pages, and keeps the closest few', () => {
    const site = Array.from({ length: 6 }, (_, i) => ({
      url: `https://site.example/crm-pricing-${i}`,
      title: `CRM pricing ${i}`,
    }));
    const from = linkFromPages('https://site.example/crm-pricing-0', [site[1].url], site);
    expect(from).not.toContain(site[0].url);
    expect(from).not.toContain(site[1].url);
    expect(from).toHaveLength(MAX_LINK_FROM);
  });
});

/** AC queue 3: a competitor action's prompts, and the brand's page for each. */
describe('readWorkContext for a competitor action', () => {
  const leads = (...ids) => [
    {
      kind: 'competitor_leads',
      payload: { positions: ids.map((promptId) => ({ promptId, promptText: 'from the signal' })) },
    },
  ];
  const competitors = { targetEntity: 'competitors', targets: [{ id: 'c1', label: 'Rival One' }] };

  it('takes the prompt ids its signals name, valid and once each', () => {
    expect(signalPromptIds([...leads(P2, 'nope', P1, P2), { payload: {} }, null])).toEqual([
      P2,
      P1,
    ]);
    expect(signalPromptIds()).toEqual([]);
  });

  it("reads them back as the brand's own, and each one's first Target URL", async () => {
    rows.prompts = [
      { id: P1, text: 'First prompt' },
      { id: P2, text: 'Second prompt' },
    ];
    rows.prompt_target_urls = [
      { prompt_id: P2, url: 'https://site.example/second', created_at: '2026-12-01' },
      { prompt_id: P2, url: 'https://site.example/later', created_at: '2026-12-02' },
      { prompt_id: P1, url: '/not-an-address', created_at: '2026-12-01' },
    ];
    const out = await readWorkContext(BRAND, competitors, {
      db,
      kind: 'close_competitor_gap',
      signals: leads(P2, P3, P1),
    });
    expect(callsOf('prompts', 'eq')).toContainEqual(['eq', 'prompt_sets.brand_id', BRAND]);
    expect(callsOf('prompts', 'in')).toEqual([['in', 'id', [P2, P3, P1]]]);
    // P3 isn't the brand's: its Target URLs are never read.
    expect(callsOf('prompt_target_urls', 'in')).toEqual([['in', 'prompt_id', [P2, P1]]]);
    expect(out.prompts).toEqual([
      { id: P2, text: 'Second prompt' },
      { id: P1, text: 'First prompt' },
    ]);
    expect(out.targetPages).toEqual([
      { prompt: 'Second prompt', url: 'https://site.example/second' },
    ]);
  });

  it('keeps the prompts the action already names (C05)', async () => {
    await readWorkContext(
      BRAND,
      { promptIds: [P1] },
      { db, kind: 'compete_on_high_value_prompts', signals: leads(P2) },
    );
    expect(callsOf('prompts', 'in')).toEqual([['in', 'id', [P1]]]);
    expect(callsOf('prompt_target_urls', 'in')).toEqual([['in', 'prompt_id', [P1]]]);
  });

  it('reads no Target URLs for another kind, or with no prompts', async () => {
    const other = await readWorkContext(
      BRAND,
      { promptIds: [P1] },
      { db, kind: 'improve_prompt_visibility', signals: leads(P2) },
    );
    expect(other.targetPages).toEqual([]);
    expect(callsOf('prompts', 'in')).toEqual([['in', 'id', [P1]]]);
    await readWorkContext(BRAND, competitors, { db, kind: 'close_competitor_gap' });
    expect(queries.some((q) => q.table === 'prompt_target_urls')).toBe(false);
  });

  it('throws on a failed read, so the tasks are planned without it', async () => {
    errors.prompt_target_urls = { message: 'boom' };
    await expect(
      readWorkContext(BRAND, competitors, {
        db,
        kind: 'close_citation_gap',
        signals: leads(P1),
      }),
    ).rejects.toThrow('prompt_target_urls read: boom');
  });
});

describe('readWorkContext for a third-party source action', () => {
  const NOW = new Date('2026-12-10T03:00:00Z');
  const sources = {
    targetEntity: 'sources',
    targets: [{ id: 'reviews.example', label: 'reviews.example' }],
  };
  const winning = (examplePrompts = [{ id: P1 }, { id: 'nope' }, { id: P2 }]) => [
    {
      kind: 'competitor_winning_source',
      payload: { domain: 'www.Reviews.example', examplePrompts },
    },
  ];
  const answer = (urls, ...named) => ({
    citations: urls.map((url) => ({ url })),
    competitor_mentions: named.map(([competitor_id, mention_count]) => ({
      competitor_id,
      mention_count,
    })),
  });

  it("names the competitor its citing answers name most, from the brand's own answers", async () => {
    rows.prompt_results = [
      answer(['https://reviews.example/a'], ['c1', 1], ['c2', 1]),
      answer(['https://www.reviews.example/b', 'https://reviews.example/c'], ['c2', 3]),
      answer(['https://blog.reviews.example/d'], ['c2', 1], ['c1', 0]),
      answer(['https://notreviews.example/e'], ['c1', 4]),
      answer(['https://reviews.example/f']),
    ];
    rows.competitors = [{ id: 'c2', name: ' Rival Two ' }];
    const out = await readWorkContext(BRAND, sources, {
      db,
      kind: 'earn_third_party_presence',
      signals: winning(),
      now: NOW,
    });
    expect(out.sourceRival).toEqual({ name: 'Rival Two', answers: 3, read: 4 });
    const since = new Date(
      NOW.getTime() - resolve().detection.windowDays * 86_400_000,
    ).toISOString();
    expect(callsOf('prompt_results', 'eq')).toEqual([
      ['eq', 'brand_id', BRAND],
      ['eq', 'mention_count', 0],
    ]);
    expect(callsOf('prompt_results', 'in')).toEqual([['in', 'prompt_id', [P1, P2]]]);
    expect(callsOf('prompt_results', 'gte')).toEqual([['gte', 'created_at', since]]);
    expect(callsOf('prompt_results', 'limit')).toEqual([['limit', SOURCE_ANSWERS_READ]]);
    expect(callsOf('competitors', 'eq')).toEqual([
      ['eq', 'brand_id', BRAND],
      ['eq', 'id', 'c2'],
    ]);
  });

  it('names none when no citing answer names a competitor', async () => {
    rows.prompt_results = [
      answer(['https://reviews.example/a']),
      answer(['https://x.example'], ['c1', 1]),
    ];
    const out = await readWorkContext(BRAND, sources, {
      db,
      kind: 'earn_third_party_presence',
      signals: winning(),
    });
    expect(out.sourceRival).toBeNull();
    expect(queries.some((q) => q.table === 'competitors')).toBe(false);
  });

  it('reads no answers for another kind, a site the brand is named on, or no prompts', async () => {
    const other = await readWorkContext(BRAND, sources, {
      db,
      kind: 'earn_third_party_citations',
      signals: winning(),
    });
    expect(other.sourceRival).toBeNull();
    await readWorkContext(BRAND, sources, {
      db,
      kind: 'earn_third_party_presence',
      signals: [{ kind: 'third_party_presence_gap', payload: { domain: 'reviews.example' } }],
    });
    await readWorkContext(BRAND, sources, {
      db,
      kind: 'earn_third_party_presence',
      signals: winning([{ id: 'nope' }]),
    });
    expect(queries.some((q) => q.table === 'prompt_results')).toBe(false);
  });

  it('throws on a failed read, so the tasks are planned without it', async () => {
    errors.prompt_results = { message: 'boom' };
    await expect(
      readWorkContext(BRAND, sources, {
        db,
        kind: 'earn_third_party_presence',
        signals: winning(),
      }),
    ).rejects.toThrow('prompt_results read: boom');
  });
});

describe('readWorkContext for a search action', () => {
  const NOW = new Date('2026-12-10T03:00:00Z');
  const searches = (...targets) => ({ targetEntity: 'queries', targets });

  it("reads back a Search Console query's matched prompt and its Target URL", async () => {
    rows.prompt_target_urls = [
      { prompt_id: P2, url: 'https://site.example/guides/crm', created_at: '2026-12-01' },
    ];
    const out = await readWorkContext(BRAND, searches({ id: 'crm for agencies' }), {
      db,
      kind: 'recover_search_performance',
      signals: [
        {
          kind: 'gsc_decline',
          payload: {
            targets: [
              { id: 'crm for agencies', promptId: P2 },
              { id: 'old signal' },
              { id: 'another', promptId: P3 },
            ],
          },
        },
      ],
    });
    expect(callsOf('prompts', 'eq')).toContainEqual(['eq', 'prompt_sets.brand_id', BRAND]);
    expect(callsOf('prompts', 'in')).toEqual([['in', 'id', [P2, P3]]]);
    expect(
      signalPromptIds([{ payload: { targets: [{ promptId: P1 }, { promptId: 'nope' }] } }]),
    ).toEqual([P1]);
    expect(out.targetPages).toEqual([
      { prompt: 'Second prompt', url: 'https://site.example/guides/crm' },
    ]);
    expect(out.fanoutRival).toBeNull();
  });

  const answer = (prompt_id, searches, ...named) => ({
    prompt_id,
    search_queries: searches.map((query) => ({ query })),
    competitor_mentions: named.map(([competitor_id, mention_count]) => ({
      competitor_id,
      mention_count,
    })),
  });

  it("reads a fan-out's prompts and competitor from the brand's own answers", async () => {
    rows.prompt_results = [
      answer(P2, ['Best CRM 2026 ', 'other'], ['c1', 1]),
      answer(P1, ['crm comparison']),
      answer(P2, ['crm comparison', 'best crm 2026'], ['c1', 2], ['c2', 1]),
      answer(P3, ['unrelated'], ['c2', 3]),
      answer('nope', ['best crm 2026']),
      { prompt_id: P1, search_queries: 'not a list', competitor_mentions: null },
    ];
    rows.competitors = [{ id: 'c1', name: 'Rival One' }];
    const out = await readWorkContext(
      BRAND,
      searches({ id: 'best crm 2026', label: 'best crm 2026' }, { id: 'crm comparison' }),
      { db, kind: 'capture_fanout_opportunities', now: NOW },
    );
    const since = new Date(
      NOW.getTime() - resolve().detection.windowDays * 86_400_000,
    ).toISOString();
    expect(callsOf('prompt_results', 'eq')).toEqual([
      ['eq', 'brand_id', BRAND],
      ['eq', 'mention_count', 0],
    ]);
    expect(callsOf('prompt_results', 'gte')).toEqual([['gte', 'created_at', since]]);
    expect(callsOf('prompt_results', 'limit')).toEqual([['limit', FANOUT_ANSWERS_READ]]);
    // P2's answers ran them three times, P1's once; P3's never.
    expect(callsOf('prompts', 'in')).toEqual([['in', 'id', [P2, P1]]]);
    expect(out.prompts.map((p) => p.id)).toEqual([P2, P1]);
    expect(out.fanoutRival).toEqual({ name: 'Rival One', answers: 2, read: 3 });
    expect(callsOf('competitors', 'eq')).toEqual([
      ['eq', 'brand_id', BRAND],
      ['eq', 'id', 'c1'],
    ]);
  });

  it('reads no answers for another kind, or an action with no searches', async () => {
    await readWorkContext(BRAND, searches({ id: 'best crm 2026' }), {
      db,
      kind: 'convert_search_demand',
    });
    await readWorkContext(BRAND, searches(), { db, kind: 'capture_fanout_opportunities' });
    expect(queries.some((q) => q.table === 'prompt_results')).toBe(false);
  });

  it('throws on a failed read, so the tasks are planned without it', async () => {
    errors.prompt_results = { message: 'boom' };
    await expect(
      readWorkContext(BRAND, searches({ id: 'best crm 2026' }), {
        db,
        kind: 'capture_fanout_opportunities',
      }),
    ).rejects.toThrow('prompt_results read: boom');
  });
});

describe('readWorkContext for a country or platform action', () => {
  const NOW = new Date('2026-12-10T03:00:00Z');
  const day = (n) => new Date(NOW.getTime() - n * 86_400_000).toISOString().slice(0, 10);
  const { windowDays } = resolve().detection;
  const row = (prompt_id, place, n, has_mention, extra = {}) => ({
    prompt_id,
    day: day(n),
    has_mention,
    has_citation: false,
    ...place,
    ...extra,
  });

  it('reads the prompts named in the best region and not in the gap one first', async () => {
    rows.prompts.push({ id: P3, text: 'Third prompt' });
    rows.insights_prompt_daily = [
      row(P2, { region: 'DE' }, 1, false),
      row(P1, { region: 'DE' }, 2, false),
      row(P1, { region: 'US-CA' }, 2, true),
      row(P3, { region: 'DE' }, 1, true),
      row('nope', { region: 'DE' }, 1, false),
    ];
    const out = await readWorkContext(
      BRAND,
      { targetEntity: 'regions', region: 'DE' },
      {
        db,
        kind: 'expand_country_visibility',
        now: NOW,
        signals: [{ kind: 'country_gap', payload: { region: 'DE', bestRegion: 'US-CA' } }],
      },
    );
    expect(callsOf('insights_prompt_daily', 'eq')).toEqual([['eq', 'brand_id', BRAND]]);
    expect(callsOf('insights_prompt_daily', 'in')).toEqual([['in', 'region', ['DE', 'US-CA']]]);
    expect(callsOf('insights_prompt_daily', 'gte')).toEqual([['gte', 'day', day(windowDays - 1)]]);
    expect(callsOf('insights_prompt_daily', 'limit')).toEqual([['limit', PLACE_ROWS_READ]]);
    // P1 is named in California and not in Germany; P2 in neither; P3 in Germany.
    expect(callsOf('prompts', 'in')).toEqual([['in', 'id', [P1, P2]]]);
    expect(out.prompts.map((p) => p.id)).toEqual([P1, P2]);
  });

  it("reads the prompts a platform named last week and doesn't now first", async () => {
    rows.insights_prompt_daily = [
      row(P1, { platform: 'gemini-web' }, 1, false),
      row(P2, { platform: 'gemini-web' }, 2, false),
      row(P2, { platform: 'gemini-web' }, windowDays + 1, true),
    ];
    await readWorkContext(
      BRAND,
      { targetEntity: 'platforms' },
      {
        db,
        kind: 'recover_platform_visibility',
        now: NOW,
        signals: [{ kind: 'platform_drop', payload: { platform: 'gemini-web' } }],
      },
    );
    expect(callsOf('insights_prompt_daily', 'in')).toEqual([['in', 'platform', ['gemini-web']]]);
    expect(callsOf('insights_prompt_daily', 'gte')).toEqual([
      ['gte', 'day', day(2 * windowDays - 1)],
    ]);
    expect(callsOf('prompts', 'in')).toEqual([['in', 'id', [P2, P1]]]);
  });

  it('counts a citation as being there on the platform gap, as the signal does', async () => {
    const model = (id, n, mention, cited) =>
      row(id, { model_used: 'perplexity-web' }, n, mention, { has_citation: cited });
    rows.insights_prompt_daily = [model(P1, 1, false, true), model(P2, 1, false, false)];
    await readWorkContext(
      BRAND,
      { targetEntity: 'platforms' },
      {
        db,
        kind: 'expand_platform_visibility',
        now: NOW,
        signals: [
          {
            kind: 'platform_gap',
            payload: { platform: 'perplexity-web', bestPlatform: 'chatgpt-web' },
          },
        ],
      },
    );
    expect(callsOf('insights_prompt_daily', 'in')).toEqual([
      ['in', 'model_used', ['perplexity-web', 'chatgpt-web']],
    ]);
    expect(callsOf('prompts', 'in')).toEqual([['in', 'id', [P2]]]);
  });

  it('reads nothing with no signal naming the place, and throws on a failed read', async () => {
    await readWorkContext(
      BRAND,
      { targetEntity: 'regions' },
      {
        db,
        kind: 'expand_country_visibility',
        signals: [{ kind: 'country_gap', payload: {} }],
      },
    );
    expect(queries.some((q) => q.table === 'insights_prompt_daily')).toBe(false);
    errors.insights_prompt_daily = { message: 'boom' };
    await expect(
      readWorkContext(
        BRAND,
        { targetEntity: 'platforms' },
        {
          db,
          kind: 'protect_platform_visibility',
          signals: [{ kind: 'platform_slipping', payload: { platform: 'chatgpt-web' } }],
        },
      ),
    ).rejects.toThrow('insights_prompt_daily read: boom');
  });
});
