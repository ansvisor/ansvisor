import { beforeEach, describe, expect, it, vi } from 'vitest';
import { strFromU8, unzipSync } from 'fflate';
import type { TrafficAiValue } from '@/lib/traffic-ai-value';
import type { SourceState } from '@/lib/actions/integrations';
import { TRAFFIC_EXPORT_MAX_ROWS } from '@/lib/traffic-export';
import { LEDGER_EXPORT_LIMIT } from '@/lib/ai-ledger';
import { fullLedger, gaKeysLedger } from '@/lib/__fixtures__/ai-ledger';

/**
 * GET /api/traffic/export (AT-015): the page as a file, built on the server
 * for a signed-in member of the brand's organization.
 */

const auth = vi.hoisted(() => ({
  user: { id: 'u1' } as { id: string } | null,
  brand: { id: 'b1', name: 'Acme Coffee', slug: 'acme-coffee' } as Record<string, string> | null,
}));
// The workspace's white label kit for its downloads (00429): none unless a test sets one.
const kit = vi.hoisted(() => ({ read: { ok: true, branding: null } as unknown }));
vi.mock('@/lib/actions/white-label', () => ({ getExportBranding: async () => kit.read }));
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: auth.user } }) },
    from: () => {
      const builder = {
        select: () => builder,
        eq: () => builder,
        maybeSingle: async () => ({ data: auth.brand, error: null }),
      };
      return builder;
    },
  }),
}));

const trialFilesClosed = vi.hoisted(() => vi.fn());
vi.mock('@/lib/account-trial-room', () => ({
  TRIAL_CLOSED_CODE: 'trial_closed',
  trialFilesClosed,
}));
const loaders = vi.hoisted(() => ({
  getTrafficSummary: vi.fn(),
  getTrafficTrend: vi.fn(),
  getTrafficVisitsForExport: vi.fn(),
  getTrafficSources: vi.fn(),
  getTrafficPages: vi.fn(),
  getTrafficConversions: vi.fn(),
  getTrafficGooglePages: vi.fn(),
  getUntrackedGoogleQueries: vi.fn(),
  getTrafficBots: vi.fn(),
  getTrafficBrokenLinks: vi.fn(),
  getTrafficGoogleTotals: vi.fn(),
  getTrafficLedger: vi.fn(),
}));
vi.mock('@/lib/actions/traffic', () => loaders);

const { GET } = await import('./route');

const figures = (sessions: number, revenue: number, transactions: number) => ({
  sessions,
  keyEvents: transactions * 2,
  keyEventSessions: transactions,
  transactions,
  revenue,
});
/** Revenue from AI, from Google Analytics (00570). */
const AI_VALUE: TrafficAiValue = {
  currency: 'EUR',
  through: '2026-10-17',
  firstDay: '2026-07-01',
  hasPurchases: true,
  ai: figures(150, 300, 6),
  prev: null,
  organic: figures(1000, 500, 10),
  days: [
    { day: '2026-10-16', platform: 'chatgpt.com', ...figures(100, 250, 5) },
    { day: '2026-10-17', platform: 'perplexity.ai', ...figures(50, 50, 1) },
  ],
  pageCount: 0,
  pages: [],
  snippet: null,
};

const BRAND = '33333333-3333-3333-3333-333333333333';
const ga = (over: Partial<SourceState> = {}): SourceState => ({
  configured: true,
  connected: true,
  mapped: true,
  firstDataAt: '2026-09-01T06:00:00Z',
  lastDataAt: '2026-10-18T06:00:00Z',
  property: '123',
  ...over,
});

function get(params: Record<string, string>) {
  const query = new URLSearchParams({ brandId: BRAND, rangeLabel: 'last 7 days', ...params });
  return GET(new Request(`http://localhost/api/traffic/export?${query}`));
}

beforeEach(() => {
  vi.clearAllMocks();
  trialFilesClosed.mockResolvedValue(false);
  kit.read = { ok: true, branding: null };
  auth.user = { id: 'u1' };
  auth.brand = { id: BRAND, name: 'Acme Coffee', slug: 'acme-coffee' };
  loaders.getTrafficSummary.mockResolvedValue({
    totalVisits: 2,
    totalVisitsPrev: 1,
    totalPageviews: 4,
    hasPreviousPeriod: true,
    platformBreakdown: [{ platform: 'gemini.google.com', visits: 2, visitsPrev: 1, surfaces: [] }],
    topPages: [{ url: '/menu', visits: 2, visitsPrev: 1 }],
    hasAnyData: true,
  });
  loaders.getTrafficTrend.mockResolvedValue([{ date: '2026-10-17', 'gemini.google.com': 2 }]);
  loaders.getTrafficVisitsForExport.mockResolvedValue([
    {
      id: 'v1',
      brandId: BRAND,
      url: 'https://acme.example/menu',
      referrer: null,
      sourcePlatform: 'gemini.google.com',
      country: 'TR',
      language: null,
      screen: null,
      createdAt: '2026-10-17T09:30:00Z',
      pageviews: 3,
    },
  ]);
  loaders.getTrafficSources.mockResolvedValue({
    snippetLastVisitAt: '2026-10-17T09:30:00Z',
    snippetFoundAt: null,
    snippetCheckedAt: null,
    ga: ga(),
    gsc: ga({ connected: false }),
  });
  loaders.getTrafficConversions.mockResolvedValue({
    aiVisits: 0,
    hasRevenue: false,
    currency: null,
    widened: false,
    pageCount: 0,
    answerCount: 0,
    pages: [],
    answers: [],
  });
  loaders.getTrafficPages.mockResolvedValue({
    counts: { noAiTraffic: 0, citedNotClicked: 0, trafficNoPrompt: 0, all: 0 },
    rows: [],
  });
  loaders.getTrafficGooglePages.mockResolvedValue({
    lastDay: '2026-10-17',
    since: '2026-10-11',
    until: '2026-10-17',
    prevSince: '2026-10-04',
    prevUntil: '2026-10-10',
    incomplete: false,
    count: 0,
    rows: [],
  });
  loaders.getTrafficBots.mockResolvedValue(null);
  loaders.getTrafficBrokenLinks.mockResolvedValue({ count: 0, rows: [] });
  loaders.getTrafficGoogleTotals.mockResolvedValue({ ga: null, gsc: null, value: AI_VALUE });
  loaders.getTrafficLedger.mockResolvedValue(fullLedger());
  loaders.getUntrackedGoogleQueries.mockResolvedValue({
    lastDay: '2026-10-17',
    since: '2026-10-11',
    until: '2026-10-17',
    count: 1,
    capped: false,
    rows: [{ query: 'cold brew ratio', clicks: 25, impressions: 610 }],
  });
});

const WINDOW = { dateFrom: '2026-10-11T09:00:00.000Z' };

// TextDecoder (and so res.text()) drops a leading byte order mark; read bytes.
const BOM = [0xef, 0xbb, 0xbf];
const startsWithBom = (bytes: Uint8Array) => BOM.every((b, i) => bytes[i] === b);
async function csvOf(res: Response) {
  const bytes = new Uint8Array(await res.arrayBuffer());
  return { bom: startsWithBom(bytes), text: strFromU8(bytes.subarray(3)) };
}

describe('GET /api/traffic/export', () => {
  it('names the file after a white label kit’s company, or neither when it can’t be read', async () => {
    kit.read = { ok: true, branding: { companyName: 'Acme Agency' } };
    const branded = await get({ format: 'xlsx', from: WINDOW.dateFrom });
    expect(branded.headers.get('Content-Disposition')).toMatch(
      /^attachment; filename="acme-agency-ai-traffic-acme-coffee-2026-10-11_/,
    );
    kit.read = { ok: false, failure: 'failed' };
    const unread = await get({ format: 'xlsx', from: WINDOW.dateFrom });
    expect(unread.headers.get('Content-Disposition')).toMatch(
      /^attachment; filename="ai-traffic-acme-coffee-2026-10-11_/,
    );
  });

  it('builds the whole page as Excel, one sheet per section after Filters', async () => {
    const res = await get({ format: 'xlsx', from: WINDOW.dateFrom });

    expect(res.status).toBe(200);
    expect(res.headers.get('Content-Type')).toBe(
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
    expect(res.headers.get('Content-Disposition')).toMatch(
      /^attachment; filename="ansvisor-ai-traffic-acme-coffee-2026-10-11_\d{4}-\d{2}-\d{2}\.xlsx"$/,
    );
    const workbook = strFromU8(
      unzipSync(new Uint8Array(await res.arrayBuffer()))['xl/workbook.xml'],
    );
    const sheets = [...workbook.matchAll(/<sheet\b[^>]*\bname="([^"]+)"/g)].map((m) => m[1]);
    expect(sheets).toEqual([
      'Filters',
      'KPIs',
      'Revenue from AI',
      'Trend',
      'Platforms',
      'Top landing pages',
      'Revenue ledger',
      'Top converting pages',
      'Topics citing converting pages',
      'Pages by status',
      'Broken AI links',
      'Is AI taking Google clicks',
      'Untracked Google searches',
      'AI bots',
      'Pages AI bots read',
      'Cited pages no search bot read',
      'Visits',
    ]);

    // The page's range; every landing page; every visit, with the list's filters.
    expect(loaders.getTrafficSummary).toHaveBeenCalledWith(BRAND, WINDOW, {
      topPages: Number.MAX_SAFE_INTEGER,
    });
    expect(loaders.getTrafficVisitsForExport).toHaveBeenCalledWith(BRAND, {
      ...WINDOW,
      dateTo: undefined,
      platform: undefined,
      search: undefined,
      max: 100_000,
    });
    expect(loaders.getTrafficPages).toHaveBeenCalledWith(
      BRAND,
      { ...WINDOW, dateTo: undefined },
      { tab: 'all', limit: TRAFFIC_EXPORT_MAX_ROWS },
    );
  });

  it('exports revenue from AI by assistant, with Google organic on the same days', async () => {
    const res = await get({ format: 'csv', section: 'aiValue', from: WINDOW.dateFrom });
    const csv = await csvOf(res);
    expect(csv.text.split('\n').filter(Boolean)).toEqual([
      'Platform,Sessions,Revenue,Currency,Purchases,Revenue per session,Key events,Rate (%),Note',
      'ChatGPT,100,250,EUR,5,2.5,10,5,',
      'Perplexity,50,50,EUR,1,1,2,2,',
      'Google organic,1000,500,EUR,10,0.5,20,1,"Same days, for comparison"',
    ]);
    // One read, with the value, and no landing pages.
    expect(loaders.getTrafficGoogleTotals).toHaveBeenCalledWith(
      BRAND,
      { ...WINDOW, dateTo: undefined },
      { ga: true, gsc: false, gscLatestDays: null, value: true, valuePages: 0 },
    );
    expect(loaders.getTrafficSummary).not.toHaveBeenCalled();
  });

  it('exports the Revenue ledger, as many records as the function reads (00612)', async () => {
    const res = await get({ format: 'csv', section: 'ledger' });

    expect(res.headers.get('Content-Disposition')).toContain(
      'acme-coffee-revenue-ledger-all-time_',
    );
    const csv = await csvOf(res);
    const lines = csv.text.split('\n');
    expect(lines[0]).toBe(
      'Time (UTC),Record,Goal or form,Status,Platform,Page,Amount,Currency,Purchases,Key events,Source,Action,Change on the page,Proof',
    );
    expect(lines[1]).toBe(
      '2026-12-10 14:32,Order,order,,ChatGPT,/gift-guide,120.5,EUR,,,Tracking snippet,AC-03,Add a comparison table,"Proven, +7.3 vs untouched prompts"',
    );
    expect(lines).toHaveLength(6);
    expect(loaders.getTrafficLedger).toHaveBeenCalledWith(
      BRAND,
      { dateFrom: undefined, dateTo: undefined },
      { limit: LEDGER_EXPORT_LIMIT },
    );
    expect(loaders.getTrafficSummary).not.toHaveBeenCalled();
  });

  it('exports Google Analytics’ key-event days with their count and no amount (00614)', async () => {
    loaders.getTrafficLedger.mockResolvedValue(gaKeysLedger());
    const res = await get({ format: 'csv', section: 'ledger' });
    const lines = (await csvOf(res)).text.split('\n');
    expect(lines.slice(1)).toEqual([
      '2026-12-10,Google Analytics key events,,,ChatGPT,,,,,3,Google Analytics,,,',
      '2026-12-09,Google Analytics key events,,,Perplexity,,,,,2,Google Analytics,,,',
    ]);
  });

  it('exports the rest when the Revenue ledger fails, and says it went unread', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    loaders.getTrafficLedger.mockRejectedValue(new Error('statement timeout'));
    const res = await get({ format: 'zip' });
    expect(res.status).toBe(200);
    const files = unzipSync(new Uint8Array(await res.arrayBuffer()));
    expect(strFromU8(files['revenue-ledger.csv'])).toContain(
      "Couldn't read this section; export again to include it",
    );
    expect(strFromU8(files['visits.csv'])).toContain('Gemini');
  });

  it('zips one CSV per section, each with a byte order mark', async () => {
    const res = await get({ format: 'zip', platform: 'gemini.google.com', search: 'menu' });

    expect(res.headers.get('Content-Type')).toBe('application/zip');
    expect(res.headers.get('Content-Disposition')).toMatch(/all-time_\d{4}-\d{2}-\d{2}\.zip"$/);
    const files = unzipSync(new Uint8Array(await res.arrayBuffer()));
    expect(Object.keys(files)).toEqual([
      'filters.csv',
      'kpis.csv',
      'revenue-from-ai.csv',
      'trend.csv',
      'platforms.csv',
      'top-landing-pages.csv',
      'revenue-ledger.csv',
      'top-converting-pages.csv',
      'topics-citing-converting-pages.csv',
      'pages-by-status.csv',
      'broken-ai-links.csv',
      'is-ai-taking-google-clicks.csv',
      'untracked-google-searches.csv',
      'ai-bots.csv',
      'pages-ai-bots-read.csv',
      'cited-pages-no-search-bot-read.csv',
      'visits.csv',
    ]);
    for (const file of Object.values(files)) expect(startsWithBom(file)).toBe(true);
    const visits = strFromU8(files['visits.csv']);
    expect(visits).toContain('2026-10-17 09:30,Gemini,/menu,https://acme.example/menu,,TR,3');
    expect(strFromU8(files['filters.csv'])).toContain('Search,menu');
    expect(loaders.getTrafficVisitsForExport).toHaveBeenCalledWith(
      BRAND,
      expect.objectContaining({ platform: 'gemini.google.com', search: 'menu' }),
    );
  });

  it('reads only what one table needs, and names the file after it', async () => {
    const res = await get({ format: 'csv', section: 'platforms' });

    expect(res.headers.get('Content-Type')).toBe('text/csv; charset=utf-8');
    expect(res.headers.get('Content-Disposition')).toContain('acme-coffee-platforms-all-time_');
    const csv = await csvOf(res);
    expect(csv.bom).toBe(true);
    expect(csv.text).toBe(
      [
        'Platform,Visits,"Visits, previous period",Change (%),Share (%),Engaged (%),Key events,Note',
        'Gemini,2,1,,100,,,Low sample: fewer than 30 visits in this period or the one before',
      ].join('\n'),
    );
    expect(loaders.getTrafficTrend).not.toHaveBeenCalled();
    expect(loaders.getTrafficVisitsForExport).not.toHaveBeenCalled();
    expect(loaders.getTrafficSources).not.toHaveBeenCalled();
  });

  it("reads the Google Search tab's days for its tables, and names the file after them", async () => {
    const day = new Date(Date.now() - 86_400_000).toISOString();
    const last28 = {
      dateFrom: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
      dateTo: expect.stringMatching(/T23:59:59\.999Z$/),
    };
    const res = await get({ format: 'csv', section: 'googleQueries', from: day });
    const [, asked] = loaders.getUntrackedGoogleQueries.mock.calls[0];
    expect(asked).toEqual(last28);
    expect((Date.parse(asked.dateTo) - Date.parse(asked.dateFrom)) / 86_400_000).toBeCloseTo(28, 3);
    // The days the server read, as the card and the table's Days column name them.
    expect(res.headers.get('Content-Disposition')).toContain(
      'untracked-google-searches-2026-10-11_2026-10-17.csv',
    );

    // The other tables keep the page's range; the whole page says which don't.
    vi.clearAllMocks();
    const zip = await get({ format: 'zip', from: day });
    expect(loaders.getTrafficGooglePages.mock.calls[0][1]).toEqual(last28);
    expect(loaders.getTrafficSummary.mock.calls[0][1]).toEqual({ dateFrom: day });
    const files = unzipSync(new Uint8Array(await zip.arrayBuffer()));
    expect(strFromU8(files['filters.csv'])).toContain(
      'Google Search sheets,Last 28 days: Google reports about two days late',
    );
  });

  it('reads every page of the Pages section, whatever tab the page shows (AT-006)', async () => {
    const res = await get({ format: 'csv', section: 'pageStatus' });

    const csv = await csvOf(res);
    expect(csv).toEqual({ bom: true, text: 'Note\nNo pages in this range' });
    expect(loaders.getTrafficPages).toHaveBeenCalledWith(
      BRAND,
      { dateFrom: undefined, dateTo: undefined },
      { tab: 'all', limit: TRAFFIC_EXPORT_MAX_ROWS },
    );
    expect(loaders.getTrafficSummary).not.toHaveBeenCalled();
    expect(loaders.getTrafficSources).not.toHaveBeenCalled();
  });

  it('reads every broken AI link for the redirect list (AT-012)', async () => {
    loaders.getTrafficBrokenLinks.mockResolvedValue({
      count: 1,
      rows: [
        {
          page: '/guides/old-roast',
          visits: 2,
          platforms: ['chatgpt.com'],
          citations: 5,
          lastVisit: '2026-10-18T12:00:00Z',
          status: '404',
          target: '/guides',
          targetReason: 'parent',
        },
      ],
    });
    const res = await get({ format: 'csv', section: 'brokenLinks' });

    expect(res.headers.get('Content-Disposition')).toContain('acme-coffee-broken-ai-links-');
    const csv = await csvOf(res);
    expect(csv.text.split('\n')).toEqual([
      'From,To,Redirect type,Why this page,AI visits,Top platforms,Citations,Last visit (UTC),What the visitor got',
      '/guides/old-roast,/guides,301,The page above it,2,ChatGPT,5,2026-10-18 12:00,Not found (404)',
    ]);
    expect(loaders.getTrafficBrokenLinks).toHaveBeenCalledWith(
      BRAND,
      { dateFrom: undefined, dateTo: undefined },
      { limit: TRAFFIC_EXPORT_MAX_ROWS },
    );
    expect(loaders.getTrafficPages).not.toHaveBeenCalled();
  });

  it('reads every row of where AI visitors convert for its tables (AT-014)', async () => {
    const res = await get({ format: 'csv', section: 'buyerAnswers' });

    const csv = await csvOf(res);
    expect(csv).toEqual({ bom: true, text: 'Note\nNo key events from AI visitors in this range' });
    expect(loaders.getTrafficConversions).toHaveBeenCalledWith(
      BRAND,
      { dateFrom: undefined, dateTo: undefined },
      { limit: TRAFFIC_EXPORT_MAX_ROWS },
    );
    expect(loaders.getTrafficPages).not.toHaveBeenCalled();
  });

  it('refuses more visits than an export built on request should hold', async () => {
    loaders.getTrafficVisitsForExport.mockResolvedValue(null);
    const res = await get({ format: 'xlsx' });
    expect(res.status).toBe(413);
    expect(await res.json()).toEqual({ error: 'too_large' });
  });

  it('refuses a request that asks for the wrong shape', async () => {
    const wrong: Record<string, string>[] = [
      { format: 'zip', section: 'visits' },
      { format: 'csv' },
      { format: 'pdf' },
      { format: 'xlsx', section: 'everything' },
      { format: 'xlsx', brandId: 'not-a-brand' },
    ];
    for (const params of wrong) {
      const res = await get(params);
      expect(res.status).toBe(400);
    }
  });

  it('needs a signed-in member who can see the brand', async () => {
    auth.user = null;
    expect((await get({ format: 'xlsx' })).status).toBe(401);
    auth.user = { id: 'u1' };
    auth.brand = null;
    expect((await get({ format: 'xlsx' })).status).toBe(404);
  });

  it('makes no file in a trial without downloads', async () => {
    trialFilesClosed.mockResolvedValue(true);
    const res = await get({ format: 'xlsx' });
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: 'trial_closed' });
    expect(loaders.getTrafficSummary).not.toHaveBeenCalled();
  });

  it('exports the rest when the AI bot report times out, and says its sheets went unread', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    loaders.getTrafficBots.mockRejectedValue(new Error('statement timeout'));
    const res = await get({ format: 'zip' });
    expect(res.status).toBe(200);
    const files = unzipSync(new Uint8Array(await res.arrayBuffer()));
    for (const file of [
      'ai-bots.csv',
      'pages-ai-bots-read.csv',
      'cited-pages-no-search-bot-read.csv',
    ]) {
      expect(strFromU8(files[file]), file).toContain(
        "Couldn't read this section; export again to include it",
      );
    }
  });

  // gkhngyk's note on #1178: an API 5xx on the untracked queries failed the whole export.
  it('exports the rest when the untracked Google searches fail', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    loaders.getUntrackedGoogleQueries.mockRejectedValue(new Error('502'));
    const res = await get({ format: 'zip' });
    expect(res.status).toBe(200);
    const files = unzipSync(new Uint8Array(await res.arrayBuffer()));
    // Not "No search data from Google Search Console yet": the read failed.
    expect(strFromU8(files['untracked-google-searches.csv'])).toContain(
      "Couldn't read this section; export again to include it",
    );
    expect(strFromU8(files['visits.csv'])).toContain('/menu');
  });

  it('reports a failed read as an error, not as an empty file', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    loaders.getTrafficSummary.mockRejectedValue(new Error('timeout'));
    const res = await get({ format: 'xlsx' });
    expect(res.status).toBe(500);
    error.mockRestore();
  });
});
