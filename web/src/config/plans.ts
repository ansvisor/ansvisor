import type { ContractPlanId } from '@/lib/agency-plans';

export const FEATURES = [
  'basic_insights',
  'advanced_analytics',
  'prompt_suggestions',
  'topic_suggestions',
  'prompt_volumes',
  'daily_monitoring',
  'competitor_tracking',
  'content_optimization',
  'custom_reports',
  'api_access',
  'white_label',
  'sso_saml',
  // In-product AI agent — chat panel that calls the MCP read tools to
  // answer questions about the brand's AI search performance. Gated on
  // cloud by plan; self-host gets it unconditionally because the
  // underlying tool calls run against the user's own infrastructure.
  'ai_agent',
  // Shopping analytics — the Shopping dashboard page (cards from
  // ChatGPT Shopping / AI Mode, your products vs competitors,
  // merchant breakdown). Free / Starter get the headline KPI only;
  // Growth+ and self-host get the full set of tabs.
  'shopping_analytics',
  // Positions panel → Improve tab: AI-generated, platform-specific
  // suggestions to improve a prompt's position (PROMPT-003). Growth+.
  'prompt_improve',
  // Slack (#2139): alerts, the Pulse and the daily suggestion in a brand's
  // channel on every paid plan; approving an agent's step from Slack on
  // Growth and up.
  'slack_notifications',
  'slack_approvals',
  // CRM integrations, HubSpot first (#2140): AI-sourced contacts, deals and
  // revenue, and pages to the CRM's CMS. Growth and above (owner, 2026-11-09);
  // self-host gets it, with its own Composio keys.
  'crm_integrations',
  // Ads (ADS-01 §8, owner A2): reading it (opportunities, paid share of
  // voice, connections, reports) is Growth and above; Starter and the free
  // trial see what it adds, locked (DECISIONS J). Writing (building and
  // changing campaigns) comes later, on its own feature. Ads itself is in
  // development behind ADS_ENABLED (lib/ads/flag.ts).
  'ads_read',
  // Settings › Activity log (00602): who changed what, and when. Enterprise
  // (owner, 2026-12-10), and self-host as white label is; every plan's
  // changes are logged, only the page is gated.
  'audit_log',
  // Visibility › Export › All answers (00633, scale plan PR 9): every AI
  // answer of a range with its full text, written in the background and
  // e-mailed when ready. Growth and above (owner, 2026-12-15); self-host too.
  // Every plan keeps the quick CSV of the page.
  'answer_export',
  // Settings › Integrations › Data warehouse export (00645, scale plan PR 18):
  // each brand's day as files in the customer's own S3 or GCS bucket every
  // morning. Enterprise (owner, 2026-12-17), and self-host too; other plans
  // see the card locked, with Contact sales.
  'warehouse_export',
  // Weekly tracking (00659, #3639): a prompt can run once a week instead of
  // every day, counting a fifth of a prompt location (lib/weekly-tracking.ts).
  // Growth and Enterprise, agency plans included (owner, 2026-12-23), and
  // self-host; staff can give it to, or take it from, one account.
  'weekly_tracking',
  // Custom roles and teams (00670, #3649): a workspace's own roles built from
  // single permissions, and teams with their brands and AI usage share.
  // Enterprise, the agency plans (lib/agency-plans.ts adds it to their
  // Growth-based features) and self-host (owner, 2026-12-23).
  'custom_roles',
  // IP allowlist (00684, #3491): the workspace's dashboard, Public API and MCP
  // only from the addresses it lists. Enterprise and self-host (owner,
  // 2026-12-23). Turning it off stays open on every plan.
  'ip_allowlist',
  // Settings › Activity log › Stream to your SIEM (00681, #3488): the
  // activity and SCIM logs sent to Splunk, Datadog, Elastic or an HTTPS
  // endpoint as they are written. Enterprise (owner, 2026-12-23) and
  // self-host; other plans see the card locked, with Contact sales.
  'log_stream',
  // Sign people out after a period of inactivity (00678, #3486): an Admin's
  // choice in Settings › Team & access › Sign-in & security. Enterprise, the
  // agency plans and self-host (owner, 2026-12-23).
  'idle_sign_out',
] as const;

export type Feature = (typeof FEATURES)[number];

export type PlanId = 'self_hosted' | 'starter' | 'growth' | 'enterprise';

export interface PlanLimits {
  maxBrands: number;
  maxPrompts: number;
  maxPlatforms: number;
  maxTeamMembers: number;
  maxDomainsPerBrand: number;
  maxVolumeAnalyses: number;
  /**
   * Monthly content brief generations (AI brief per opportunity).
   * -1 = unlimited. Enterprise is -1 by default and set per customer via
   * organizations.plan_overrides.maxBriefGenerations in the DB.
   */
  maxBriefGenerations: number;
  /**
   * Monthly USD budget for AI usage: Improve-tab model calls (Positions
   * panel, PROMPT-003), the Content Editor's AI and the Action Center's task
   * writing. Starter $5, Growth $25, Enterprise $50 (or more, set per
   * customer), and $2 in the free trial (the server's rule); the billing cards
   * show them as multiples of Starter's. Enforced on the server from each
   * call's real token cost so it holds whichever model is configured.
   * -1 = unlimited (self-host).
   */
  improveMonthlyBudgetUsd: number;
  /**
   * Monthly USD budget for rating prompt suggestions' relevance (VIS-011),
   * the cost Insights Opportunities adds to a suggestion refresh: 0.1% of
   * the plan price, enforced on the server. -1 = unlimited (self-host).
   */
  relevanceMonthlyBudgetUsd: number;
  /**
   * New content opportunities per month (CONTENT-001), counted separately
   * from briefs. -1 = unlimited. Enterprise is -1 by default and set per
   * customer via organizations.plan_overrides.maxOpportunitiesPerMonth.
   */
  maxOpportunitiesPerMonth: number;
  /**
   * Pages a month whose FAQ answers Content › FAQs writes (#3867); a FAQ
   * generated again is one more. -1 = unlimited. A customer whose
   * organizations.plan_overrides sets no number of its own has as many as its
   * opportunities (withFaqPages).
   */
  maxFaqPagesPerMonth: number;
  /**
   * Opportunities one "+ New" request may ask for (CONTENT-003), always capped
   * by what is left of the month. Starter 3, Growth 5.
   */
  maxOpportunitiesPerRequest: number;
  /**
   * Monthly Site Audit runs. -1 = unlimited (self-hosted / enterprise).
   * Starter 100, Growth 500.
   */
  maxSiteAudits: number;
  /**
   * Verified AI-bot rows stored a month (AT-010, spec §6.3). 0 = the bot
   * report is locked (Starter), -1 = no cap. Growth 2M, Enterprise 20M,
   * adjustable per customer via organizations.plan_overrides.
   */
  maxBotEventsPerMonth: number;
  /**
   * Raw log records a month a Vercel drain or Cloudflare Logpush job may send
   * (AT-010, spec §6.3), before the server filters them. Growth 20M,
   * Enterprise 200M; 0 = locked, -1 = no cap.
   */
  maxBotRawRecordsPerMonth: number;
  /**
   * Live catalog products a workspace's brands may have across their sources
   * (ECOM-019). Starter 5,000, Growth 50,000, Enterprise set per customer
   * via organizations.plan_overrides; -1 = no cap. The API's catalog sync
   * stops adding products past it.
   */
  maxCatalogProducts: number;
  /**
   * Catalog categories a brand puts first for prompt suggestions (scale PR
   * 24, 00635): Starter 3, Growth 20, Enterprise 100; -1 = no cap (the API
   * keeps 200 at most). The API refuses more.
   */
  maxCatalogFocus: number;
  /** The brand's other catalog categories that take a turn each suggestion refresh. */
  catalogRotationPerRefresh: number;
  /**
   * GB of Files a workspace keeps (CHAT-06 item 26, STORAGE-COSTS.md):
   * Starter 5, Growth 25, Enterprise from the contract (1% of it at
   * $0.05 a GB: $499 → 99 GB), set per customer via
   * organizations.plan_overrides.maxStorageGb; storage packs add to it.
   * The free trial keeps TRIAL_STORAGE_GB whatever its plan. -1 = no cap
   * (self-host).
   */
  maxStorageGb: number;
  maxDailyOnDemand: number;
  onDemandCooldownMinutes: number;
  features: readonly Feature[];
  /** If set, only these scraper IDs are available. Undefined = all. */
  allowedScrapers?: readonly string[];
  /** If set, only these model IDs are available. Undefined = all, [] = none. */
  allowedModels?: readonly string[];
}

export interface PlanPricing {
  monthly: number;
  /**
   * A year paid up front, in dollars: twelve months less 20%, rounded to the
   * dollar. Must match the plan's annual Stripe price (STRIPE_*_ANNUAL_PRICE_ID).
   */
  annual?: number;
}

export interface Plan {
  id: PlanId;
  name: string;
  tagline: string;
  pricing: PlanPricing | null;
  limits: PlanLimits;
  highlighted?: boolean;
  /**
   * Tracking slots per platform (00564): the plan's own prompt locations on
   * each of its platforms plus the slots the workspace bought. Set on a
   * workspace's plan (plan-row.ts withSlots); absent: no per-platform limit.
   */
  slots?: Readonly<Record<string, number>>;
  /**
   * The free trial without a card (00582): set on a workspace's plan while it
   * runs, with NO_CARD_TRIAL's smaller limits (applyNoCardTrial).
   */
  noCardTrial?: boolean;
  /** That trial extended once with a card (00655): NO_CARD_TRIAL.extension's limits. */
  trialExtended?: boolean;
  /**
   * An agency contract plan (00618, lib/agency-plans.ts): set on a
   * workspace's Enterprise plan while its row names one. Its limits are
   * already the preset's (plan_overrides).
   */
  contractPlan?: ContractPlanId;
}

/** GB of Files a workspace keeps in its free trial, whatever its plan (STORAGE-COSTS.md). */
export const TRIAL_STORAGE_GB = 1;

/**
 * The free trial without a card (00582, lib/billing/no-card-trial.ts). It
 * starts on Starter, and until a card is added it tracks less: these prompt
 * locations and brands at most, without the features that act outside the
 * app (agents, the API and MCP). The card added gives the chosen plan's own.
 * Owner, 2026-12-04: 25 prompts on ChatGPT and Gemini, one brand.
 *
 * `enabled` turns it on for the plan step (NO_CARD_TRIAL=on|off overrides
 * it); `dailyCap` is the most no-card trials a day starts, the others then
 * start with a card (NO_CARD_TRIAL_DAILY_CAP overrides it). Changed by a
 * pull request, or by the env where it's set.
 */
export const NO_CARD_TRIAL = {
  enabled: true,
  dailyCap: 20,
  maxPrompts: 25,
  maxBrands: 1,
  withheldFeatures: ['ai_agent', 'api_access'] as readonly Feature[],
  /**
   * The engines a trial started from Growth tracks: Starter's two and Google
   * AI Overviews, a reason to try Growth (owner, 2026-12-04).
   */
  growthScrapers: ['chatgpt-web', 'gemini-web', 'google-aio'] as readonly string[],
  /**
   * The plan the trial that starts by itself after sign-up is of (the
   * onboarding's plan step); the public plan facts give its terms.
   */
  startPlan: 'growth' as 'starter' | 'growth',
  /**
   * The one-time extension (00655; owner, 2026-12-22): while the trial runs,
   * an admin adds a card once per workspace and the trial runs `days` more,
   * $0 today, tracking `maxPrompts` on the platforms of the plan chosen then
   * (`scrapers`). Agents and the API stay withheld. The plan is charged on
   * the card when the trial ends.
   */
  extension: {
    days: 7,
    maxPrompts: 50,
    scrapers: {
      starter: ['chatgpt-web', 'gemini-web'],
      growth: ['chatgpt-web', 'gemini-web', 'google-aio', 'google-aimode', 'copilot-web'],
    } as Readonly<Record<'starter' | 'growth', readonly string[]>>,
  },
} as const;

/**
 * The platforms a no-card trial tracks, by its row: the extended trial's
 * plan's (NO_CARD_TRIAL.extension), a Growth start's three, or null for the
 * plan's own (Starter's).
 */
export function noCardTrialScrapers(row: {
  no_card_trial_plan?: unknown;
  no_card_trial_extended_at?: unknown;
}): readonly string[] | null {
  const growth = row.no_card_trial_plan === 'growth';
  if (row.no_card_trial_extended_at) {
    return NO_CARD_TRIAL.extension.scrapers[growth ? 'growth' : 'starter'];
  }
  return growth ? NO_CARD_TRIAL.growthScrapers : null;
}

const isTrialOrActive = (status: unknown) => status === 'trialing' || status === 'active';

/**
 * The plan while a free trial runs without a card: NO_CARD_TRIAL's limits,
 * never more than the plan's own; started from Growth, it also tracks
 * Google AI Overviews. Extended with a card (00655): 50 prompts on the
 * chosen plan's platforms, agents and the API still withheld. Any other
 * workspace keeps its plan.
 */
export function applyNoCardTrial(
  plan: Plan,
  row: {
    subscription_status?: unknown;
    trial_without_card?: unknown;
    no_card_trial_plan?: unknown;
    no_card_trial_extended_at?: unknown;
  } | null,
): Plan {
  // The flag decides, set back to false only once the plan is paid for: a
  // trial without a card read active (a $0 invoice's event) is still one.
  if (row?.trial_without_card !== true || !isTrialOrActive(row.subscription_status)) return plan;
  const cap = (own: number, most: number) => (own === -1 ? most : Math.min(own, most));
  const extended = Boolean(row.no_card_trial_extended_at);
  const scrapers = noCardTrialScrapers(row);
  return {
    ...plan,
    noCardTrial: true,
    ...(extended ? { trialExtended: true } : {}),
    limits: {
      ...plan.limits,
      // Extended: the extension's prompts, whatever the trial's own plan holds.
      maxPrompts: extended
        ? NO_CARD_TRIAL.extension.maxPrompts
        : cap(plan.limits.maxPrompts, NO_CARD_TRIAL.maxPrompts),
      maxBrands: cap(plan.limits.maxBrands, NO_CARD_TRIAL.maxBrands),
      features: plan.limits.features.filter((f) => !NO_CARD_TRIAL.withheldFeatures.includes(f)),
      ...(scrapers ? { allowedScrapers: scrapers, maxPlatforms: scrapers.length } : {}),
    },
  };
}

export const PLANS: Record<PlanId, Plan> = {
  self_hosted: {
    id: 'self_hosted',
    name: 'Self-Hosted',
    tagline: 'Full control on your own infrastructure',
    pricing: null,
    limits: {
      maxBrands: -1,
      maxPrompts: -1,
      maxPlatforms: 8,
      maxTeamMembers: -1,
      maxDomainsPerBrand: -1,
      maxVolumeAnalyses: -1,
      maxBriefGenerations: -1,
      improveMonthlyBudgetUsd: -1,
      relevanceMonthlyBudgetUsd: -1,
      maxOpportunitiesPerMonth: -1,
      maxFaqPagesPerMonth: -1,
      maxOpportunitiesPerRequest: 5,
      maxSiteAudits: -1,
      maxBotEventsPerMonth: -1,
      maxBotRawRecordsPerMonth: -1,
      maxCatalogProducts: -1,
      // Catalog prompt suggestions (scale PR 24, 00635): the categories a
      // brand puts first (-1 = no cap), and how many of the others take a
      // turn each refresh.
      maxCatalogFocus: -1,
      catalogRotationPerRefresh: 15,
      maxStorageGb: -1,
      maxDailyOnDemand: -1,
      onDemandCooldownMinutes: 0,
      features: [
        'basic_insights',
        'prompt_suggestions',
        'topic_suggestions',
        'prompt_volumes',
        'advanced_analytics',
        'daily_monitoring',
        'competitor_tracking',
        'content_optimization',
        'custom_reports',
        'api_access',
        'ai_agent',
        'shopping_analytics',
        'prompt_improve',
        'white_label',
        // Alerts, the Pulse and the daily suggestion in a brand's Slack channel (#2139): every paid plan.
        'slack_notifications',
        // Approving an agent's step from Slack (#2139): Growth and up.
        'slack_approvals',
        // HubSpot (#2140), with the server's own Composio keys.
        'crm_integrations',
        // Ads (ADS-01), reading: Growth and above.
        'ads_read',
        // Answer exports (00633): Growth and above (owner, 2026-12-15).
        'answer_export',
        // Settings › Activity log (00602): the operator's own workspace.
        'audit_log',
        // Warehouse exports (00645): the operator's own bucket.
        'warehouse_export',
        // Weekly tracking (00659): every plan of the operator's own.
        'weekly_tracking',
        // Custom roles and teams (00670): the operator's own workspace.
        'custom_roles',
        // IP allowlist (00684): Enterprise and self-host (owner, 2026-12-23).
        'ip_allowlist',
        // Stream to your SIEM (00681): the operator's own workspace.
        'log_stream',
        // Sign-out after inactivity (00678): the operator's own workspace.
        'idle_sign_out',
      ],
      // Self-host runs against the operator's own infrastructure / API
      // keys — no platform quota to enforce.
    },
  },
  starter: {
    id: 'starter',
    name: 'Starter',
    tagline: 'Track your brand across AI platforms',
    pricing: { monthly: 49, annual: 470 },
    limits: {
      maxBrands: 1,
      maxPrompts: 50,
      maxPlatforms: 2,
      maxTeamMembers: -1,
      maxDomainsPerBrand: 3,
      maxVolumeAnalyses: 4,
      maxBriefGenerations: 10,
      // The workspace's one AI budget, in tiers the billing cards show as
      // multiples of Starter's: $5 here (1x), Growth $25 (5x), Enterprise $50
      // or more, set per customer (2026-10-27); the server gives the free trial $2.
      improveMonthlyBudgetUsd: 5,
      // 0.1% of the $49 price, spent rating suggestions' relevance (VIS-011).
      relevanceMonthlyBudgetUsd: 0.049,
      maxOpportunitiesPerMonth: 10,
      maxFaqPagesPerMonth: 10,
      maxOpportunitiesPerRequest: 3,
      maxSiteAudits: 100,
      maxBotEventsPerMonth: 0,
      maxBotRawRecordsPerMonth: 0,
      maxCatalogProducts: 5_000,
      maxCatalogFocus: 3,
      catalogRotationPerRefresh: 5,
      maxStorageGb: 5,
      maxDailyOnDemand: 3,
      onDemandCooldownMinutes: 15,
      allowedScrapers: ['chatgpt-web', 'gemini-web'],
      allowedModels: [],
      features: [
        'basic_insights',
        'advanced_analytics',
        'prompt_suggestions',
        'topic_suggestions',
        'prompt_volumes',
        'daily_monitoring',
        'competitor_tracking',
        'content_optimization',
        'custom_reports',
        'api_access',
        // Cloud is BYOK across the board: the customer pastes their own
        // provider key in Settings › AI Providers and we just use it. Plan no
        // longer gates the feature — only "did you paste a key?" does.
        // Self-host gets the feature unconditionally via env.
        'ai_agent',
        // Improve, on Starter's AI budget (above).
        'prompt_improve',
        // Alerts, the Pulse and the daily suggestion in a brand's Slack channel (#2139): every paid plan.
        'slack_notifications',
      ],
    },
  },
  growth: {
    id: 'growth',
    name: 'Growth',
    tagline: 'For brands that need deep insights',
    pricing: { monthly: 249, annual: 2390 },
    highlighted: true,
    limits: {
      maxBrands: 4,
      maxPrompts: 250,
      // The engines Growth tracks: ChatGPT, Gemini, Google AI Overviews,
      // Google AI Mode and Microsoft Copilot (through Bing AI Mode since
      // Perplexity went, 2026-11-06). ChatGPT Shopping feeds Product
      // Visibility and isn't counted.
      maxPlatforms: 5,
      maxTeamMembers: -1,
      maxDomainsPerBrand: 10,
      maxVolumeAnalyses: 10,
      maxBriefGenerations: 50,
      // AI usage: 5x Starter's $5 (the billing card's "5x AI usage").
      improveMonthlyBudgetUsd: 25,
      // 0.1% of the $249 price, spent rating suggestions' relevance (VIS-011).
      relevanceMonthlyBudgetUsd: 0.249,
      maxOpportunitiesPerMonth: 50,
      maxFaqPagesPerMonth: 50,
      maxOpportunitiesPerRequest: 5,
      maxSiteAudits: 500,
      maxBotEventsPerMonth: 2_000_000,
      maxBotRawRecordsPerMonth: 20_000_000,
      maxCatalogProducts: 50_000,
      maxCatalogFocus: 20,
      catalogRotationPerRefresh: 10,
      maxStorageGb: 25,
      maxDailyOnDemand: 10,
      onDemandCooldownMinutes: 5,
      // API-model tracking (Claude) is not part of Growth — scraper engines
      // only. Enterprise can get it per customer via plan_overrides below.
      allowedModels: [],
      features: [
        'basic_insights',
        'prompt_suggestions',
        'topic_suggestions',
        'prompt_volumes',
        'advanced_analytics',
        'daily_monitoring',
        'competitor_tracking',
        'content_optimization',
        'custom_reports',
        'api_access',
        'white_label',
        'ai_agent',
        'shopping_analytics',
        'prompt_improve',
        // Alerts, the Pulse and the daily suggestion in a brand's Slack channel (#2139): every paid plan.
        'slack_notifications',
        // Approving an agent's step from Slack (#2139): Growth and up.
        'slack_approvals',
        // HubSpot (#2140): Growth and above (owner, 2026-11-09).
        'crm_integrations',
        // Ads (ADS-01), reading: Growth and above (owner A2, 2026-11-06).
        'ads_read',
        // Answer exports (00633): Growth and above (owner, 2026-12-15).
        'answer_export',
        // Weekly tracking (00659): Growth and above (owner, 2026-12-23).
        'weekly_tracking',
      ],
    },
  },
  enterprise: {
    id: 'enterprise',
    name: 'Enterprise',
    tagline: 'For agencies and large teams at scale',
    pricing: null,
    limits: {
      // From $1,999 a month: 1 brand and 3,000 prompt locations to start;
      // more per contract in plan_overrides. Workspaces on Enterprise before
      // this kept unlimited brands and prompts in their overrides (00548).
      maxBrands: 1,
      maxPrompts: 3000,
      // Growth's five engines plus Claude, set per contract.
      maxPlatforms: 6,
      maxTeamMembers: -1,
      maxDomainsPerBrand: -1,
      maxVolumeAnalyses: -1,
      // Per-customer: override via organizations.plan_overrides in the DB.
      maxBriefGenerations: -1,
      // AI usage: $50 at the least, twice Growth's $25. Over that, Ansvisor
      // sets a customer's own in plan_overrides.improveMonthlyBudgetUsd
      // (2026-10-27); the contract's value doesn't raise it.
      improveMonthlyBudgetUsd: 50,
      // 0.1% of the $1,999 floor, raised to 0.1% of contractMonthlyUsd; an
      // explicit plan_overrides.relevanceMonthlyBudgetUsd wins.
      relevanceMonthlyBudgetUsd: 1.999,
      maxOpportunitiesPerMonth: -1,
      maxFaqPagesPerMonth: -1,
      maxOpportunitiesPerRequest: 5,
      maxSiteAudits: -1,
      maxBotEventsPerMonth: 20_000_000,
      maxBotRawRecordsPerMonth: 200_000_000,
      maxCatalogProducts: -1,
      maxCatalogFocus: 100,
      catalogRotationPerRefresh: 15,
      maxStorageGb: 99,
      maxDailyOnDemand: -1,
      onDemandCooldownMinutes: 0,
      // API-model tracking (Claude) is a per-customer opt-in on Enterprise:
      // default off; enable by setting
      // organizations.plan_overrides = { "allowedModels": ["claude-sonnet-5"] }.
      // getOrgPlan / the server's applyPlanOverrides merge that over these
      // limits, so no code change is needed to switch a customer on.
      allowedModels: [],
      features: [
        'basic_insights',
        'prompt_suggestions',
        'topic_suggestions',
        'prompt_volumes',
        'advanced_analytics',
        'daily_monitoring',
        'competitor_tracking',
        'content_optimization',
        'custom_reports',
        'api_access',
        'white_label',
        'sso_saml',
        'ai_agent',
        'shopping_analytics',
        'prompt_improve',
        // Alerts, the Pulse and the daily suggestion in a brand's Slack channel (#2139): every paid plan.
        'slack_notifications',
        // Approving an agent's step from Slack (#2139): Growth and up.
        'slack_approvals',
        // HubSpot (#2140): Growth and above (owner, 2026-11-09).
        'crm_integrations',
        // Ads (ADS-01), reading: Growth and above (owner A2, 2026-11-06).
        'ads_read',
        // Answer exports (00633): Growth and above (owner, 2026-12-15).
        'answer_export',
        // Settings › Activity log (00602): Enterprise only (owner, 2026-12-10).
        'audit_log',
        // Warehouse exports (00645): Enterprise only (owner, 2026-12-17).
        'warehouse_export',
        // Weekly tracking (00659): Growth and above (owner, 2026-12-23).
        'weekly_tracking',
        // Custom roles and teams (00670): Enterprise and the agency plans (owner, 2026-12-23).
        'custom_roles',
        // IP allowlist (00684): Enterprise and self-host (owner, 2026-12-23).
        'ip_allowlist',
        // Stream to your SIEM (00681, #3488): Enterprise only (owner, 2026-12-23).
        'log_stream',
        // Sign-out after inactivity (00678): Enterprise and the agency plans (owner, 2026-12-23).
        'idle_sign_out',
      ],
      // Enterprise — no platform quota; usage governed by contract.
    },
  },
} as const;

export const PLAN_ORDER: PlanId[] = ['starter', 'growth', 'enterprise'];

export const SUBSCRIBABLE_PLANS: PlanId[] = ['starter', 'growth'];

/** Where a plan the app can't sell by itself (Enterprise, add-ons) is asked for. */
export const CONTACT_SALES_URL = 'https://www.ansvisor.com/contact-us';

/** What a custom (Enterprise) plan starts at a month, in dollars, as the pricing page has it. */
export const CUSTOM_PLAN_STARTING_PRICE = 1999;

/** The pricing page: every plan's features side by side. */
export const PRICING_URL = 'https://www.ansvisor.com/pricing';

/**
 * The first-month offer with "Buy now": a Stripe promotion code taking
 * `percentOff` off the first month of a monthly plan (no trial with it; a
 * year up front has its own discount). One setting, so it can end without a
 * code change: NEXT_PUBLIC_FIRST_MONTH_OFFER=off turns it off, and every
 * plan button and line goes back to the plain price. The code itself lives
 * in Stripe, where its coupon is ended too.
 */
export const FIRST_MONTH_OFFER = {
  code: 'SAVE50',
  percentOff: 50,
  period: 'monthly',
} as const;

/** Whether the first-month offer is on (NEXT_PUBLIC_FIRST_MONTH_OFFER isn't `off`). */
export function firstMonthOfferOn(): boolean {
  return process.env.NEXT_PUBLIC_FIRST_MONTH_OFFER !== 'off';
}

/**
 * Self-hosted instances bypass all limits.
 * Cloud is determined by NEXT_PUBLIC_IS_CLOUD env var.
 */
export function isCloud(): boolean {
  return process.env.NEXT_PUBLIC_IS_CLOUD === 'true';
}

/**
 * A stored plan as a known one. A new sign-up's organization holds `free`
 * (or nothing) until it picks a plan; the dashboard opens for it once it has
 * the demo brand, and reads limits as Starter's until then.
 */
export function toPlanId(value: string | null | undefined): PlanId {
  return value && value in PLANS ? (value as PlanId) : 'starter';
}

export function getPlan(planId: string | null | undefined): Plan {
  if (!isCloud()) return PLANS.self_hosted;
  return PLANS[(planId as PlanId) ?? 'starter'] ?? PLANS.starter;
}

/**
 * Whether a Stripe subscription_status entitles the org to its paid plan.
 * `trialing` counts — it's a paid plan inside its free-trial window — so it must
 * NOT be downgraded to starter limits. Mirrors the server's isSubscriptionActive
 * (server/src/config/plans.js); keep the two in sync.
 */
export function isSubscriptionActive(status: string | null | undefined): boolean {
  return status === 'active' || status === 'trialing';
}

export function hasFeature(plan: Plan, feature: Feature): boolean {
  return plan.limits.features.includes(feature);
}

export function isWithinLimit(
  plan: Plan,
  key: keyof Omit<PlanLimits, 'features' | 'allowedScrapers' | 'allowedModels'>,
  currentCount: number,
): boolean {
  const limit = plan.limits[key];
  if (limit === -1) return true;
  return currentCount < limit;
}

export function getMinimumPlanForFeature(feature: Feature): PlanId {
  for (const id of PLAN_ORDER) {
    if (PLANS[id].limits.features.includes(feature)) return id;
  }
  return 'enterprise';
}
