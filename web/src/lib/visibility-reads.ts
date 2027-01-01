import type * as chosenFirst from '@/lib/actions/chosen-first';
import type * as citations from '@/lib/actions/citations';
import type * as competitor from '@/lib/actions/competitor';
import type * as creators from '@/lib/actions/creators';
import type * as dashboards from '@/lib/actions/dashboards';
import type * as dataHealth from '@/lib/actions/data-health';
import type * as firstResults from '@/lib/actions/first-results';
import type * as firstTimes from '@/lib/actions/first-times';
import type * as firstWeek from '@/lib/actions/first-week';
import type * as insightsAnswers from '@/lib/actions/insights-answers';
import type * as changeAlerts from '@/lib/actions/change-alerts';
import type * as rivalAlerts from '@/lib/actions/rival-alerts';
import type * as runProgress from '@/lib/actions/run-progress';
import type * as thisMonth from '@/lib/actions/insights-this-month';
import type * as openActions from '@/lib/actions/open-actions-by-kpi';
import type * as businessHub from '@/lib/actions/business-hub';
import type * as prompt from '@/lib/actions/prompt';
import type * as userBrandState from '@/lib/actions/user-brand-state';
import type * as lostPrompts from '@/lib/actions/lost-prompts';
import type * as mentions from '@/lib/actions/mentions';
import type * as shopping from '@/lib/actions/shopping';
import type * as shoppingMarket from '@/lib/actions/shopping-market';
import type * as openAiIndex from '@/lib/actions/shopping-openai-index';
import type * as topic from '@/lib/actions/topic';
import type * as tracking from '@/lib/actions/tracking';
import type * as visibilityGoal from '@/lib/actions/visibility-goal';
import type * as youtubeOwn from '@/lib/actions/youtube-own';
import type * as shoppingPage from '@/lib/shopping/page-reads';

/**
 * The Visibility tabs' reads (Overview, Mentions, Citations, Product
 * Visibility, and the run line above them) and the Competitors page's, from the browser, through one route
 * (/api/visibility/read) rather than as server actions.
 *
 * Next runs a page's server actions one at a time: opening a tab sent five
 * or six reads, and each waited for the one before it (and for the menu's
 * own), so a tab took the sum of its reads. Fetches to a route run side by
 * side, so it takes the slowest one. Each function keeps its server action's
 * name and arguments; the route calls that action with the member's session.
 * The same pattern as the AI Traffic page's (traffic-reads.ts).
 */

export const VISIBILITY_READS = [
  'insights',
  // Overview's retry of the sections whose read failed.
  'insightsSections',
  'insightsOpportunities',
  // Lost this week.
  'lostPrompts',
  'lostAnswers',
  'dataHealth',
  'repeatGaps',
  // You vs. rivals › Chosen first (#3835), read when its tab opens.
  'chosenFirst',
  // Overview's first times in AI (#3849).
  'firstTimes',
  // How far AI is with a new brand's first prompts.
  'firstAnswers',
  // What a new brand has done of its first week.
  'firstWeek',
  // Overview's cards and panels.
  'insightsAnswers',
  'insightsBreakdown',
  'insightsBrandChanges',
  'insightsRivalSignals',
  'insightsThisMonth',
  'insightsOpenActions',
  'insightsBusinessHub',
  // The trend's goal with a date (#4235).
  'insightsGoal',
  'insightsLocationQuota',
  'insightsUserState',
  'filterOptions',
  'runProgress',
  'trackingWindow',
  'prompts',
  'topics',
  'competitors',
  'mentionsOverview',
  'mentionsList',
  'mentionsAnswerPlace',
  'mentionsAnswerForms',
  'mentionsAnswerLanguage',
  'mentionsPerception',
  'citationsOverview',
  'citationGaps',
  // Citations › Source classes over time (00651).
  'citationClassTrend',
  // Citations › Citation position (#3646).
  'citationPosition',
  // Citations › Your pages (#4264, #4265): the brand's own cited pages.
  'ownCitedPages',
  // Citations › Outreach list.
  // The pages of Competitor Gaps' sites, read when a site or the page list opens.
  'citationGapPages',
  'citationOutreach',
  // Citations › YouTube (#3535): the videos, and one video's prompts.
  'citationYoutube',
  'citationYoutubePrompts',
  // Citations › YouTube, the videos marked as ours (00696).
  'citationYoutubeOwn',
  // Citations › Social (#3647): the channels, one post's prompts, Reddit's communities.
  'citationSocial',
  'citationSocialPrompts',
  'citationRedditCommunities',
  // Citations › Decay (#3648): the pages AI stopped citing.
  'citationDecay',
  'citationDecayDetail',
  // Citations › Change: the pages AI cites more than the week before.
  'citationRise',
  'citationRiseDetail',
  // Citations › Google vs AI (#3481): Search Console beside the citations, per page.
  'citationGoogleVsAi',
  'hasCitations',
  // Product Visibility (Visibility's fourth tab).
  'shoppingMarket',
  'shoppingFilterOptions',
  'shoppingSources',
  'shoppingAmazonAlert',
  'shoppingOverview',
  'shoppingShelf',
  'shoppingOrders',
  'shoppingDestinations',
  'shoppingProducts',
  // The store's best sellers AI never shows (#4262).
  'shoppingBestSellers',
  'shoppingOwnProducts',
  'shoppingCategories',
  'shoppingActionResults',
  'shoppingSearchAppearance',
  'shoppingOpenAiIndex',
  'shoppingCompetitorSummary',
  'shoppingCompetitorProducts',
  // The Competitors page: the cards, the ranking, and the competitor picked.
  'mergedCompetitors',
  'competitorComparison',
  'competitorSentiment',
  'headToHead',
  // The next goal's topics, from the head-to-head with the rival above.
  'competitorGoalTopics',
  'headToHeadRuns',
  'competitorTimeline',
  // Influencers.
  'creators',
  'creatorDetail',
  'creatorResults',
  // Dashboards: the list with the dashboard to open.
  'openDashboards',
] as const;
export type VisibilityRead = (typeof VISIBILITY_READS)[number];

async function read<T>(name: VisibilityRead, args: unknown[]): Promise<T> {
  const res = await fetch('/api/visibility/read', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ read: name, args }),
  });
  const body = (await res.json().catch(() => ({}))) as { data?: T; error?: string };
  if (!res.ok) throw new Error(body.error || `Failed to load ${name}`);
  return body.data as T;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Read = (...args: any[]) => Promise<unknown>;
const via =
  <F extends Read>(name: VisibilityRead) =>
  (...args: Parameters<F>) =>
    read<Awaited<ReturnType<F>>>(name, args);

export const getInsightsData = via<typeof tracking.getInsightsData>('insights');
export const getInsightsSections = via<typeof tracking.getInsightsSections>('insightsSections');
export const getInsightsOpportunities =
  via<typeof tracking.getInsightsOpportunities>('insightsOpportunities');
export const getLostPrompts = via<typeof lostPrompts.getLostPrompts>('lostPrompts');
export const getLostAnswers = via<typeof lostPrompts.getLostAnswers>('lostAnswers');
export const getDataHealth = via<typeof dataHealth.getDataHealth>('dataHealth');
export const getRepeatGaps = via<typeof dataHealth.getRepeatGaps>('repeatGaps');
export const getChosenFirst = via<typeof chosenFirst.getChosenFirst>('chosenFirst');
export const getFirstAnswers = via<typeof firstResults.getFirstAnswers>('firstAnswers');
export const getFirstWeek = via<typeof firstWeek.getFirstWeek>('firstWeek');
export const getFirstTimes = via<typeof firstTimes.getFirstTimes>('firstTimes');
// Overview's cards and panels.
export const getInsightsAnswers = via<typeof insightsAnswers.getInsightsAnswers>('insightsAnswers');
export const getInsightsBreakdown = via<typeof tracking.getInsightsBreakdown>('insightsBreakdown');
export const getBrandChanges = via<typeof changeAlerts.getBrandChanges>('insightsBrandChanges');
export const getRivalSignals = via<typeof rivalAlerts.getRivalSignals>('insightsRivalSignals');
export const getThisMonthWork = via<typeof thisMonth.getThisMonthWork>('insightsThisMonth');
export const getOpenActionCountsByKpi =
  via<typeof openActions.getOpenActionCountsByKpi>('insightsOpenActions');
export const getVisibilityGoal = via<typeof visibilityGoal.getVisibilityGoal>('insightsGoal');
export const getBusinessHubCard = via<typeof businessHub.getBusinessHubCard>('insightsBusinessHub');
export const getLocationQuota = via<typeof prompt.getLocationQuota>('insightsLocationQuota');
export const readUserBrandState =
  via<typeof userBrandState.readUserBrandState>('insightsUserState');

export const openDashboards = via<typeof dashboards.openDashboards>('openDashboards');

export const getBrandFilterOptions = via<typeof tracking.getBrandFilterOptions>('filterOptions');
export const getRunProgress = via<typeof runProgress.getRunProgress>('runProgress');
export const getTrackingWindow = via<typeof tracking.getTrackingWindow>('trackingWindow');
export const getBrandPrompts = via<typeof tracking.getBrandPrompts>('prompts');
export const getTopics = via<typeof topic.getTopics>('topics');
export const getCompetitors = via<typeof competitor.getCompetitors>('competitors');
export const getMentionsOverview = via<typeof mentions.getMentionsOverview>('mentionsOverview');
export const listMentions = via<typeof mentions.listMentions>('mentionsList');
export const getMentionsAnswerPlace =
  via<typeof mentions.getMentionsAnswerPlace>('mentionsAnswerPlace');
export const getMentionsAnswerForms =
  via<typeof mentions.getMentionsAnswerForms>('mentionsAnswerForms');
export const getMentionsAnswerLanguage =
  via<typeof mentions.getMentionsAnswerLanguage>('mentionsAnswerLanguage');
export const getMentionsPerception =
  via<typeof mentions.getMentionsPerception>('mentionsPerception');
export const getCitationsOverview = via<typeof citations.getCitationsOverview>('citationsOverview');
export const getCitationGaps = via<typeof citations.getCitationGaps>('citationGaps');
export const getCitationClassTrend =
  via<typeof citations.getCitationClassTrend>('citationClassTrend');
export const getCitationPositionSummary =
  via<typeof citations.getCitationPositionSummary>('citationPosition');
export const getOwnCitedPages = via<typeof citations.getOwnCitedPages>('ownCitedPages');
export const getCitationGapPages = via<typeof citations.getCitationGapPages>('citationGapPages');
export const getCitationOutreach = via<typeof citations.getCitationOutreach>('citationOutreach');
export const getCitationYoutube = via<typeof citations.getCitationYoutube>('citationYoutube');
export const getCitationYoutubePrompts =
  via<typeof citations.getCitationYoutubePrompts>('citationYoutubePrompts');
export const getYoutubeOwnMarks = via<typeof youtubeOwn.getYoutubeOwnMarks>('citationYoutubeOwn');
export const getCitationSocial = via<typeof citations.getCitationSocial>('citationSocial');
export const getCitationSocialPrompts =
  via<typeof citations.getCitationSocialPrompts>('citationSocialPrompts');
export const getCitationRedditCommunities = via<typeof citations.getCitationRedditCommunities>(
  'citationRedditCommunities',
);
export const getCitationDecay = via<typeof citations.getCitationDecay>('citationDecay');
export const getCitationDecayDetail =
  via<typeof citations.getCitationDecayDetail>('citationDecayDetail');
export const getCitationRise = via<typeof citations.getCitationRise>('citationRise');
export const getCitationRiseDetail =
  via<typeof citations.getCitationRiseDetail>('citationRiseDetail');
export const getCitationGoogleVsAi =
  via<typeof citations.getCitationGoogleVsAi>('citationGoogleVsAi');
export const getCreators = via<typeof creators.getCreators>('creators');
export const getCreatorDetail = via<typeof creators.getCreatorDetail>('creatorDetail');
export const getCreatorResults = via<typeof creators.getCreatorResults>('creatorResults');
export const brandHasCitations = via<typeof citations.brandHasCitations>('hasCitations');

// Product Visibility.
export const getBrandMarketCountries =
  via<typeof shoppingMarket.getBrandMarketCountries>('shoppingMarket');
export const getShoppingFilterOptions =
  via<typeof shopping.getShoppingFilterOptions>('shoppingFilterOptions');
export const getProductSources = via<typeof shoppingPage.getProductSources>('shoppingSources');
export const getShoppingAmazonShareDropAlert =
  via<typeof shopping.getShoppingAmazonShareDropAlert>('shoppingAmazonAlert');
export const getShoppingOverview = via<typeof shopping.getShoppingOverview>('shoppingOverview');
export const getShoppingShelf = via<typeof shopping.getShoppingShelf>('shoppingShelf');
export const getShoppingAiOrders = via<typeof shopping.getShoppingAiOrders>('shoppingOrders');
export const getShoppingDestinations =
  via<typeof shoppingPage.getShoppingDestinations>('shoppingDestinations');
export const getShoppingProducts = via<typeof shopping.getShoppingProducts>('shoppingProducts');
export const getShoppingBestSellers =
  via<typeof shopping.getShoppingBestSellers>('shoppingBestSellers');
export const getOwnProducts = via<typeof shopping.getOwnProducts>('shoppingOwnProducts');
export const getShoppingCategories =
  via<typeof shopping.getShoppingCategories>('shoppingCategories');
export const getShoppingActionResults =
  via<typeof shopping.getShoppingActionResults>('shoppingActionResults');
export const getShoppingSearchAppearance = via<typeof shopping.getShoppingSearchAppearance>(
  'shoppingSearchAppearance',
);
export const getOpenAiIndexRead = via<typeof openAiIndex.getOpenAiIndexRead>('shoppingOpenAiIndex');
export const getCompetitorSummary = via<typeof shopping.getCompetitorSummary>(
  'shoppingCompetitorSummary',
);
export const getCompetitorProducts = via<typeof shopping.getCompetitorProducts>(
  'shoppingCompetitorProducts',
);

// The Competitors page.
export const getMergedCompetitors =
  via<typeof competitor.getMergedCompetitors>('mergedCompetitors');
export const getCompetitorComparison =
  via<typeof tracking.getCompetitorComparison>('competitorComparison');
export const getCompetitorSentiment =
  via<typeof tracking.getCompetitorSentiment>('competitorSentiment');
export const getHeadToHeadComparison = via<typeof tracking.getHeadToHeadComparison>('headToHead');
export const getCompetitorGoalTopics =
  via<typeof tracking.getCompetitorGoalTopics>('competitorGoalTopics');
export const getHeadToHeadRuns = via<typeof tracking.getHeadToHeadRuns>('headToHeadRuns');
export const getCompetitorTimeline =
  via<typeof competitor.getCompetitorTimeline>('competitorTimeline');
