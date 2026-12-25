/**
 * Plan definitions — must stay in sync with frontend (aeo/src/config/plans.ts).
 * Self-hosted instances bypass all limits (IS_CLOUD !== "true").
 */

export const PLANS = {
  self_hosted: {
    id: 'self_hosted',
    name: 'Self-Hosted',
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
        // Ads (ADS-01), reading: Growth and above. No route reads it yet.
        'ads_read',
        // Answer exports (00633): every answer with its text, as a file. Growth and above.
        'answer_export',
        // Settings › Activity log (00602): the operator's own workspace.
        'audit_log',
        // Warehouse exports (00645): each brand's day in the operator's own bucket.
        'warehouse_export',
        // Weekly tracking (00659): a prompt can run once a week.
        'weekly_tracking',
        // Custom roles and teams (00670): the operator's own workspace.
        'custom_roles',
        // IP allowlist (00684): Enterprise and self-host (owner, 2026-12-23).
        'ip_allowlist',
        // Stream to your SIEM (00681): the operator's own workspace.
        'log_stream',
      ],
    },
  },
  starter: {
    id: 'starter',
    name: 'Starter',
    limits: {
      maxBrands: 1,
      maxPrompts: 50,
      maxPlatforms: 2,
      maxTeamMembers: -1,
      maxDomainsPerBrand: 3,
      maxVolumeAnalyses: 4,
      maxBriefGenerations: 10,
      // The workspace's one AI budget (Improve, the Content Editor's AI and
      // the Action Center's task writing), in tiers the billing cards show as
      // multiples of Starter's: $5 here (1x), Growth $25 (5x), Enterprise $50
      // or more, set per customer (2026-10-27); the free trial gets
      // TRIAL_AI_BUDGET_USD.
      improveMonthlyBudgetUsd: 5,
      // 0.1% of the $49 price, spent rating suggestions' relevance (VIS-011).
      relevanceMonthlyBudgetUsd: 0.049,
      maxOpportunitiesPerMonth: 10,
      maxFaqPagesPerMonth: 10,
      maxOpportunitiesPerRequest: 3,
      maxSiteAudits: 100,
      // AI bot report (AT-010, spec §6.3): verified bot rows stored a month.
      // Starter sees the report locked; Growth 2M, Enterprise 20M (adjustable
      // through plan_overrides); -1 = no cap.
      maxBotEventsPerMonth: 0,
      // Raw log records a month a Vercel drain or Logpush job may send
      // (AT-010, spec §6.3): Growth 20M, Enterprise 200M.
      maxBotRawRecordsPerMonth: 0,
      // Live catalog products a workspace's brands may have across their
      // sources (ECOM-019): Starter 5,000, Growth 50,000, Enterprise per
      // customer through plan_overrides; -1 = no cap. Products past it aren't
      // synced. Decided 2026-10-28.
      maxCatalogProducts: 5_000,
      maxCatalogFocus: 3,
      catalogRotationPerRefresh: 5,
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
        'ai_agent',
        'prompt_improve',
        // Alerts, the Pulse and the daily suggestion in a brand's Slack channel (#2139): every paid plan.
        'slack_notifications',
      ],
    },
  },
  growth: {
    id: 'growth',
    name: 'Growth',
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
      maxDailyOnDemand: 10,
      onDemandCooldownMinutes: 5,
      // API-model tracking (Claude) is not part of Growth — scraper engines
      // only. Enterprise can get it per customer via plan_overrides.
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
        // Answer exports (00633): every answer with its text, as a file. Growth and above.
        'answer_export',
        // Weekly tracking (00659): Growth and above (owner, 2026-12-23).
        'weekly_tracking',
      ],
    },
  },
  enterprise: {
    id: 'enterprise',
    name: 'Enterprise',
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
      maxDailyOnDemand: -1,
      onDemandCooldownMinutes: 0,
      // API-model tracking (Claude) is a per-customer opt-in on Enterprise:
      // default off; enable via
      // organizations.plan_overrides = { "allowedModels": ["claude-sonnet-5"] }.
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
        // Answer exports (00633): every answer with its text, as a file. Growth and above.
        'answer_export',
        // Settings › Activity log (00602): Enterprise only (owner, 2026-12-10).
        'audit_log',
        // Warehouse exports (00645): each brand's day in the customer's own
        // S3 or GCS bucket every morning. Enterprise only (owner, 2026-12-17).
        'warehouse_export',
        // Weekly tracking (00659): Growth and above (owner, 2026-12-23).
        'weekly_tracking',
        // Custom roles and teams (00670): Enterprise and the agency plans (owner, 2026-12-23).
        'custom_roles',
        // IP allowlist (00684): Enterprise and self-host (owner, 2026-12-23).
        'ip_allowlist',
        // Stream to your SIEM (00681, #3488): Enterprise only (owner, 2026-12-23).
        'log_stream',
      ],
    },
  },
};

/**
 * The free trial's AI budget, whatever the plan: the plan's own comes once
 * the subscription is paid. See applyTrialAiBudget. $2 since 2026-10-29
 * (was $1), when the Content Editor started writing with Claude Sonnet 5.5.
 */
export const TRIAL_AI_BUDGET_USD = 2;

/**
 * Days of the free trial a first subscription starts with, card or not: a
 * copy of web/src/lib/billing/trial.ts TRIAL_DAYS. While a subscription
 * trials, its period ends when the trial does (subscription_ends_at).
 */
export const TRIAL_DAYS = 7;

/**
 * The plans' list prices in dollars, for the e-mails that name them (the
 * trial's day-8 offer): a copy of web/src/config/plans.ts PLANS' `pricing`,
 * where Billing reads them. `annual` is a year paid up front. plan-prices
 * .test.js keeps the two in step.
 */
export const PLAN_PRICES = Object.freeze({
  starter: Object.freeze({ monthly: 49, annual: 470 }),
  growth: Object.freeze({ monthly: 249, annual: 2390 }),
});

/**
 * The first-month offer's discount on a monthly plan, in percent: a copy of
 * web/src/config/plans.ts FIRST_MONTH_OFFER.percentOff (the Stripe code
 * Billing applies by itself). plan-prices.test.js keeps the two in step.
 */
export const FIRST_MONTH_PERCENT_OFF = 50;

/**
 * The free trial without a card (00582; the web's config/plans.ts
 * NO_CARD_TRIAL holds the same numbers): until a card is added it tracks
 * these prompt locations and brands at most, without the features that act
 * outside the app (agents, the API and MCP). Owner, 2026-12-04.
 */
export const NO_CARD_TRIAL_LIMITS = {
  maxPrompts: 25,
  maxBrands: 1,
  withheldFeatures: ['ai_agent', 'api_access'],
  /** A trial started from Growth also tracks Google AI Overviews. */
  growthScrapers: ['chatgpt-web', 'gemini-web', 'google-aio'],
  /**
   * The one-time extension with a card (00655; owner, 2026-12-22): `days`
   * more, `maxPrompts` on the platforms of the plan chosen (`scrapers`).
   */
  extension: {
    days: 7,
    maxPrompts: 50,
    scrapers: {
      starter: ['chatgpt-web', 'gemini-web'],
      growth: ['chatgpt-web', 'gemini-web', 'google-aio', 'google-aimode', 'copilot-web'],
    },
  },
};

/**
 * The platforms a no-card trial tracks, by its row: the extended trial's
 * plan's, a Growth start's three, or null for the plan's own (Starter's).
 */
export function noCardTrialScrapers(org) {
  const growth = org?.no_card_trial_plan === 'growth';
  if (org?.no_card_trial_extended_at) {
    return NO_CARD_TRIAL_LIMITS.extension.scrapers[growth ? 'growth' : 'starter'];
  }
  return growth ? NO_CARD_TRIAL_LIMITS.growthScrapers : null;
}

/**
 * The plan while a free trial runs without a card (organizations
 * .trial_without_card, 00582): NO_CARD_TRIAL_LIMITS, never more than the
 * plan's own; started from Growth, it also tracks Google AI Overviews.
 * Extended with a card (no_card_trial_extended_at, 00655): 50 prompts on
 * the chosen plan's platforms. Any other organization keeps its plan.
 */
export function applyNoCardTrial(plan, org) {
  // The flag decides, set back to false only once the plan is paid for: a
  // trial without a card read active (a $0 invoice's event) is still one.
  const status = org?.subscription_status;
  if (org?.trial_without_card !== true || (status !== 'trialing' && status !== 'active')) {
    return plan;
  }
  const cap = (own, most) => (own === -1 ? most : Math.min(own, most));
  const extended = Boolean(org.no_card_trial_extended_at);
  const scrapers = noCardTrialScrapers(org);
  return {
    ...plan,
    noCardTrial: true,
    ...(extended ? { trialExtended: true } : {}),
    limits: {
      ...plan.limits,
      // Extended (00655): the extension's prompts, whatever the trial's own plan holds.
      maxPrompts: extended
        ? NO_CARD_TRIAL_LIMITS.extension.maxPrompts
        : cap(plan.limits.maxPrompts, NO_CARD_TRIAL_LIMITS.maxPrompts),
      maxBrands: cap(plan.limits.maxBrands, NO_CARD_TRIAL_LIMITS.maxBrands),
      features: plan.limits.features.filter(
        (f) => !NO_CARD_TRIAL_LIMITS.withheldFeatures.includes(f),
      ),
      ...(scrapers ? { allowedScrapers: scrapers, maxPlatforms: scrapers.length } : {}),
    },
  };
}

export function isCloud() {
  return process.env.IS_CLOUD === 'true';
}

/**
 * Whether an organization's Stripe subscription is in a state that grants
 * access to billed features. `trialing` counts — it's a paid plan in its
 * free-trial period. Everything else (incomplete, canceled, past_due,
 * unpaid) does NOT grant access.
 *
 * Self-hosted instances always return true since billing doesn't apply.
 */
export function isSubscriptionActive(status) {
  if (!isCloud()) return true;
  return status === 'active' || status === 'trialing';
}

/**
 * Whether an organization pays: an `active` subscription, not a free trial.
 * The weekly report e-mails (Weekly Pulse, AI traffic summary, Monday
 * summary) go to paying customers only (owner 2026-12-20). Self-hosted
 * instances always return true.
 */
export function isSubscriptionPaid(status) {
  if (!isCloud()) return true;
  return status === 'active';
}

export function getPlan(planId) {
  if (!isCloud()) return PLANS.self_hosted;
  return PLANS[planId] || PLANS.starter;
}

export function hasFeature(plan, feature) {
  return plan.limits.features.includes(feature);
}

export function isWithinLimit(plan, key, currentCount) {
  const limit = plan.limits[key];
  if (limit === -1) return true;
  return currentCount < limit;
}
