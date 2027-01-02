import type {
  AdsAccount,
  AdsAnalytics,
  AdsAnswer,
  AdsCampaigns,
  AdsChosenDecision,
  AdsDecision,
  AdsOpportunities,
  AdsOpportunity,
  AdsOpportunityDetail,
  AdsOverview,
  AdsReason,
  AdsSettings,
  AdsThresholds,
} from './api';
import type { AdsPeriod } from './tabs';

/**
 * What Ads' early access looks through (owner, 2027-01-02): every tab as it is
 * once it is open, filled with an example, the one Customer Simulation has: the
 * same brand, competitors and prompts. None of it is measured, and the page
 * says so. The tabs agree with each other: the Overview counts Opportunities'
 * rows, and its spend is the campaigns'. The same at every read.
 */

const BRAND = 'Nike';
const SITE = 'nike.com';
/** The example's brand, for its logo where a customer's own would be. */
export const ADS_SAMPLE_BRAND = { name: BRAND, domain: SITE } as const;
/** Its competitors' sites, for their logos. */
const RIVAL_SITES: Record<string, string> = {
  Brooks: 'brooksrunning.com',
  ASICS: 'asics.com',
  HOKA: 'hoka.com',
  Adidas: 'adidas.com',
};
const CURRENCY = 'USD';
const DAY_MS = 86_400_000;
const MICROS = 1_000_000;

/** As the server's (server/src/config/ads.js). */
const THRESHOLDS: AdsThresholds = { minIntentWeight: 0.85, leadPosition: 1, minPaidVolume: 1000 };

export const ADS_SAMPLE_TOPICS = ['daily', 'trail', 'race'] as const;
type TopicKey = (typeof ADS_SAMPLE_TOPICS)[number];

interface Standing {
  topic: TopicKey;
  /** Google searches a month; null when not measured. */
  volume: number | null;
  /** Who the answers name, the first first. */
  named: readonly string[];
  cited?: boolean;
  /** An ad was already drafted for it. */
  drafted?: boolean;
  /** What a person chose over the rule. */
  chosen?: AdsChosenDecision;
}

/** The buying-intent prompts, the most searched first. */
const STANDINGS = {
  flat: { topic: 'daily', volume: 18100, named: ['Brooks', 'ASICS', 'HOKA'], drafted: true },
  wide: { topic: 'daily', volume: 14800, named: ['Brooks', 'HOKA', BRAND] },
  waterproof: { topic: 'trail', volume: 9900, named: ['HOKA', 'Adidas', 'Brooks'], drafted: true },
  beginners: { topic: 'daily', volume: 6600, named: [BRAND, 'ASICS', 'Brooks'], cited: true },
  fast: { topic: 'race', volume: 2400, named: ['Adidas', BRAND, 'ASICS'], cited: true },
  winter: { topic: 'trail', volume: 1900, named: ['HOKA', 'ASICS', BRAND], chosen: 'pay' },
  marathon: { topic: 'race', volume: 1300, named: [BRAND, 'ASICS', 'Adidas'], cited: true },
  plates: { topic: 'race', volume: 880, named: [BRAND, 'Adidas', 'HOKA'], cited: true },
  cushion: { topic: 'daily', volume: 720, named: ['HOKA', BRAND, 'Brooks'], cited: true },
  gravel: { topic: 'trail', volume: 590, named: ['Brooks', 'HOKA', 'ASICS'] },
  heavy: { topic: 'daily', volume: null, named: ['Brooks', 'HOKA', 'ASICS'] },
} as const satisfies Record<string, Standing>;
export type AdsSamplePrompt = keyof typeof STANDINGS;
export const ADS_SAMPLE_PROMPTS = Object.keys(STANDINGS) as AdsSamplePrompt[];
export const ADS_SAMPLE_SEARCHES = ['review', 'sizes', 'compared'] as const;
export const ADS_SAMPLE_ANSWERS = ['pick', 'compare', 'depends'] as const;

/** Its words in the reader's language. */
export interface AdsSampleWords {
  topic: (key: TopicKey) => string;
  prompt: (key: AdsSamplePrompt) => string;
  search: (key: (typeof ADS_SAMPLE_SEARCHES)[number]) => string;
  answer: (
    key: (typeof ADS_SAMPLE_ANSWERS)[number],
    names: { first: string; second: string; third: string },
  ) => string;
  ad: (topic: TopicKey, part: 'headline' | 'description' | 'hint') => string;
}

const standing = (key: AdsSamplePrompt): Standing => STANDINGS[key];
const day = (now: number, back: number) => new Date(now - back * DAY_MS).toISOString();
const cents = (value: number) => Math.round(value * 100) / 100;

/** The rule's decision and its reasons, as the server's (server/src/lib/ads/decision.js). */
function ruleOf(s: Standing): { decision: AdsDecision; reasons: AdsReason[] } {
  const paid = { code: 'paid_not_measured', rivalPays: true, wePay: true };
  if (s.named[0] === BRAND) {
    return {
      decision: 'earn',
      reasons: [{ code: 'we_lead', position: 1 }, ...(s.cited ? [{ code: 'we_cited' }] : []), paid],
    };
  }
  const threshold = THRESHOLDS.minPaidVolume;
  const searched = s.volume !== null && s.volume >= threshold;
  return {
    decision: searched ? 'earn_pay' : 'earn',
    reasons: [
      { code: 'rival_leads', competitorId: s.named[0] },
      s.volume === null
        ? { code: 'volume_not_measured', threshold }
        : { code: searched ? 'volume_at_least' : 'volume_below', volume: s.volume, threshold },
      paid,
    ],
  };
}

function rowOf(key: AdsSamplePrompt, w: AdsSampleWords, now: number): AdsOpportunity {
  const s = standing(key);
  const rule = ruleOf(s);
  const us = s.named.indexOf(BRAND) + 1;
  return {
    promptId: key,
    text: w.prompt(key),
    topic: { id: s.topic, name: w.topic(s.topic) },
    decision: s.chosen ?? rule.decision,
    recommended: rule.decision,
    override: s.chosen ? { decision: s.chosen, setBy: '', setAt: day(now, 3) } : null,
    leader: us === 1 ? 'us' : s.named[0],
    leaderName: us === 1 ? null : s.named[0],
    leaderDomain: us === 1 ? null : (RIVAL_SITES[s.named[0]] ?? null),
    ourPosition: us > 1 ? us : null,
    weNamed: us > 0,
    weCited: !!s.cited,
    volume: s.volume,
    adChannels: ['chatgpt'],
    wePay: null,
    paid: null,
    paidMeasured: false,
    reasons: rule.reasons,
  };
}

export function sampleOpportunities(
  w: AdsSampleWords,
  period: AdsPeriod,
  now: number,
): AdsOpportunities {
  const rows = ADS_SAMPLE_PROMPTS.map((key) => rowOf(key, w, now));
  return { period, rows, total: rows.length, locked: 0, notAnalysed: 0, sinceLastWeek: null };
}

/** The sites an answer cites beside the brand's own. */
const SITES = ['runnersworld.com', 'reddit.com', 'youtube.com'];
const PLATFORMS = ['chatgpt-web', 'gemini-web', 'google-aimode'];

export function sampleOpportunity(
  key: AdsSamplePrompt,
  w: AdsSampleWords,
  now: number,
): AdsOpportunityDetail {
  const s = standing(key);
  const answers = PLATFORMS.map((platform, i): AdsAnswer => {
    // Each assistant has its own third pick; who leads stays.
    const [first, second, third] = i === 2 ? [s.named[0], s.named[2], s.named[1]] : s.named;
    const names = [first, second, third];
    return {
      platform,
      region: 'US',
      at: day(now, 0.3),
      excerpt: w.answer(ADS_SAMPLE_ANSWERS[i], { first, second, third }),
      mentionPosition: names.includes(BRAND) ? names.indexOf(BRAND) + 1 : null,
      competitors: names.flatMap((name, at) =>
        name === BRAND ? [] : [{ name, position: at + 1 }],
      ),
      domains: [...(s.cited ? [SITE] : []), SITES[i], SITES[(i + 1) % SITES.length]],
    };
  });
  return {
    promptId: key,
    answers,
    fanOuts: ADS_SAMPLE_SEARCHES.map((q, i) => ({ query: w.search(q), platform: PLATFORMS[i] })),
    keywords: [w.topic(s.topic), w.search('review')],
    earn: { page: s.cited ? `https://www.${SITE}/running` : null, action: null },
    drafts: s.drafted
      ? [
          {
            id: `${key}.chatgpt`,
            channel: 'chatgpt',
            headlines: [w.ad(s.topic, 'headline')],
            descriptions: [w.ad(s.topic, 'description')],
            contextHint: w.ad(s.topic, 'hint'),
            gate: { limits: 'confirmed' },
          },
        ]
      : [],
    facts: [],
  };
}

/** A month of each campaign: its spend, clicks and impressions. */
const CAMPAIGNS = {
  daily: ['active', 1840, 1310, 96_000],
  trail: ['active', 1260, 820, 61_000],
  race: ['paused', 540, 395, 27_500],
} as const satisfies Record<TopicKey, readonly ['active' | 'paused', number, number, number]>;
/** AI-assisted signups in a month. */
const SIGNUPS = 187;
/** The other periods beside a month. */
const SHARE: Record<AdsPeriod, number> = { '7d': 0.24, '30d': 1, '90d': 2.7 };

const ACCOUNT = 'example-account';
export function sampleAccounts(now: number): AdsAccount[] {
  return [
    {
      id: ACCOUNT,
      platform: 'chatgpt',
      externalId: ACCOUNT,
      name: BRAND,
      currencyCode: CURRENCY,
      timeZone: 'America/Los_Angeles',
      status: 'active',
      lastError: null,
      lastSyncedAt: day(now, 0.3),
      syncedThrough: day(now, 1).slice(0, 10),
      createdAt: day(now, 90),
    },
  ];
}
export const sampleAnalytics = (): AdsAnalytics => ({ status: 'connected' });

export function sampleCampaigns(w: AdsSampleWords, period: AdsPeriod, now: number): AdsCampaigns {
  const days = Number.parseInt(period, 10);
  return {
    range: { from: day(now, days).slice(0, 10), to: day(now, 1).slice(0, 10) },
    accounts: sampleAccounts(now),
    campaigns: ADS_SAMPLE_TOPICS.map((topic) => {
      const [status, month, monthClicks, shown] = CAMPAIGNS[topic];
      const spend = cents(month * SHARE[period]);
      const clicks = Math.round(monthClicks * SHARE[period]);
      return {
        accountId: ACCOUNT,
        campaignId: topic,
        platform: 'chatgpt' as const,
        currencyCode: CURRENCY,
        name: w.topic(topic),
        status,
        impressions: Math.round(shown * SHARE[period]),
        clicks,
        costMicros: Math.round(spend * MICROS),
        spend,
        cpc: cents(spend / clicks),
        conversions: 0,
        conversionValue: 0,
        costPerConversion: null,
      };
    }),
  };
}

export function sampleOverview(period: AdsPeriod): AdsOverview {
  const earned = ADS_SAMPLE_PROMPTS.filter((key) => standing(key).cited).length;
  const total = ADS_SAMPLE_PROMPTS.length;
  const amount = cents(
    ADS_SAMPLE_TOPICS.reduce((sum, topic) => sum + cents(CAMPAIGNS[topic][1] * SHARE[period]), 0),
  );
  const signups = Math.round(SIGNUPS * SHARE[period]);
  return {
    period,
    total,
    notAnalysed: 0,
    locked: 0,
    paidMeasured: false,
    bar: { earned, earnedPaid: null, paidOnly: null, neither: total - earned },
    spend: null,
    paidSov: null,
    signups,
    cost: {
      spend: [{ currencyCode: CURRENCY, amount }],
      perSignup: { currencyCode: CURRENCY, amount: cents(amount / signups) },
    },
  };
}

export const sampleSettings = (): AdsSettings => ({
  saved: {},
  thresholds: THRESHOLDS,
  defaults: THRESHOLDS,
});
