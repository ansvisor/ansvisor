import { z } from 'zod';
import { createClient } from '@/lib/supabase/server';
import { getChosenFirst } from '@/lib/actions/chosen-first';
import {
  brandHasCitations,
  getCitationClassTrend,
  getCitationPositionSummary,
  getCitationGaps,
  getCitationGapPages,
  getOwnCitedPages,
  getCitationOutreach,
  getCitationRedditCommunities,
  getCitationsOverview,
  getCitationSocial,
  getCitationSocialPrompts,
  getCitationYoutube,
  getCitationYoutubePrompts,
  getCitationDecay,
  getCitationDecayDetail,
  getCitationRise,
  getCitationRiseDetail,
  getCitationGoogleVsAi,
} from '@/lib/actions/citations';
import {
  getCompetitors,
  getCompetitorTimeline,
  getMergedCompetitors,
} from '@/lib/actions/competitor';
import { getCreatorDetail, getCreatorResults, getCreators } from '@/lib/actions/creators';
import { getInsightsAnswers } from '@/lib/actions/insights-answers';
import { getBrandChanges } from '@/lib/actions/change-alerts';
import { getRivalSignals } from '@/lib/actions/rival-alerts';
import { getThisMonthWork } from '@/lib/actions/insights-this-month';
import { getVisibilityGoal } from '@/lib/actions/visibility-goal';
import { getOpenActionCountsByKpi } from '@/lib/actions/open-actions-by-kpi';
import { getBusinessHubCard } from '@/lib/actions/business-hub';
import { getLocationQuota } from '@/lib/actions/prompt';
import { readUserBrandState } from '@/lib/actions/user-brand-state';
import { openDashboards } from '@/lib/actions/dashboards';
import { getDataHealth, getRepeatGaps } from '@/lib/actions/data-health';
import { getRunProgress } from '@/lib/actions/run-progress';
import { getFirstAnswers } from '@/lib/actions/first-results';
import { getFirstWeek } from '@/lib/actions/first-week';
import { getFirstTimes } from '@/lib/actions/first-times';
import { getLostAnswers, getLostPrompts } from '@/lib/actions/lost-prompts';
import {
  getMentionsAnswerForms,
  getMentionsAnswerLanguage,
  getMentionsAnswerPlace,
  getMentionsOverview,
  getMentionsPerception,
  listMentions,
} from '@/lib/actions/mentions';
import {
  getCompetitorProducts,
  getCompetitorSummary,
  getOwnProducts,
  getShoppingActionResults,
  getShoppingAiOrders,
  getShoppingAmazonShareDropAlert,
  getShoppingBestSellers,
  getShoppingCategories,
  getShoppingFilterOptions,
  getShoppingOverview,
  getShoppingProducts,
  getShoppingSearchAppearance,
  getShoppingShelf,
} from '@/lib/actions/shopping';
import { getBrandMarketCountries } from '@/lib/actions/shopping-market';
import { getOpenAiIndexRead } from '@/lib/actions/shopping-openai-index';
import { getTopics } from '@/lib/actions/topic';
import {
  getBrandFilterOptions,
  getBrandPrompts,
  getCompetitorComparison,
  getCompetitorGoalTopics,
  getCompetitorSentiment,
  getHeadToHeadComparison,
  getHeadToHeadRuns,
  getInsightsBreakdown,
  getInsightsData,
  getInsightsOpportunities,
  getInsightsSections,
  getTrackingWindow,
} from '@/lib/actions/tracking';
import { getYoutubeOwnMarks } from '@/lib/actions/youtube-own';
import { createReadTiming, serverTiming, withReadTiming } from '@/lib/perf/read-timing';
import { logVisibilityTiming } from '@/lib/perf/visibility-timing';
import { getProductSources, getShoppingDestinations } from '@/lib/shopping/page-reads';
import { cachedVisibilityRead } from '@/lib/visibility-cache';
import { CACHED_VISIBILITY_READS } from '@/lib/visibility-cache/keys';
import { VISIBILITY_READS, type VisibilityRead } from '@/lib/visibility-reads';

/**
 * POST /api/visibility/read — one of the Visibility tabs' reads, by name,
 * with the server action's own arguments (lib/visibility-reads.ts). A route
 * because the browser runs fetches side by side, where Next runs a page's
 * server actions one at a time.
 *
 * Reads through the signed-in member's session, as the actions do, so RLS
 * and the functions' brand checks decide whose brand this is.
 */

export const runtime = 'nodejs';

// Every read takes the brand first.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const READS: Record<VisibilityRead, (brandId: string, ...rest: any[]) => Promise<unknown>> = {
  insights: getInsightsData,
  insightsSections: getInsightsSections,
  insightsOpportunities: getInsightsOpportunities,
  lostPrompts: getLostPrompts,
  lostAnswers: getLostAnswers,
  dataHealth: getDataHealth,
  repeatGaps: getRepeatGaps,
  chosenFirst: getChosenFirst,
  firstTimes: getFirstTimes,
  firstAnswers: getFirstAnswers,
  firstWeek: getFirstWeek,
  insightsAnswers: getInsightsAnswers,
  insightsBreakdown: getInsightsBreakdown,
  insightsBrandChanges: getBrandChanges,
  insightsRivalSignals: getRivalSignals,
  insightsThisMonth: getThisMonthWork,
  insightsOpenActions: getOpenActionCountsByKpi,
  insightsGoal: getVisibilityGoal,
  insightsBusinessHub: getBusinessHubCard,
  insightsLocationQuota: getLocationQuota,
  insightsUserState: readUserBrandState,
  filterOptions: getBrandFilterOptions,
  runProgress: getRunProgress,
  trackingWindow: getTrackingWindow,
  prompts: getBrandPrompts,
  topics: getTopics,
  competitors: getCompetitors,
  mentionsOverview: getMentionsOverview,
  mentionsList: listMentions,
  mentionsAnswerPlace: getMentionsAnswerPlace,
  mentionsAnswerForms: getMentionsAnswerForms,
  mentionsAnswerLanguage: getMentionsAnswerLanguage,
  mentionsPerception: getMentionsPerception,
  citationsOverview: getCitationsOverview,
  citationGaps: getCitationGaps,
  citationClassTrend: getCitationClassTrend,
  citationPosition: getCitationPositionSummary,
  ownCitedPages: getOwnCitedPages,
  citationGapPages: getCitationGapPages,
  citationOutreach: getCitationOutreach,
  citationYoutube: getCitationYoutube,
  citationYoutubePrompts: getCitationYoutubePrompts,
  citationYoutubeOwn: getYoutubeOwnMarks,
  citationSocial: getCitationSocial,
  citationSocialPrompts: getCitationSocialPrompts,
  citationRedditCommunities: getCitationRedditCommunities,
  citationDecay: getCitationDecay,
  citationDecayDetail: getCitationDecayDetail,
  citationRise: getCitationRise,
  citationRiseDetail: getCitationRiseDetail,
  citationGoogleVsAi: getCitationGoogleVsAi,
  hasCitations: brandHasCitations,
  shoppingMarket: getBrandMarketCountries,
  shoppingFilterOptions: getShoppingFilterOptions,
  shoppingSources: getProductSources,
  shoppingAmazonAlert: getShoppingAmazonShareDropAlert,
  shoppingOverview: getShoppingOverview,
  shoppingShelf: getShoppingShelf,
  shoppingOrders: getShoppingAiOrders,
  shoppingDestinations: getShoppingDestinations,
  shoppingProducts: getShoppingProducts,
  shoppingBestSellers: getShoppingBestSellers,
  shoppingOwnProducts: getOwnProducts,
  shoppingCategories: getShoppingCategories,
  shoppingActionResults: getShoppingActionResults,
  shoppingSearchAppearance: getShoppingSearchAppearance,
  shoppingOpenAiIndex: getOpenAiIndexRead,
  shoppingCompetitorSummary: getCompetitorSummary,
  shoppingCompetitorProducts: getCompetitorProducts,
  mergedCompetitors: getMergedCompetitors,
  competitorComparison: getCompetitorComparison,
  competitorSentiment: getCompetitorSentiment,
  headToHead: getHeadToHeadComparison,
  competitorGoalTopics: getCompetitorGoalTopics,
  headToHeadRuns: getHeadToHeadRuns,
  competitorTimeline: getCompetitorTimeline,
  creators: getCreators,
  creatorDetail: getCreatorDetail,
  creatorResults: getCreatorResults,
  openDashboards,
};

const body = z.object({
  read: z.enum(VISIBILITY_READS),
  args: z
    .tuple([z.guid()])
    .rest(z.unknown())
    .refine((args) => args.length <= 5),
});

export async function POST(req: Request) {
  const parsed = body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: 'invalid' }, { status: 400 });

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return Response.json({ error: 'unauthorized' }, { status: 401 });

  const [brandId, ...rest] = parsed.data.args;
  // JSON has no undefined: an argument left out arrives as null.
  const args = rest.map((arg) => (arg === null ? undefined : arg));
  // One log line a read, with how long it took and each section's time
  // (lib/perf/visibility-timing.ts), and the same in a Server-Timing header.
  const name = parsed.data.read;
  const timing = createReadTiming();
  const started = performance.now();
  const took = () => Math.round(performance.now() - started);
  const done = (status: number) => {
    const totalMs = took();
    logVisibilityTiming({ read: name, args, brandId, status, totalMs, timing });
    return serverTiming(totalMs, timing);
  };
  try {
    // Mentions' and Citations' reads (and the filters' choices) go through the
    // result cache (lib/visibility-cache) when it is on; the Overview's
    // figures are cached inside getInsightsData.
    const keyOf = CACHED_VISIBILITY_READS[name];
    const run = () => READS[name](brandId, ...args);
    const data = await withReadTiming(timing, () =>
      keyOf
        ? cachedVisibilityRead({ read: name, brandId, key: keyOf(args, Date.now()), compute: run })
        : run(),
    );
    return Response.json(
      { data },
      { headers: { 'Cache-Control': 'private, no-store', 'Server-Timing': done(200) } },
    );
  } catch (err) {
    // The tabs show their own failed state, with Retry; the details stay in the log.
    console.error(`[visibility/read] ${name} failed after ${took()}ms:`, err);
    return Response.json(
      { error: 'Failed to load' },
      { status: 500, headers: { 'Server-Timing': done(500) } },
    );
  }
}
