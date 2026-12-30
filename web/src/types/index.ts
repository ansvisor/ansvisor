import type { FunnelStage } from '@/lib/funnel-stages';

export interface Organization {
  id: string;
  name: string;
  slug: string;
  plan: string;
  subscriptionStatus: string;
  stripeCustomerId?: string;
  stripeSubscriptionId?: string;
  subscriptionEndsAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface Brand {
  id: string;
  organizationId: string;
  name: string;
  slug: string;
  logoUrl?: string;
  industry?: string;
  description?: string;
  region?: string;
  /** Optional US state (USPS code) for state-level geo-targeting; US brands only (#554). */
  state?: string;
  /** Other names AI answers may use for the brand, counted as its name (00575). */
  aliases?: string[];
  language?: string;
  trackingCode?: string;
  shoppingModeEnabled: boolean;
  /**
   * False when Ansvisor staff turned the brand's sentiment analysis off
   * (00622): its answers are saved neutral and the app hides sentiment.
   * Unset (an older row or a hand-made brand) counts as on.
   */
  sentimentEnabled?: boolean;
  /** b2b, ecommerce, b2c or app (Content Editor page types); unset = guessed (siteTypeOf). */
  siteType?: string;
  /** auto = detected from the brand's site at setup or by its catalog; manual = a person chose it (00379). */
  siteTypeSource?: 'auto' | 'manual';
  /** The currency Google Analytics' revenue is in (00755); null or absent while it isn't known. */
  gaCurrency?: string | null;
  /** The snippet follows AI visitors to conversions (CE-017, 00286); off by default. */
  conversionsEnabled?: boolean;
  /** 'wait' keeps the snippet's visitor id only after the site's consent, 'always' at once. */
  conversionsConsent?: 'wait' | 'always';
  /** The thank-you survey after a conversion (00613); off by default, asked only with conversions on. */
  surveyEnabled?: boolean;
  /**
   * The IANA time zone the brand's daily tracking follows (00627): on the
   * cloud it runs at about 03:00 there. Null or absent: with the 02:00 UTC
   * batch.
   */
  trackingTimeZone?: string | null;
  isActive: boolean;
  /**
   * When Ansvisor staff stopped the brand (00624): it stays paused, and only
   * staff start it again. Null or absent while it isn't.
   */
  staffStoppedAt?: string | null;
  /**
   * A pitch project (00677): when it ends. Outside the plan's brands and
   * prompts; null or absent on an ordinary brand and on a converted pitch.
   */
  pitchExpiresAt?: string | null;
  /**
   * The workspace's demo brand: sample data in the real tables, shown as the
   * product is, with every action opening the plan dialog (00380).
   */
  isDemo?: boolean;
  /** When an admin hid the demo brand (after buying a plan); it is never deleted. */
  demoHiddenAt?: string | null;
  domains: BrandDomain[];
  createdAt: string;
  updatedAt: string;
}

export interface BrandDomain {
  id: string;
  brandId: string;
  domain: string;
  country?: string;
  isPrimary: boolean;
}

export interface PromptSet {
  id: string;
  brandId: string;
  name: string;
  prompts: Prompt[];
  createdAt: string;
  updatedAt: string;
}

export interface Prompt {
  id: string;
  promptSetId: string;
  text: string;
  category?: string;
  topicId?: string;
  platforms: AIPlatform[];
  regions: string[];
  models: string[];
  /** Cross-cutting custom labels (#2151), orthogonal to the topic. */
  tags: string[];
  isActive: boolean;
  /** Workflow state (#463 follow-up): null = no status set. */
  workStatus: 'todo' | 'in_progress' | 'done' | null;
  /** Target URLs attached to this prompt (0 when the embed isn't selected). */
  targetUrlCount: number;
  /** Target URLs cited by at least one answer. */
  citedUrlCount: number;
  createdAt: string;
  /**
   * When it started waiting for a spot on the plan (00535): saved past the
   * limit, inactive and not tracked. Absent when it isn't waiting.
   */
  waitingSince?: string | null;
  /**
   * The funnel stage it was written for, when it was added from a staged
   * suggestion, By topic or setup (00610). Absent otherwise.
   */
  funnelStage?: FunnelStage | null;
  /**
   * How many times a day it is asked (00638), when more than once: each run
   * counts its locations against the plan. Absent on one run a day.
   */
  dailyRuns?: number;
  /**
   * 'weekly' when it is asked once a week (00659), on `weeklyDay`; absent
   * on a daily prompt.
   */
  trackingFrequency?: 'weekly';
  /** The ISO weekday a weekly prompt runs on: 1 is Monday, 7 Sunday. */
  weeklyDay?: number;
}

export interface Topic {
  id: string;
  brandId: string;
  name: string;
  isActive: boolean;
  createdAt: string;
}

export type AIPlatform =
  | 'chatgpt'
  | 'gemini'
  | 'claude'
  | 'perplexity'
  | 'grok'
  | 'meta-ai'
  | 'copilot'
  | 'google-ai-overviews'
  | 'google-ai-mode'
  | 'chatgpt-web'
  | 'google-aio'
  | 'google-aimode'
  | 'copilot-web'
  | 'grok-web'
  | 'perplexity-web'
  | 'gemini-web';

export type CheckFrequency = 'daily' | 'weekly' | 'monthly';

export interface BrandPlatform {
  id: string;
  brandId: string;
  platform: AIPlatform;
  isEnabled: boolean;
  checkFrequency: CheckFrequency;
  apiModel?: string;
  lastCheckedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export type Sentiment = 'positive' | 'neutral' | 'negative';

export interface Citation {
  url: string;
  title: string;
  startIndex: number;
  endIndex: number;
}

export interface ObservedSearchQuery {
  query: string;
  engine?: string | null;
  source_platform?: string | null;
}

export interface PromptResult {
  id: string;
  promptId: string;
  brandId: string;
  platform: AIPlatform;
  response: string;
  citations: Citation[];
  mentionCount: number;
  citationCount: number;
  sentiment: Sentiment;
  visibilityScore: number;
  modelUsed?: string;
  region?: string;
  competitorMentions?: CompetitorMention[];
  searchQueries?: ObservedSearchQuery[];
  /** 1-based place of the brand among the brands the answer names (00038); null when not named. */
  mentionPosition?: number | null;
  createdAt: string;
}

export interface CompetitorMention {
  competitor_id: string;
  name: string;
  domain: string;
  mention_count: number;
  citation_count: number;
  visibility_score: number;
  /** 1-based place among the brands the answer names (00038); null when not named or not computed. */
  mention_position?: number | null;
}

export interface Competitor {
  id: string;
  brandId: string;
  name: string;
  domain: string;
  /**
   * What kind of competitor it is (00542): a generic type's key ('direct',
   * 'marketplace', 'publisher', 'other') or the brand's own label; null for
   * none. competitorTypeLabel (lib/competitor-types) says how it reads.
   */
  type: string | null;
}

export interface PromptVolume {
  id: string;
  promptId: string;
  promptText: string;
  promptCategory: string;
  intent: string;
  /** Every keyword: the prompt's own first, then the broader ones that feed it. */
  keywords: string[];
  /**
   * The prompt's own keywords, made of its words, which its Demand bars
   * count (00626); null: an analysis from before, whose keywords aren't told
   * apart.
   */
  promptKeywords?: string[] | null;
  /** Each keyword's monthly Google volume, under the provider's spelling. */
  googleVolumes: Record<string, number>;
  /**
   * The prompt's monthly Google volume: the median of its keywords that have
   * one (00154). Named before the median replaced their sum.
   */
  totalGoogleVolume: number;
  aiVolumeMultiplier: number;
  /** totalGoogleVolume × aiVolumeMultiplier, rounded. */
  estAiVolume: number;
  competitionIndex: number | null;
  competition: 'LOW' | 'MEDIUM' | 'HIGH' | null;
  locationCode?: number;
  languageCode?: string;
  fetchedAt: string;
}

export type ContentOpportunityStatus =
  | 'new'
  | 'reviewed'
  | 'sent'
  | 'in_progress'
  | 'done'
  | 'dismissed'
  | 'archived';

export type ContentOpportunityImpact = 'high' | 'medium' | 'low';

export type ContentOpportunityType = 'owned' | 'earned';

export type ContentOpportunityDecision =
  | 'create'
  | 'optimize'
  | 'expand'
  | 'refresh'
  | 'consolidate'
  | 'defend';

export interface ContentOpportunitySourceData {
  promptText?: string;
  estAiVolume?: number;
  visibilityScore?: number;
  competitorGap?: number;
  intent?: string;
  keywords?: string[];
  competitorsCited?: string[];
  // Cluster opportunities (#857).
  clusterLabel?: string;
  topicName?: string | null;
  relatedTopics?: (string | null)[];
  prompts?: string[];
  topCompetitorVisibility?: number;
  queries?: {
    included: number;
    excluded: number;
    top: { query: string; timesSearched: number }[];
  };
  scoreComponents?: {
    demand: number;
    visibilityGap: number;
    competitorGap: number;
    intent: number;
  };
  windowDays?: number;
  /**
   * Its question's estimated AI volume when it was made. `estAiVolume` is
   * its prompts' sum, which the score's demand weighs. Internal: no page,
   * Chat or MCP read shows either (owner, 2026-12-14).
   */
  questionVolume?: number;
  targetPages?: OpportunityPage[];
  /** Closed by itself, once AI named the brand steadily (opportunity-steadiness.js). */
  settled?: { at: string };
  /**
   * The candidate pages the generator weighed (#2394), each with the model's
   * one-line reason; `chosen` on the ones the decision acts on. Absent on
   * rows made before it was recorded.
   */
  consideredPages?: ConsideredPage[];
  assets?: OpportunityAsset[];
  /** Action Center actions sent from this opportunity, by asset key ('all' for the whole). */
  actions?: Record<string, string>;
  /** Actions from before the opportunity was re-opened, or of one merged into it. */
  pastActions?: string[];
  /**
   * Duplicates folded into this opportunity instead of being created
   * (CONTENT-004): clusters whose prompt and fan-out baskets matched its own.
   */
  duplicatesMerged?: number;
  /**
   * What joined this opportunity because it answers the same question: a
   * cluster, a task or an opportunity merged into it, the latest last.
   */
  merged?: OpportunityMerge[];
  /** An opportunity merged into another one on the same question: that one. */
  mergedInto?: string;
  /** The opportunity this one is another angle on (CONTENT-006). */
  alternativeOf?: { id: string; title: string };
  /** Sent from an Action Center task (AC-004): the action, and what the task says. */
  fromAction?: {
    actionId: string;
    actionNo: number | null;
    /** Its number in its brand (00534) when sent; the code reads it (actionCode). */
    brandNo?: number | null;
    taskId: string;
    task?: {
      /** The exact page, and the change to make there (AC-010). */
      url?: string;
      change?: { before: string | null; after: string } | null;
      where?: string;
      why?: string;
      how?: string[];
      doneWhen?: string;
      effort?: string;
      role?: string;
    };
  };
  /** Why it was dismissed, when the user said (CONTENT-006). */
  dismissReason?: 'not_relevant' | 'wrong_angle';
  /**
   * Written in the brand's first week from demand alone, ranked on it
   * (Preview, opportunity-preview.js): the answer days it had, of `need`.
   */
  preview?: {
    answerDays: number;
    need: number;
    components?: { demand: number; earlyCitations: number; intent: number };
    suggestions?: number;
  };
  /** A preview once its answers were in: when, and its place before and after. */
  firmed?: {
    at: string;
    answerDays: number;
    from?: number;
    to?: number;
    prompts?: number;
    seen?: number;
    competitor?: string;
  };
  /** Why a finished opportunity went back to New (#857, Phase 4). */
  reopened?: {
    at: string;
    reason: 'score_rose' | 'gain_lost';
    previousScore: number;
    score: number;
    visibilityAfter: number | null;
    visibility: number;
  };
}

export interface OpportunityMerge {
  at: string;
  source: 'system' | 'manual' | 'prompt' | 'action';
  clusterId?: string;
  question?: string | null;
  opportunityId?: string;
  title?: string;
  actionId?: string;
  actionNo?: number | null;
  brandNo?: number | null;
  taskId?: string;
}

export interface OpportunityPage {
  url: string;
  title: string | null;
  aiCitations: number;
  gaSessions: number;
  lastmod: string | null;
}

/** A candidate page an opportunity weighed, and why it was set aside (#2394). */
export interface ConsideredPage extends OpportunityPage {
  reason: string | null;
  chosen?: boolean;
}

/**
 * A page type of the brand's kind of site, an earned asset, or a type from
 * before opportunities followed the site; lib/content/asset-types.ts reads it.
 */
export type OpportunityAssetType = string;

export interface OpportunityAsset {
  key: string;
  type: OpportunityAssetType;
  channel: ContentOpportunityType;
  decision: ContentOpportunityDecision;
  title: string;
  pages: OpportunityPage[];
}

export interface OpportunityBasket {
  clusters: {
    id: string;
    label: string;
    need: string;
    topicName: string | null;
    prompts: { id: string; text: string }[];
  }[];
  queries: { query: string; timesSearched: number; included: boolean; reason: string }[];
}

export interface ContentBrief {
  suggestedTitle: string;
  contentType: string;
  targetWordCount: number;
  outline: { heading: string; keyPoints: string[] }[];
  targetKeywords: string[];
  competitorInsights: string;
  callToAction: string;
}

export type ContentOpportunitySource = 'system' | 'manual' | 'prompt' | 'action';

export interface ContentOpportunity {
  id: string;
  brandId: string;
  promptId?: string;
  clusterId?: string | null;
  decision?: ContentOpportunityDecision | null;
  title: string;
  description?: string;
  type: ContentOpportunityType;
  impact: ContentOpportunityImpact;
  opportunityScore: number;
  status: ContentOpportunityStatus;
  /** Where it came from: the nightly run, "+ New", or a prompt (CONTENT-003). */
  source?: ContentOpportunitySource;
  sourceData: ContentOpportunitySourceData;
  brief?: ContentBrief;
  webhookSentAt?: string;
  webhookResponse?: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
  /** Its prompts AI names the brand for only sometimes, while it is open. */
  unsteady?: OpportunityUnsteady;
  /** Work already started on prompts AI has named the brand for steadily since. */
  steady?: boolean;
}

/** How often AI names the brand on an opportunity's unsteady prompts, as shares. */
export interface OpportunityUnsteady {
  prompts: number;
  /** Over the last 7 days, and over all 30. */
  week: number;
  month: number;
  /** Each of the 30 days, oldest first; null for one without an answer. */
  days: (number | null)[];
}

export interface WebhookConfig {
  id: string;
  brandId: string;
  name: string;
  webhookUrl: string;
  webhookSecret?: string;
  events: string[];
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export type UserRole = 'admin' | 'manager' | 'analyst' | 'agency_partner';

export interface UserProfile {
  id: string;
  email: string;
  fullName?: string;
  avatarUrl?: string;
  role: UserRole;
  organizationId?: string;
}

export const INDUSTRIES = [
  'Technology',
  'E-commerce & Retail',
  'Finance & Banking',
  'Healthcare',
  'Travel & Hospitality',
  'Media & Entertainment',
  'Education',
  'Food & Beverage',
  'Automotive',
  'Fashion & Apparel',
  'Real Estate',
  'Consumer Goods',
  'B2B Software (SaaS)',
  'Telecommunications',
  'Other',
] as const;

export type Industry = (typeof INDUSTRIES)[number];
