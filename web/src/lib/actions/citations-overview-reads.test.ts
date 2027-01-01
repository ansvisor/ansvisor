// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createReadTiming, withReadTiming } from '@/lib/perf/read-timing';
import type { FakeSupabase } from '@/lib/chat/testing/fake-supabase';

/**
 * The Citations overview reads each list (domains, URLs) in one call and one
 * aggregation (00569's *_json functions), and still counts every domain past
 * PostgREST's 1000 rows. Before 00569 is applied it reads the row functions
 * page by page, as it did, and says so once.
 */

vi.mock('@/lib/supabase/server', async () => {
  const fake = (await import('@/lib/chat/testing/fake-supabase')).createFakeSupabase();
  return { createClient: async () => fake };
});

const { createClient } = await import('@/lib/supabase/server');
const db = (await createClient()) as unknown as FakeSupabase;
const { getCitationsOverview } = await import('./citations');

const BRAND = 'b1000000-0000-4000-8000-000000000001';
const OWN = 'brewline.example';
const RIVAL = 'northbound.example';
const WINDOW = { datePreset: 'custom' as const, dateFrom: '2026-11-01', dateTo: '2026-11-28' };

/** 2,345 domains (past one page), with ties, plus the brand's own and a rival's. */
const DOMAINS = [
  { domain: OWN, total_citations: 40, results_citing: 20, models: ['m1'] },
  { domain: RIVAL, total_citations: 30, results_citing: 15, models: ['m1'] },
  { domain: 'reddit.com', total_citations: 25, results_citing: 10, models: ['m1'] },
  ...Array.from({ length: 2342 }, (_, i) => ({
    domain: `site-${String(i).padStart(4, '0')}.example`,
    total_citations: 1 + (i % 3),
    results_citing: 1,
    models: ['m1'],
  })),
];
const ALL_CITATIONS = DOMAINS.reduce((sum, d) => sum + d.total_citations, 0);

/** 1,500 URLs, each on one of the domains. */
const URLS = Array.from({ length: 1500 }, (_, i) => ({
  url: `https://${DOMAINS[i % DOMAINS.length].domain}/page-${i}`,
  domain: DOMAINS[i % DOMAINS.length].domain,
  title: `Page ${i}`,
  total_citations: 1 + (i % 5),
  results_citing: 1,
  models: ['m1'],
  total_urls: 1500,
}));

const domainArgs: Record<string, unknown>[] = [];
const urlArgs: Record<string, unknown>[] = [];

function urlsFor(args: Record<string, unknown>) {
  urlArgs.push(args);
  const include = args.p_domains as string[] | undefined;
  const rows = include ? URLS.filter((u) => include.includes(u.domain)) : URLS;
  return rows
    .slice(0, Number(args.p_limit ?? 2000))
    .map((u) => ({ ...u, total_urls: rows.length }));
}

const rpcNames = () => db.log.filter(([, kind]) => kind === 'rpc').map(([fn]) => fn);
const count = (fn: string) => rpcNames().filter((name) => name === fn).length;

beforeEach(() => {
  db.tables.brand_domains = [{ brand_id: BRAND, domain: `https://www.${OWN}/` }];
  db.tables.competitors = [{ brand_id: BRAND, domain: RIVAL }];
  db.log.length = 0;
  domainArgs.length = 0;
  urlArgs.length = 0;
  db.maxRows = 1000;
  db.rpcs = {
    citations_window_stats_daily: () => [{ results: 500, regions: ['US'] }],
    citations_window_stats: () => [{ results: 500, regions: ['US'] }],
    citations_domains_daily: () => DOMAINS,
    citations_domains: () => DOMAINS,
    citations_urls_daily: urlsFor,
    citations_urls: urlsFor,
    citations_domains_daily_json: (args) => {
      domainArgs.push(args);
      return DOMAINS;
    },
    citations_domains_json: (args) => {
      domainArgs.push(args);
      return DOMAINS;
    },
    citations_urls_daily_json: urlsFor,
    citations_urls_json: urlsFor,
  };
});

afterEach(() => {
  db.maxRows = undefined;
  vi.restoreAllMocks();
});

function expectWholeList(overview: Awaited<ReturnType<typeof getCitationsOverview>>) {
  expect(overview.rows).toHaveLength(DOMAINS.length);
  expect(overview.totals.domains).toBe(DOMAINS.length);
  expect(overview.totals.citations).toBe(ALL_CITATIONS);
  const byCategory = Object.fromEntries(
    overview.sourceTypeBreakdown.map((b) => [b.category, b.count]),
  );
  expect(byCategory).toMatchObject({ you: 1, competitor: 1, forum: 1, other: 2342 });
  // Each type's share is of the citations, as Source classes counts them,
  // not of the sites (owner, 12 Dec 2026).
  const breakdownCitations = overview.sourceTypeBreakdown.reduce((sum, b) => sum + b.citations, 0);
  expect(breakdownCitations).toBe(ALL_CITATIONS);
  for (const b of overview.sourceTypeBreakdown) {
    expect(b.pct).toBe(Math.round((b.citations / ALL_CITATIONS) * 1000) / 10);
  }
  expect(overview.urlRows).toHaveLength(1500);
  expect(overview.totals.urls).toBe(1500);
}

describe('getCitationsOverview', () => {
  it('reads every domain and the top URLs in one call each, from the daily rollups', async () => {
    const overview = await getCitationsOverview(BRAND, WINDOW);
    expectWholeList(overview);
    expect(count('citations_domains_daily_json')).toBe(1);
    expect(count('citations_urls_daily_json')).toBe(1);
    expect(rpcNames()).not.toContain('citations_domains_daily');
    expect(rpcNames()).not.toContain('citations_urls_daily');
    expect(domainArgs[0]).toMatchObject({
      p_brand_id: BRAND,
      p_day_from: '2026-11-01',
      p_day_to: '2026-11-28',
    });
    expect(urlArgs[0]).toMatchObject({ p_brand_id: BRAND, p_limit: 2000 });
  });

  it('asks for the figures without waiting for the sites that classify them', async () => {
    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    const from = db.from.bind(db);
    const spy = vi.spyOn(db, 'from').mockImplementation(((table: string) =>
      table === 'brand_domains'
        ? {
            select: () => ({
              eq: () => held.then(() => ({ data: [{ domain: OWN }], error: null })),
            }),
          }
        : from(table)) as typeof db.from);
    try {
      const timing = createReadTiming();
      const reading = withReadTiming(timing, () => getCitationsOverview(BRAND, WINDOW));
      await vi.waitFor(() => expect(count('citations_domains_daily_json')).toBe(1));
      expect(count('citations_urls_daily_json')).toBe(1);
      release();
      expectWholeList(await reading);
      expect(Object.keys(timing.sections).sort()).toEqual(['domains', 'ownSites', 'stats', 'urls']);
    } finally {
      spy.mockRestore();
    }
  });

  it('reads the raw functions in one call each when a prompt is selected', async () => {
    const overview = await getCitationsOverview(BRAND, { ...WINDOW, promptIds: ['p1'] });
    expectWholeList(overview);
    expect(count('citations_domains_json')).toBe(1);
    expect(count('citations_urls_json')).toBe(1);
    expect(rpcNames()).not.toContain('citations_domains');
    expect(domainArgs[0]).toMatchObject({ p_brand_id: BRAND, p_prompt_ids: ['p1'] });
  });

  it('scopes the URL list in its one call', async () => {
    const overview = await getCitationsOverview(BRAND, { ...WINDOW, sourceScope: 'competitors' });
    expect(overview.totals.domains).toBe(DOMAINS.length);
    expect(count('citations_urls_daily_json')).toBe(1);
    expect(urlArgs[0]).toMatchObject({ p_domains: [RIVAL] });
    expect(overview.urlRows.every((u) => u.domain === RIVAL)).toBe(true);
  });

  it('reads the rows page by page, all of them, before 00569 is applied, and says so once', async () => {
    for (const fn of Object.keys(db.rpcs)) if (fn.endsWith('_json')) delete db.rpcs[fn];
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

    const overview = await getCitationsOverview(BRAND, WINDOW);
    expectWholeList(overview);
    // Three pages of 1000 for 2,345 domains (four in flight past the first), two for the URLs.
    expect(count('citations_domains_daily')).toBeGreaterThanOrEqual(3);
    expect(count('citations_urls_daily')).toBe(2);

    await getCitationsOverview(BRAND, WINDOW);
    const said = warn.mock.calls.filter(
      ([line]) => String(line).startsWith('[citations]') && String(line).includes('_json'),
    );
    // One line per function, not one per read.
    expect(said.map(([line]) => String(line).split(' ')[1]).sort()).toEqual([
      'citations_domains_daily_json',
      'citations_urls_daily_json',
    ]);
  });

  it('fails on any other error, without a second, paged read', async () => {
    const rpc = db.rpc.bind(db);
    db.rpc = ((fn: string, args?: Record<string, unknown>) =>
      fn === 'citations_domains_daily_json'
        ? Promise.resolve({
            data: null,
            error: { code: '57014', message: 'canceling statement due to statement timeout' },
          })
        : rpc(fn, args)) as typeof db.rpc;
    try {
      await expect(getCitationsOverview(BRAND, WINDOW)).rejects.toThrow('statement timeout');
      expect(rpcNames()).not.toContain('citations_domains_daily');
    } finally {
      db.rpc = rpc;
    }
  });
});

describe('getCitationsOverview: a page cited under several addresses', () => {
  it('lists it once, its citations added up, and counts it once', async () => {
    const at = (url: string, citations: number, model: string) => ({
      url,
      domain: RIVAL,
      title: 'Guide',
      total_citations: citations,
      results_citing: citations,
      models: [model],
      total_urls: 3,
    });
    const rows = () => [
      at(`https://${RIVAL}/other`, 7, 'm1'),
      at(`https://${RIVAL}/guide?utm_source=chatgpt.com`, 5, 'm2'),
      at(`https://www.${RIVAL}/guide/`, 4, 'm1'),
    ];
    db.rpcs.citations_urls_daily = rows;
    db.rpcs.citations_urls = rows;
    db.rpcs.citations_urls_daily_json = rows;
    db.rpcs.citations_urls_json = rows;
    const { urlRows, totals } = await getCitationsOverview(BRAND, WINDOW);
    expect(urlRows.map((r) => [r.url, r.totalCitations, r.models])).toEqual([
      [`https://${RIVAL}/guide`, 9, ['m1', 'm2']],
      [`https://${RIVAL}/other`, 7, ['m1']],
    ]);
    expect(totals.urls).toBe(2);
  });
});
