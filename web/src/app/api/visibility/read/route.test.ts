import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * POST /api/visibility/read: one of the Visibility tabs' reads by name, run
 * with the member's session; a route so a tab's reads run side by side.
 */

const BRAND = '33333333-3333-3333-3333-333333333333';
let user: { id: string } | null;

vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({ auth: { getUser: async () => ({ data: { user } }) } }),
}));

const reads = vi.hoisted(() => ({
  getInsightsData: vi.fn(),
  getInsightsSections: vi.fn(),
  getMentionsOverview: vi.fn(),
  listMentions: vi.fn(),
  getCitationsOverview: vi.fn(),
  getCitationGapPages: vi.fn(),
  getCitationOutreach: vi.fn(),
  getCitationYoutube: vi.fn(),
  getCitationYoutubePrompts: vi.fn(),
  getYoutubeOwnMarks: vi.fn(),
  getCitationSocial: vi.fn(),
  getCitationSocialPrompts: vi.fn(),
  getCitationRedditCommunities: vi.fn(),
  getTopics: vi.fn(),
  getHeadToHeadRuns: vi.fn(),
  getMergedCompetitors: vi.fn(),
  getBrandChanges: vi.fn(),
}));
vi.mock('@/lib/actions/tracking', () => ({
  getBrandFilterOptions: vi.fn(),
  getBrandPrompts: vi.fn(),
  getCompetitorComparison: vi.fn(),
  getCompetitorSentiment: vi.fn(),
  getHeadToHeadComparison: vi.fn(),
  getHeadToHeadRuns: reads.getHeadToHeadRuns,
  getCompetitorGoalTopics: vi.fn(),
  getInsightsBreakdown: vi.fn(),
  getInsightsData: reads.getInsightsData,
  getInsightsOpportunities: vi.fn(),
  getInsightsSections: reads.getInsightsSections,
  getTrackingWindow: vi.fn(),
}));
vi.mock('@/lib/actions/creators', () => ({
  getCreators: vi.fn(),
  getCreatorDetail: vi.fn(),
  getCreatorResults: vi.fn(),
}));
vi.mock('@/lib/actions/mentions', () => ({
  getMentionsOverview: reads.getMentionsOverview,
  getMentionsAnswerForms: vi.fn(),
  getMentionsAnswerLanguage: vi.fn(),
  getMentionsAnswerPlace: vi.fn(),
  getMentionsPerception: vi.fn(),
  listMentions: reads.listMentions,
}));
vi.mock('@/lib/actions/citations', () => ({
  brandHasCitations: vi.fn(),
  getCitationGaps: vi.fn(),
  getCitationClassTrend: vi.fn(),
  getCitationPositionSummary: vi.fn(),
  getOwnCitedPages: vi.fn(),
  getCitationDecay: vi.fn(),
  getCitationDecayDetail: vi.fn(),
  getCitationRise: vi.fn(),
  getCitationRiseDetail: vi.fn(),
  getCitationGoogleVsAi: vi.fn(),
  getCitationGapPages: reads.getCitationGapPages,
  getCitationOutreach: reads.getCitationOutreach,
  getCitationYoutube: reads.getCitationYoutube,
  getCitationYoutubePrompts: reads.getCitationYoutubePrompts,
  getCitationSocial: reads.getCitationSocial,
  getCitationSocialPrompts: reads.getCitationSocialPrompts,
  getCitationRedditCommunities: reads.getCitationRedditCommunities,
  getCitationsOverview: reads.getCitationsOverview,
}));
vi.mock('@/lib/actions/youtube-own', () => ({ getYoutubeOwnMarks: reads.getYoutubeOwnMarks }));
vi.mock('@/lib/actions/topic', () => ({ getTopics: reads.getTopics }));
vi.mock('@/lib/actions/competitor', () => ({
  getCompetitors: vi.fn(),
  getCompetitorTimeline: vi.fn(),
  getMergedCompetitors: reads.getMergedCompetitors,
}));
vi.mock('@/lib/actions/first-week', () => ({ getFirstWeek: vi.fn() }));
vi.mock('@/lib/actions/insights-answers', () => ({ getInsightsAnswers: vi.fn() }));
vi.mock('@/lib/actions/change-alerts', () => ({ getBrandChanges: reads.getBrandChanges }));
vi.mock('@/lib/actions/rival-alerts', () => ({ getRivalSignals: vi.fn() }));
vi.mock('@/lib/actions/insights-this-month', () => ({ getThisMonthWork: vi.fn() }));
vi.mock('@/lib/actions/visibility-goal', () => ({ getVisibilityGoal: vi.fn() }));
vi.mock('@/lib/actions/open-actions-by-kpi', () => ({ getOpenActionCountsByKpi: vi.fn() }));
vi.mock('@/lib/actions/business-hub', () => ({ getBusinessHubCard: vi.fn() }));
vi.mock('@/lib/actions/prompt', () => ({ getLocationQuota: vi.fn() }));
vi.mock('@/lib/actions/user-brand-state', () => ({ readUserBrandState: vi.fn() }));
vi.mock('@/lib/actions/chosen-first', () => ({ getChosenFirst: vi.fn() }));
vi.mock('@/lib/actions/dashboards', () => ({ openDashboards: vi.fn() }));
vi.mock('@/lib/actions/data-health', () => ({ getDataHealth: vi.fn(), getRepeatGaps: vi.fn() }));
const shopping = vi.hoisted(() => ({
  getCompetitorProducts: vi.fn(),
  getCompetitorSummary: vi.fn(),
  getOwnProducts: vi.fn(),
  getResellerPriceAlerts: vi.fn(),
  getShoppingActionResults: vi.fn(),
  getShoppingAiOrders: vi.fn(),
  getShoppingAmazonShareDropAlert: vi.fn(),
  getShoppingBestSellers: vi.fn(),
  getShoppingCategories: vi.fn(),
  getShoppingFilterOptions: vi.fn(),
  getShoppingMerchantSplit: vi.fn(),
  getShoppingOverview: vi.fn(),
  getShoppingPriceDifferences: vi.fn(),
  getShoppingProducts: vi.fn(),
  getShoppingSearchAppearance: vi.fn(),
  getShoppingShelf: vi.fn(),
  getShoppingSoldOutProducts: vi.fn(),
}));
vi.mock('@/lib/actions/shopping', () => shopping);
vi.mock('@/lib/actions/shopping-market', () => ({ getBrandMarketCountries: vi.fn() }));
vi.mock('@/lib/actions/shopping-openai-index', () => ({ getOpenAiIndexRead: vi.fn() }));
vi.mock('@/lib/actions/catalog', () => ({ listCatalogSources: vi.fn() }));
vi.mock('@/lib/actions/integrations', () => ({ getMerchantCenterOffered: vi.fn() }));
vi.mock('@/lib/actions/traffic', () => ({ getTrafficSources: vi.fn() }));

const { POST } = await import('./route');

const post = (body: unknown) =>
  POST(
    new Request('http://localhost/api/visibility/read', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  );

const WEEK = { from: '2026-10-30T00:00:00.000Z', platform: 'claude' };

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(console, 'info').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  user = { id: 'u1' };
});

describe('POST /api/visibility/read', () => {
  it("runs the named read with the action's arguments", async () => {
    reads.getMentionsOverview.mockResolvedValue({ current: { answers: 12 } });
    const res = await post({ read: 'mentionsOverview', args: [BRAND, WEEK] });
    expect(res.status).toBe(200);
    expect(res.headers.get('Cache-Control')).toBe('private, no-store');
    expect(await res.json()).toEqual({ data: { current: { answers: 12 } } });
    expect(reads.getMentionsOverview).toHaveBeenCalledWith(BRAND, WEEK);
  });

  it('takes the Mentions table’s four arguments', async () => {
    reads.listMentions.mockResolvedValue({ total: 0, prompts: 0, rows: [] });
    const table = { sentiment: '', competitor: '', group: '', sort: 'newest' };
    await post({ read: 'mentionsList', args: [BRAND, WEEK, table, 2] });
    expect(reads.listMentions).toHaveBeenCalledWith(BRAND, WEEK, table, 2);
  });

  it("runs the Competitors page's reads, a run history with its five arguments", async () => {
    reads.getMergedCompetitors.mockResolvedValue([]);
    expect((await post({ read: 'mergedCompetitors', args: [BRAND] })).status).toBe(200);
    expect(reads.getMergedCompetitors).toHaveBeenCalledWith(BRAND);

    reads.getHeadToHeadRuns.mockResolvedValue([]);
    const group = { promptId: 'p1', rawPlatform: null, rawModelUsed: null, region: null };
    const args = [BRAND, 'c1', group, 20, { dateFrom: '2026-12-01' }];
    expect((await post({ read: 'headToHeadRuns', args })).status).toBe(200);
    expect(reads.getHeadToHeadRuns).toHaveBeenCalledWith(...args);
    expect((await post({ read: 'headToHeadRuns', args: [...args, 'more'] })).status).toBe(400);
  });

  it("runs the reads of the Overview's cards", async () => {
    reads.getBrandChanges.mockResolvedValue({ ok: true, changes: [] });
    const res = await post({ read: 'insightsBrandChanges', args: [BRAND] });
    expect(await res.json()).toEqual({ data: { ok: true, changes: [] } });
    expect(reads.getBrandChanges).toHaveBeenCalledWith(BRAND);
  });

  it("reads only the Overview's failed sections again, signed in", async () => {
    reads.getInsightsSections.mockResolvedValue({ sections: {}, failedSections: [] });
    const opts = { anchor24h: true, samePrompts: true };
    const res = await post({ read: 'insightsSections', args: [BRAND, opts, ['trend']] });
    expect(res.status).toBe(200);
    expect(reads.getInsightsSections).toHaveBeenCalledWith(BRAND, opts, ['trend']);
    expect(reads.getInsightsData).not.toHaveBeenCalled();
    user = null;
    expect((await post({ read: 'insightsSections', args: [BRAND, opts, ['trend']] })).status).toBe(
      401,
    );
    expect(reads.getInsightsSections).toHaveBeenCalledTimes(1);
  });

  it('passes an argument the browser left out as undefined, not null', async () => {
    reads.getTopics.mockResolvedValue([]);
    await post({ read: 'topics', args: [BRAND, null] });
    expect(reads.getTopics).toHaveBeenCalledWith(BRAND, undefined);
  });

  it('answers a read that came back empty with null', async () => {
    reads.getMentionsOverview.mockResolvedValue(null);
    expect(await (await post({ read: 'mentionsOverview', args: [BRAND, WEEK] })).json()).toEqual({
      data: null,
    });
  });

  it('refuses an unknown read, a missing brand, too many arguments, and anyone signed out', async () => {
    expect((await post({ read: 'triggerTrackingCheck', args: [BRAND] })).status).toBe(400);
    expect((await post({ read: 'topics', args: ['not-a-brand'] })).status).toBe(400);
    expect((await post({ read: 'topics', args: [] })).status).toBe(400);
    expect((await post({ read: 'topics', args: [BRAND, 1, 2, 3, 4, 5] })).status).toBe(400);
    user = null;
    expect((await post({ read: 'insights', args: [BRAND, {}] })).status).toBe(401);
    expect(reads.getInsightsData).not.toHaveBeenCalled();
  });

  it("answers 500 without the read's own error", async () => {
    reads.getCitationsOverview.mockRejectedValue(new Error('canceling statement due to timeout'));
    const res = await post({ read: 'citationsOverview', args: [BRAND, { datePreset: '24h' }] });
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: 'Failed to load' });
  });

  it("runs Citations' Outreach list with the tab's filters", async () => {
    const filters = { datePreset: '30d', platforms: ['claude'] };
    reads.getCitationOutreach.mockResolvedValue({ rows: [], total: 0, stores: 0 });
    const res = await post({ read: 'citationOutreach', args: [BRAND, filters] });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ data: { rows: [], total: 0, stores: 0 } });
    expect(reads.getCitationOutreach).toHaveBeenCalledWith(BRAND, filters);
  });

  it("runs Citations' YouTube reads: the videos, and one video's prompts", async () => {
    const filters = { datePreset: '30d' };
    reads.getCitationYoutube.mockResolvedValue({ videos: [], pages: [], totals: {} });
    reads.getCitationYoutubePrompts.mockResolvedValue([]);
    expect((await post({ read: 'citationYoutube', args: [BRAND, filters] })).status).toBe(200);
    expect(reads.getCitationYoutube).toHaveBeenCalledWith(BRAND, filters);
    const res = await post({
      read: 'citationYoutubePrompts',
      args: [BRAND, 'dQw4w9WgXcQ', filters],
    });
    expect(res.status).toBe(200);
    expect(reads.getCitationYoutubePrompts).toHaveBeenCalledWith(BRAND, 'dQw4w9WgXcQ', filters);
  });

  it("runs Citations' YouTube marks: the brand's own videos and channel", async () => {
    const marks = { handles: ['@acme', '@acmetr'], videoIds: ['dQw4w9WgXcQ'], canEdit: true };
    reads.getYoutubeOwnMarks.mockResolvedValue(marks);
    const res = await post({ read: 'citationYoutubeOwn', args: [BRAND] });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ data: marks });
    expect(reads.getYoutubeOwnMarks).toHaveBeenCalledWith(BRAND);
  });

  it("runs Citations' Social reads: the channels, a post's prompts, Reddit's communities", async () => {
    const filters = { datePreset: '30d' };
    const channels = { reddit: ['reddit.com'] };
    const urls = ['https://www.reddit.com/r/hiking/comments/abc/'];
    reads.getCitationSocial.mockResolvedValue({ posts: [], pages: [] });
    reads.getCitationSocialPrompts.mockResolvedValue([]);
    reads.getCitationRedditCommunities.mockResolvedValue([]);
    expect((await post({ read: 'citationSocial', args: [BRAND, filters, channels] })).status).toBe(
      200,
    );
    expect(reads.getCitationSocial).toHaveBeenCalledWith(BRAND, filters, channels);
    expect(
      (await post({ read: 'citationSocialPrompts', args: [BRAND, urls, filters] })).status,
    ).toBe(200);
    expect(reads.getCitationSocialPrompts).toHaveBeenCalledWith(BRAND, urls, filters);
    expect(
      (await post({ read: 'citationRedditCommunities', args: [BRAND, filters, ['reddit.com']] }))
        .status,
    ).toBe(200);
    expect(reads.getCitationRedditCommunities).toHaveBeenCalledWith(BRAND, filters, ['reddit.com']);
  });

  it("runs Product Visibility's reads, with their filters", async () => {
    const filters = { datePreset: '30d', chatgptMarket: 'us' };
    shopping.getShoppingShelf.mockResolvedValue({ rows: [], stats: {}, catalogProducts: null });
    const res = await post({ read: 'shoppingShelf', args: [BRAND, filters] });
    expect(res.status).toBe(200);
    expect(shopping.getShoppingShelf).toHaveBeenCalledWith(BRAND, filters);
    shopping.getShoppingBestSellers.mockResolvedValue({ source: null, products: [] });
    expect((await post({ read: 'shoppingBestSellers', args: [BRAND] })).status).toBe(200);
    expect(shopping.getShoppingBestSellers).toHaveBeenCalledWith(BRAND);
  });

  it('logs a slow read with its sections, and answers a Server-Timing header', async () => {
    vi.useFakeTimers({ toFake: ['performance'] });
    try {
      const { timed } = await import('@/lib/perf/read-timing');
      reads.getInsightsData.mockImplementation(async () => {
        await timed('summary', async () => vi.advanceTimersByTime(2500));
        await timed('trend', async () => {
          vi.advanceTimersByTime(40);
          throw new Error('down');
        }).catch(() => null);
        return { summary: {} };
      });
      const res = await post({ read: 'insights', args: [BRAND, { anchor24h: true }] });
      expect(res.status).toBe(200);
      expect(res.headers.get('Server-Timing')).toBe(
        'total;dur=2540, summary;dur=2500, trend;dur=40',
      );
      expect(await res.json()).toEqual({ data: { summary: {} } });
      expect(console.warn).toHaveBeenCalledWith('[visibility/timing]', expect.any(String));
      const line = JSON.parse(vi.mocked(console.warn).mock.calls[0][1] as string);
      expect(line).toEqual({
        view: 'overview',
        read: 'insights',
        range: '24h',
        brandId: BRAND,
        status: 200,
        totalMs: 2540,
        sections: { summary: 2500, trend: 40 },
        failed: ['trend'],
        cache: null,
        slow: true,
        sample: 1,
      });
    } finally {
      vi.useRealTimers();
    }
  });

  it('sends Mentions and Citations reads through the result cache, and says what it did', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0);
    reads.getMentionsOverview.mockResolvedValue({ current: { answers: 12 } });
    // VISIBILITY_CACHE_ENABLED unset: the read runs as before, logged "off".
    const res = await post({ read: 'mentionsOverview', args: [BRAND, WEEK] });
    expect(await res.json()).toEqual({ data: { current: { answers: 12 } } });
    expect(reads.getMentionsOverview).toHaveBeenCalledWith(BRAND, WEEK);
    expect(res.headers.get('Server-Timing')).toMatch(/, cache;desc=off$/);
    const line = JSON.parse(vi.mocked(console.info).mock.calls[0][1] as string);
    expect(line.cache).toBe('off');

    // A read the cache doesn't serve has no cache outcome.
    reads.getTopics.mockResolvedValue([]);
    const topics = await post({ read: 'topics', args: [BRAND] });
    expect(topics.headers.get('Server-Timing')).not.toContain('cache');
    expect(JSON.parse(vi.mocked(console.info).mock.calls[1][1] as string).cache).toBeNull();
  });

  it('times a read with no sections of its own as a whole, and a failed one too', async () => {
    reads.getTopics.mockResolvedValue([]);
    const ok = await post({ read: 'topics', args: [BRAND] });
    expect(ok.headers.get('Server-Timing')).toMatch(/^total;dur=\d+$/);

    reads.getCitationsOverview.mockRejectedValue(new Error('down'));
    const failed = await post({ read: 'citationsOverview', args: [BRAND, { datePreset: '30d' }] });
    expect(failed.status).toBe(500);
    // Through the result cache, off here: the read failed live, as before.
    expect(failed.headers.get('Server-Timing')).toMatch(/^total;dur=\d+, cache;desc=off$/);
    expect(console.error).toHaveBeenCalledWith(
      expect.stringMatching(/^\[visibility\/read\] citationsOverview failed after \d+ms:$/),
      expect.any(Error),
    );
    const line = JSON.parse(vi.mocked(console.warn).mock.calls.at(-1)![1] as string);
    expect(line).toMatchObject({ view: 'citations', range: '30d', status: 500, sample: 1 });
  });

  it('reads where AI sends shoppers in one read, a part that fails coming back empty', async () => {
    shopping.getShoppingMerchantSplit.mockRejectedValue(new Error('down'));
    shopping.getResellerPriceAlerts.mockResolvedValue([{ productTitle: 'Beans' }]);
    shopping.getShoppingPriceDifferences.mockRejectedValue(new Error('down'));
    shopping.getShoppingSoldOutProducts.mockRejectedValue(new Error('down'));
    const res = await post({ read: 'shoppingDestinations', args: [BRAND, { datePreset: '7d' }] });
    expect(await res.json()).toEqual({
      data: {
        split: null,
        priceAlerts: [{ productTitle: 'Beans' }],
        priceDifferences: null,
        soldOut: null,
      },
    });
  });
});
