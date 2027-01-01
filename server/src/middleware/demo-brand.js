import supabaseAdmin from '../config/supabase.js';
import { selectInChunks } from '../lib/chunked-in.js';
import logger from '../lib/logger.js';

/**
 * The demo brand is read-only (00380).
 *
 * A demo brand is an ordinary brand row in the organization, filled with
 * sample data by the server (lib/demo). People explore every page of it,
 * but nothing they ask of it may change that data or start a cost:
 * tracking, scraping, AI, audits, outside services, sends. So every
 * signed-in request that writes (any method but GET, HEAD and OPTIONS) and
 * names a demo brand is refused with 402 demo_brand, on the cloud and
 * self-hosted alike, whatever the plan: the web app opens the plan dialog
 * with the demo's offer.
 *
 * Every write route under /api is named here, route by route:
 *   - DEMO_GUARDED: where the request names its brand (the path, the body,
 *     the query, or a row of the brand's it acts on). The request is
 *     refused when that brand is a demo brand.
 *   - DEMO_OPEN: routes that name no brand (the organization's own, or
 *     onboarding's), or that stop work and never start any, or that answer
 *     a demo brand themselves; each with the reason.
 * demo-brand.test.js reads the route files and fails on a write route that
 * is in neither list, so a new one can't ship without saying which it is.
 * Reads and exports stay open.
 *
 * A row the request names that isn't found (or an id of the wrong shape) is
 * left to the route, which answers 400 or 404 itself.
 *
 * A brand Ansvisor staff stopped (brands.staff_stopped_at, 00624) is refused
 * on the same routes, with 403 brand_stopped: nothing new runs or changes for
 * it until staff start it again. Its data stays readable.
 */

const READ_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/** The answer to a write or a cost on a demo brand. */
export const DEMO_BRAND = {
  success: false,
  error: 'plan_limit',
  code: 'demo_brand',
  message:
    'This is the demo brand, with sample data to explore. Choose a plan to do this for your own brand.',
};

/** The answer to a write or a cost on a brand Ansvisor staff stopped (00624). */
export const BRAND_STOPPED = {
  success: false,
  error: 'brand_stopped',
  code: 'brand_stopped',
  message:
    'Ansvisor stopped this brand, so nothing new can run or change for it here. Its data ' +
    'stays readable. Contact Ansvisor to start it again.',
};

// ─── Where a request names its brand ────────────────────────────────────────

/** The brand's id itself: in the path (a `:name` of the route), the body or the query. */
const brandIn = (where, key = 'brandId') => ({ where, key });

/**
 * A row (or rows: an array of ids) of `table` whose brand the request acts
 * on, by its id in the path, the body or the query.
 */
const rowIn = (table, where, key = 'id') => ({ table, where, key });

/** How a row of a table without its own brand_id reaches its brand. */
const OWNERS = {
  // Prompts belong to a brand through their prompt set.
  prompts: { select: 'id, prompt_sets!inner(brand_id)', brand: (row) => row.prompt_sets?.brand_id },
  // Tasks belong to a brand through their action.
  action_tasks: { select: 'id, actions!inner(brand_id)', brand: (row) => row.actions?.brand_id },
};
const BRAND_COLUMN = { select: 'id, brand_id', brand: (row) => row.brand_id };

/** `METHOD /path` (Express's own path syntax, under /api) and where it names its brand. */
const guard = (route, ...sources) => ({ route, sources });

/** `METHOD /path` that names no demo brand to refuse, and why. */
const open = (route, why) => ({ route, why });

/**
 * The write routes refused on a demo brand: every one that changes a
 * brand's data or starts work for it.
 */
export const DEMO_GUARDED = [
  // Action Center (action-center.js).
  guard('POST /action-center/signals/:id/rescore', rowIn('signals', 'path')),
  guard('POST /action-center/actions/:id/tasks/regenerate', rowIn('actions', 'path')),
  guard('DELETE /action-center/actions/:id', rowIn('actions', 'path')),
  guard('POST /action-center/actions/:id/went-live', rowIn('actions', 'path')),
  guard('POST /action-center/tasks/:id/send', rowIn('action_tasks', 'path')),
  guard('POST /action-center/tasks/:id/check', rowIn('action_tasks', 'path')),
  guard('POST /action-center/pages', brandIn('body')),
  guard('POST /action-center/bot-errors', brandIn('body')),
  guard('POST /action-center/audits', brandIn('body')),
  guard('POST /action-center/products', brandIn('body')),
  guard('POST /action-center/content-drafts', brandIn('body')),
  guard('POST /action-center/actions', brandIn('body')),
  guard('POST /action-center/chat-actions', brandIn('body')),
  guard('POST /action-center/chat-actions/check', brandIn('body')),

  // Ads (ads.js): a person's decision on a prompt; the demo's are the rule's.
  guard(
    'PATCH /ads/opportunities/:promptId/decision',
    brandIn('body'),
    rowIn('prompts', 'path', 'promptId'),
  ),
  // The Earn card's Action Center action: the demo's actions are samples.
  guard(
    'POST /ads/opportunities/:promptId/earn',
    brandIn('body'),
    rowIn('prompts', 'path', 'promptId'),
  ),
  // The Pay card's ad drafts: a model call on the budget, for a sample brand.
  guard(
    'POST /ads/opportunities/:promptId/drafts',
    brandIn('body'),
    rowIn('prompts', 'path', 'promptId'),
  ),
  // Notify me on a later ad platform: logged, and the demo's log stays empty.
  guard('POST /ads/connections/notify', brandIn('body')),
  // Ads' early access, Contact us while Ads is off (routes/ads-early-access.js).
  guard('POST /ads/early-access', brandIn('body')),
  // A brand's ad accounts (Phase 1): a demo brand reads no real ad account.
  guard('POST /ads/accounts/chatgpt', brandIn('body')),
  guard('POST /ads/accounts/google', brandIn('body')),
  guard(
    'DELETE /ads/accounts/:accountId',
    brandIn('query'),
    rowIn('ads_accounts', 'path', 'accountId'),
  ),

  // Site Audit (audits.js).
  guard('POST /audits', brandIn('body')),
  guard('POST /audits/bulk', brandIn('body')),
  guard('PUT /audits/opportunities/prefs', brandIn('body')),
  guard('PUT /audits/pages/work-status', brandIn('body')),
  guard('PUT /audits/settings', brandIn('body')),
  guard('DELETE /audits/:id', rowIn('site_audits', 'path')),
  // Mark fixed on a Google eligibility check: re-reads the page and saves the group.
  guard('POST /audits/:id/google-eligibility/recheck', rowIn('site_audits', 'path')),

  // AI-bot log connections (bots.js): the demo's are samples; removing one
  // would revoke a secret that was never given out.
  guard('POST /bots/connections/:brandId', brandIn('path')),
  guard('DELETE /bots/connections/:brandId/:id', brandIn('path')),
  // An access log upload (#2170): the demo brand's AI bot report is sample data.
  guard('POST /bots/upload/:brandId', brandIn('path')),

  // Brand facts (brand-facts.js): reading the site again, approving a fact.
  guard('POST /brand-facts/fetch', brandIn('body')),
  guard('PATCH /brand-facts/:id', rowIn('brand_facts', 'path')),

  // ChatGPT Business Hub numbers (business-hub.js): the demo's are sample entries.
  guard('PUT /business-hub/:brandId/snapshots', brandIn('path')),
  guard('POST /business-hub/:brandId/snapshots/import', brandIn('path')),
  guard('DELETE /business-hub/snapshots/:id', rowIn('business_hub_snapshots', 'path')),

  // Brands (brands.js): reading the site's home page, and AI, for its kind,
  // and for the tracking snippet (a demo brand's site is a sample).
  guard('POST /brands/:id/detect-site-type', brandIn('path', 'id')),
  guard('POST /brands/:id/tracking-snippet/check', brandIn('path', 'id')),
  // Counting its answers again after a rename (00575): writes its answers.
  guard('POST /brands/:id/recount', brandIn('path', 'id')),

  // Product catalog (catalog.js): the demo's stores are samples, so neither
  // connecting, syncing nor removing one may reach a store.
  guard('POST /catalog/sources', brandIn('body')),
  guard('POST /catalog/shopify/start', brandIn('body')),
  guard('POST /catalog/shopify/claim', brandIn('body')),
  guard('PUT /catalog/sources/:id/credentials', rowIn('catalog_sources', 'path')),
  guard('DELETE /catalog/sources/:id', rowIn('catalog_sources', 'path')),
  guard('POST /catalog/sources/:id/sync', rowIn('catalog_sources', 'path')),
  guard('PUT /catalog/categories', brandIn('body')),
  guard('DELETE /catalog/categories', brandIn('query')),
  guard('PUT /catalog/topic-categories', brandIn('body')),
  guard('DELETE /catalog/topic-categories', brandIn('query')),
  guard('PUT /catalog/suggestion-focus', brandIn('body')),
  guard('POST /catalog/upload', brandIn('query')),
  // A Shopify store's product FAQ (shopify-faq.js, #3811): drafting costs AI,
  // and an approved question is written to the store.
  guard('POST /catalog/shopify/faq/draft', brandIn('body')),
  guard('POST /catalog/shopify/faq/publish', brandIn('body')),
  guard('PATCH /catalog/shopify/faq/:id', rowIn('shopify_product_faqs', 'path')),
  guard('DELETE /catalog/shopify/faq/:id', rowIn('shopify_product_faqs', 'path')),

  // The Content plan's drafts written in a queue (content-draft-queue.js, 00763).
  guard('POST /content-drafts/queue', brandIn('body')),
  guard('POST /content-drafts/queue/ready', brandIn('body')),
  guard('POST /content-drafts/queue/cancel', brandIn('body')),
  // FAQs for many pages (content-faqs.js, #3867): suggesting and writing cost
  // AI, and sending reaches a real site.
  guard('POST /content-faqs/pages', brandIn('body')),
  guard('POST /content-faqs/pages/list', brandIn('body')),
  guard('POST /content-faqs/pages/check', brandIn('body')),
  guard('POST /content-faqs/sets', brandIn('body')),
  guard('POST /content-faqs/sets/approve', brandIn('body')),
  guard('POST /content-faqs/sets/download', brandIn('body')),
  guard('POST /content-faqs/sets/send', brandIn('body')),
  guard('POST /content-faqs/sets/check', brandIn('body')),
  guard('PATCH /content-faqs/answers/:id', rowIn('faq_items', 'path')),
  guard('POST /content-faqs/answers/:id/write', rowIn('faq_items', 'path')),
  guard('POST /content-faqs/sets/:id/discard', brandIn('body')),
  guard('PATCH /content-faqs/questions/:id', rowIn('faq_items', 'path')),
  guard('POST /content-faqs/questions/:id/remove', rowIn('faq_items', 'path')),
  guard('POST /content-faqs/questions/:id/add', rowIn('faq_items', 'path')),
  guard('POST /content-faqs/questions/:id/pin', rowIn('faq_items', 'path')),

  // Webflow (cms.js): the demo's connection is a sample.
  guard('POST /cms/brands/:brandId/webflow', brandIn('path')),
  guard('PUT /cms/brands/:brandId/webflow', brandIn('path')),
  guard('DELETE /cms/brands/:brandId/webflow', brandIn('path')),

  // WordPress, Framer and Wix (cms-wordpress.js, cms-framer.js, cms-wix.js):
  // a connection would reach a real site.
  guard('POST /cms/brands/:brandId/wordpress', brandIn('path')),
  guard('DELETE /cms/brands/:brandId/wordpress', brandIn('path')),
  guard('POST /cms/brands/:brandId/framer', brandIn('path')),
  guard('PUT /cms/brands/:brandId/framer', brandIn('path')),
  guard('DELETE /cms/brands/:brandId/framer', brandIn('path')),
  guard('POST /cms/brands/:brandId/wix', brandIn('path')),
  guard('DELETE /cms/brands/:brandId/wix', brandIn('path')),
  // GitHub (cms-github.js, #3473): a connection would reach a real repository.
  guard('POST /cms/brands/:brandId/github', brandIn('path')),
  guard('PUT /cms/brands/:brandId/github', brandIn('path')),
  guard('DELETE /cms/brands/:brandId/github', brandIn('path')),
  // Ghost (cms-ghost.js, #2157): a connection would reach a real site.
  guard('POST /cms/brands/:brandId/ghost', brandIn('path')),
  guard('DELETE /cms/brands/:brandId/ghost', brandIn('path')),
  // Contentful (cms-contentful.js, #2158): a connection would reach a real space.
  guard('POST /cms/brands/:brandId/contentful', brandIn('path')),
  guard('PUT /cms/brands/:brandId/contentful', brandIn('path')),
  guard('DELETE /cms/brands/:brandId/contentful', brandIn('path')),
  // Strapi (cms-strapi.js, #2159): a connection would reach a real site.
  guard('POST /cms/brands/:brandId/strapi', brandIn('path')),
  guard('PUT /cms/brands/:brandId/strapi', brandIn('path')),
  guard('DELETE /cms/brands/:brandId/strapi', brandIn('path')),
  // Directus (cms-directus.js, #2163): a connection would reach a real project.
  guard('POST /cms/brands/:brandId/directus', brandIn('path')),
  guard('PUT /cms/brands/:brandId/directus', brandIn('path')),
  guard('DELETE /cms/brands/:brandId/directus', brandIn('path')),
  // Payload (cms-payload-cms.js, #2162): a connection would reach a real site.
  guard('POST /cms/brands/:brandId/payload-cms', brandIn('path')),
  guard('PUT /cms/brands/:brandId/payload-cms', brandIn('path')),
  guard('DELETE /cms/brands/:brandId/payload-cms', brandIn('path')),
  // Sanity (cms-sanity.js, #2160): a connection would reach a real project.
  guard('POST /cms/brands/:brandId/sanity', brandIn('path')),
  guard('PUT /cms/brands/:brandId/sanity', brandIn('path')),
  guard('DELETE /cms/brands/:brandId/sanity', brandIn('path')),
  // IndexNow (cms-indexnow.js, #2142): the demo brand's site isn't anyone's to announce.
  guard('POST /cms/brands/:brandId/indexnow', brandIn('path')),
  guard('POST /cms/brands/:brandId/indexnow/check', brandIn('path')),
  guard('DELETE /cms/brands/:brandId/indexnow', brandIn('path')),
  // Bing Webmaster Tools (cms-bing-webmaster.js, #2381): the same, with the brand's own key.
  guard('PUT /cms/brands/:brandId/bing-webmaster', brandIn('path')),
  guard('DELETE /cms/brands/:brandId/bing-webmaster', brandIn('path')),
  // HubSpot (hubspot.js, #2140): connecting, the account used, what Ansvisor may write, disconnecting.
  guard('PUT /hubspot/brands/:brandId/blog', brandIn('path')),
  guard('PUT /hubspot/brands/:brandId/pages-as', brandIn('path')),
  guard('POST /hubspot/brands/:brandId/connect', brandIn('path')),
  guard('POST /hubspot/brands/:brandId/activate', brandIn('path')),
  guard('POST /hubspot/brands/:brandId/use', brandIn('path')),
  guard('PUT /hubspot/brands/:brandId/settings', brandIn('path')),
  guard('POST /hubspot/brands/:brandId/setup', brandIn('path')),
  guard('POST /hubspot/brands/:brandId/sync', brandIn('path')),
  guard('DELETE /hubspot/brands/:brandId', brandIn('path')),

  // Content Editor (content-drafts.js): the draft's brand is in the body;
  // the draft itself is checked too.
  guard('POST /content-drafts/send', brandIn('body')),
  guard('POST /content-drafts/publish-cms', brandIn('body')),
  guard('POST /content-drafts/:draftId/publish', rowIn('content_drafts', 'path', 'draftId')),
  guard('POST /content-drafts/:draftId/take-down', rowIn('content_drafts', 'path', 'draftId')),
  guard('POST /content-drafts/webflow-status', brandIn('body')),
  guard('POST /content-drafts/wordpress-status', brandIn('body')),
  guard('POST /content-drafts/framer-status', brandIn('body')),
  guard('POST /content-drafts/wix-status', brandIn('body')),
  guard('POST /content-drafts/github-status', brandIn('body')),
  guard('POST /content-drafts/ghost-status', brandIn('body')),
  guard('POST /content-drafts/contentful-status', brandIn('body')),
  guard('POST /content-drafts/strapi-status', brandIn('body')),
  guard('POST /content-drafts/directus-status', brandIn('body')),
  guard('POST /content-drafts/payload-cms-status', brandIn('body')),
  guard('POST /content-drafts/sanity-status', brandIn('body')),
  guard('POST /content-drafts/hubspot-status', brandIn('body')),
  guard(
    'POST /content-drafts/:draftId/brief',
    brandIn('body'),
    rowIn('content_drafts', 'path', 'draftId'),
  ),
  guard(
    'POST /content-drafts/:draftId/shopping-path',
    brandIn('body'),
    rowIn('content_drafts', 'path', 'draftId'),
  ),
  guard(
    'POST /content-drafts/:draftId/suggestions',
    brandIn('body'),
    rowIn('content_drafts', 'path', 'draftId'),
  ),
  guard(
    'POST /content-drafts/:draftId/handoff',
    brandIn('body'),
    rowIn('content_drafts', 'path', 'draftId'),
  ),
  guard(
    'POST /content-drafts/:draftId/write',
    brandIn('body'),
    rowIn('content_drafts', 'path', 'draftId'),
  ),
  guard(
    'POST /content-drafts/:draftId/rewrite',
    brandIn('body'),
    rowIn('content_drafts', 'path', 'draftId'),
  ),

  // The editor's page checks (content-pages.js): pages read, AI asked.
  guard('POST /content-pages/import', brandIn('body')),
  guard('POST /content-pages/links', rowIn('content_drafts', 'body', 'draftId')),
  guard('POST /content-pages/source-classes', rowIn('content_drafts', 'body', 'draftId')),
  guard('POST /content-pages/claims', rowIn('content_drafts', 'body', 'draftId')),
  guard('POST /content-pages/page-read', rowIn('content_drafts', 'body', 'draftId')),

  // Content opportunities (content.js).
  guard('POST /content/generate', brandIn('body')),
  guard('POST /content/opportunities/generate', brandIn('body')),
  guard('POST /content/:id/alternative', rowIn('content_opportunities', 'path')),
  guard('POST /content/prompts/:promptId/suggest', rowIn('prompts', 'path', 'promptId')),
  guard('POST /content/bulk/status', rowIn('content_opportunities', 'body', 'ids')),
  guard('POST /content/bulk/delete', rowIn('content_opportunities', 'body', 'ids')),
  guard('POST /content/bulk/send-webhook', rowIn('content_opportunities', 'body', 'ids')),
  guard('PATCH /content/:id/status', rowIn('content_opportunities', 'path')),
  guard('POST /content/:id/send-webhook', rowIn('content_opportunities', 'path')),
  guard('POST /content/webhook-test', brandIn('body')),
  guard(
    'POST /content/webhook-deliveries/:deliveryId/resend',
    rowIn('webhook_deliveries', 'path', 'deliveryId'),
  ),
  guard('POST /content/:id/brief', rowIn('content_opportunities', 'path')),
  guard('POST /content/:id/action', rowIn('content_opportunities', 'path')),

  // Search Console and Analytics (integrations.js): one brand's sync. Without
  // a brand, the organization's sync, which skips demo brands itself.
  guard('POST /integrations/google-search-console/sync', brandIn('body')),
  guard('POST /integrations/google-analytics/sync', brandIn('body')),
  // A brand's property pick (the route refuses the demo brand itself too).
  guard('PUT /integrations/google-search-console/brands/:brandId/property', brandIn('path')),
  guard('PUT /integrations/google-analytics/brands/:brandId/property', brandIn('path')),
  guard('POST /integrations/google-sheets/brands/:brandId/export', brandIn('path')),
  guard('POST /integrations/google-docs/brands/:brandId/doc', brandIn('path')),
  guard('POST /integrations/notion/brands/:brandId/page', brandIn('path')),
  // A brand's own Google sign-in (BRAND-ACCESS PR 15): the demo brand connects nothing.
  guard('POST /integrations/:provider/brands/:brandId/use', brandIn('path')),
  guard('POST /integrations/:provider/brands/:brandId/connect', brandIn('path')),
  guard('POST /integrations/:provider/brands/:brandId/activate', brandIn('path')),
  guard('DELETE /integrations/:provider/brands/:brandId', brandIn('path')),
  // Keyword imports (keyword-imports.js, #3645): a demo brand imports nothing.
  guard('POST /keyword-imports', brandIn('body')),
  guard('POST /keyword-imports/remove', brandIn('body')),
  guard('PUT /keyword-imports/:id/chunks/:seq', rowIn('keyword_imports', 'path')),
  guard('POST /keyword-imports/:id/start', rowIn('keyword_imports', 'path')),
  guard('POST /keyword-imports/:id/next', rowIn('keyword_imports', 'path')),
  guard('POST /keyword-imports/:id/stop', rowIn('keyword_imports', 'path')),
  // The Playbook's prompt fill (prompt-fills.js): the demo brand writes none.
  guard('POST /prompt-fills/:brandId', brandIn('path')),
  guard('POST /prompt-fills/:brandId/reviewed', brandIn('path')),
  // Customer simulation (simulations.js): a run reads answers with a model.
  guard('POST /simulations/:brandId/runs', brandIn('path')),
  guard('PUT /simulations/:brandId/setup', brandIn('path')),
  guard('POST /simulations/:brandId/page', brandIn('path')),
  guard('POST /simulations/:brandId/page/prompts', brandIn('path')),
  guard('PUT /simulations/:brandId/reader', brandIn('path')),
  guard('PUT /simulations/:brandId/customers/:id', brandIn('path')),
  guard('DELETE /simulations/:brandId/customers/:id', brandIn('path')),
  guard('POST /simulations/:brandId/predictions/:id/tries', brandIn('path')),
  guard('DELETE /simulations/:brandId/tries/:id', brandIn('path')),
  // Its AI agents (simulation-agents.js): a task is worded and researched with a model.
  guard('POST /simulation-agents/:brandId/tasks', brandIn('path')),
  guard('POST /simulation-agents/:brandId/runs', brandIn('path')),
  guard('PUT /simulation-agents/:brandId/behaviours', brandIn('path')),
  guard('POST /simulation-agents/:brandId/behaviours', brandIn('path')),
  guard('DELETE /simulation-agents/:brandId/behaviours/:id', brandIn('path')),
  // Asking to buy more (purchase-requests.js): nothing is bought for the demo brand.
  guard('POST /purchase-requests', brandIn('body')),
  // A brand's Slack (slack.js, #2139): the demo brand connects nothing (the route refuses it too).
  guard('POST /slack/brands/:brandId/connect', brandIn('path')),
  guard('POST /slack/brands/:brandId/activate', brandIn('path')),
  guard('POST /slack/brands/:brandId/use', brandIn('path')),
  guard('PUT /slack/brands/:brandId', brandIn('path')),
  guard('POST /slack/brands/:brandId/test', brandIn('path')),
  guard('DELETE /slack/brands/:brandId', brandIn('path')),

  // Mentions (mentions.js).
  guard('POST /mentions/action', brandIn('body')),

  // Prompts (prompts.js).
  guard('POST /prompts/suggestions/:brandId/refresh', brandIn('path')),
  guard('POST /prompts/suggestions/:brandId/top-up', brandIn('path')),
  guard('POST /prompts/suggestions/:brandId/page', brandIn('path')),
  guard('POST /prompts/suggestions/:brandId/business-hub', brandIn('path')),
  guard('POST /prompts/suggestions/:brandId/keep', brandIn('path')),
  guard('POST /prompts/by-topic/:brandId', brandIn('path')),
  guard('POST /prompts/suggestions/:id/dismiss', rowIn('prompt_suggestions', 'path')),
  guard('POST /prompts/suggestions/:id/accept', rowIn('prompt_suggestions', 'path')),
  guard('POST /prompts/:promptId/improve', rowIn('prompts', 'path', 'promptId')),
  guard('POST /prompts/:promptId/improve/action', rowIn('prompts', 'path', 'promptId')),

  // Reports (reports.js): an AI summary.
  guard('POST /reports/summary', brandIn('body')),

  // Topics (topics.js).
  guard('POST /topics/suggestions/:brandId/refresh', brandIn('path')),
  guard('POST /topics/suggestions/:id/dismiss', rowIn('topic_suggestions', 'path')),
  guard('POST /topics/suggestions/:id/accept', rowIn('topic_suggestions', 'path')),
  guard('POST /topics/:id/gap-action', rowIn('topics', 'path')),
  guard('POST /topics/:id/opportunity-action', rowIn('topics', 'path')),

  // Tracking (tracking.js): "Run now" and the new prompts' first run.
  guard('POST /tracking/check', brandIn('body')),
  guard('POST /tracking/analyze-new', brandIn('body')),

  // Volumes (volumes.js): DataForSEO and the model.
  guard('POST /volumes/bootstrap', brandIn('body')),
];

/** The write routes left open on a demo brand, and why. */
export const DEMO_OPEN = [
  open(
    'POST /ai-text/translate',
    "AI-written text in the reader's language (LOC-010): reads rows the caller may see and keeps their translations, changing no sample data; each row and language is translated once.",
  ),
  open(
    'PATCH /ads/settings',
    "The organization's own Ads thresholds, changed by its Admins: names no brand, changes no sample data and costs nothing.",
  ),
  open(
    'POST /content-drafts/:draftId/audit-estimate',
    "Site Audit's estimate of a draft: its page checks are free and write nothing; its AI checks, which spend, refuse the demo brand in the route itself, so its sample drafts still get an estimate.",
  ),
  open(
    'DELETE /account/workspace',
    "The person's own workspace and account, deleted when they are its only person (account.js). Names no brand; the demo brand goes with the rest.",
  ),
  open(
    'POST /billing/cancel-feedback',
    "The organization's own: why its plan is cancelled. Names no brand.",
  ),
  open(
    'DELETE /brands/:id',
    'brands.js answers a demo brand itself (409 demo_brand): it is hidden, not deleted, and the web app shows that as information, not as the plan dialog.',
  ),
  open(
    'POST /chat-outbound/:id/send',
    'Sends an e-mail a scheduled job prepared for someone outside the workspace (W4-28). A demo brand has no scheduled jobs (Chat refuses every change on it), so none of its e-mails waits; the route checks the job and its brand itself.',
  ),
  open(
    'POST /chat-outbound/:id/cancel',
    'Cancels an e-mail a scheduled job prepared: it stops a send and never starts one.',
  ),
  open(
    'POST /competitors/suggest',
    "Onboarding's suggestions from a brand's name and site, before the brand exists. Names no brand; the plan check bounds them.",
  ),
  open(
    'POST /content-drafts/:draftId/stop',
    "Stops the Content Agent's run on a draft: it never starts one, and no run is ever under way on a demo brand.",
  ),
  open('POST /demo', 'Opens (creates or rebuilds) the demo brand itself.'),
  open('PATCH /demo', 'Hides or shows the demo brand itself.'),
  open(
    'POST /integrations/:provider/connect',
    "Connects the organization's own Google account. Names no brand.",
  ),
  open('DELETE /integrations/:provider', "Disconnects the organization's own Google account."),
  open(
    'POST /prompts/suggest',
    "Onboarding's prompt ideas from a brand's name, before the brand exists. Names no brand.",
  ),
  open(
    'POST /prompts/from-topics',
    "Onboarding's prompts for the chosen topics, before the brand exists. Names no brand.",
  ),
  open(
    'POST /prompts/fanout-intents',
    "Classifies fan-out queries into a cache shared by every brand. Names no brand; the demo's queries are the same for every organization, so they are classified once.",
  ),
  open(
    'POST /topics/suggest',
    "Onboarding's topics from a brand's name and site, before the brand exists. Names no brand.",
  ),
  open(
    'DELETE /tracking/job/:jobId',
    'Cancels a tracking job: it never starts one, and a demo brand has none (its jobs are cancelled when claimed).',
  ),
];

// ─── Matching a request ─────────────────────────────────────────────────────

/**
 * Express's path syntax as a regex: `:name` matches one segment, a trailing
 * slash is optional. Acting-user.js reads its read routes with it too.
 */
export function compileRoute(route) {
  const [method, path] = route.split(' ');
  const params = [];
  const pattern = path
    .split('/')
    .map((segment) => {
      if (!segment.startsWith(':')) return segment.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      params.push(segment.slice(1));
      return `(?<${segment.slice(1)}>[^/]+)`;
    })
    .join('/');
  // Express matches paths case-insensitively by default.
  return { method, regex: new RegExp(`^${pattern}/?$`, 'i'), params: params.length };
}

const COMPILED_GUARDED = DEMO_GUARDED.map((entry) => ({ ...entry, ...compileRoute(entry.route) }));
const COMPILED_OPEN = DEMO_OPEN.map((entry) => ({ ...entry, ...compileRoute(entry.route) }));

/**
 * The entry a request reaches, as Express would route it: of the routes its
 * method and path match, the one with the fewest `:params` (a fixed segment,
 * like /content/bulk/status, is defined before the `:id` it would also match).
 */
function routeOf(entries, { method, path }) {
  let best = null;
  for (const entry of entries) {
    if (entry.method !== method) continue;
    const match = entry.regex.exec(path);
    if (!match) continue;
    if (!best || entry.params < best.entry.params) best = { entry, match };
  }
  return best;
}

/** Which guarded or open route a write request reaches, or null for none. */
export function demoRouteFor(req) {
  const guarded = routeOf(COMPILED_GUARDED, req);
  const opened = routeOf(COMPILED_OPEN, req);
  if (guarded && (!opened || guarded.entry.params <= opened.entry.params)) {
    return { guarded: true, entry: guarded.entry, match: guarded.match };
  }
  if (opened) return { guarded: false, entry: opened.entry, match: opened.match };
  return null;
}

// ─── Which brands are demo brands ───────────────────────────────────────────

/**
 * A uuid as Postgres reads one: 32 hex digits, upper or lower case, in
 * braces or not, with or without its hyphens. The demo's seeded ids aren't
 * RFC 4122 versions, so any digits go.
 */
const UUID_INPUT = /^(\{)?([0-9a-f-]+)(\})?$/i;

/**
 * The id in its usual form (lowercase, 8-4-4-4-12), or null when it isn't
 * one: a route passes the others to Postgres, which reads them as the same
 * row, so they are checked the same.
 */
function guidOf(value) {
  if (typeof value !== 'string') return null;
  const m = UUID_INPUT.exec(value);
  if (!m || Boolean(m[1]) !== Boolean(m[3])) return null;
  const hex = m[2].replace(/-/g, '').toLowerCase();
  if (!/^[0-9a-f]{32}$/.test(hex)) return null;
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/**
 * Ids a request may name at once (the bulk routes). A request naming more
 * is refused with 400: each one would be read here, and the route's own
 * read of them all at once wouldn't fit a request anyway.
 */
export const MAX_IDS = 500;

/** A request that names more than MAX_IDS ids. */
export class TooManyIds extends Error {}

/** A path param that isn't valid percent-encoding: Express refuses it with 400 too. */
export class BadPathParam extends Error {}

/** Brands remembered at most; the oldest goes first. */
export const MAX_CACHED_BRANDS = 10_000;

/**
 * Brand id → whether it is a demo brand. Kept for good: a brand never turns
 * into a demo brand or back (00380: only the server creates one, and people
 * can't change is_demo).
 */
const demoByBrand = new Map();

function remember(brandId, isDemo) {
  if (!demoByBrand.has(brandId) && demoByBrand.size >= MAX_CACHED_BRANDS) {
    demoByBrand.delete(demoByBrand.keys().next().value);
  }
  demoByBrand.set(brandId, isDemo);
}

/** The ids in `value` (one, or an array), in their usual form; others are left out. */
function guids(value) {
  return (Array.isArray(value) ? value : [value]).map(guidOf).filter(Boolean);
}

/** The ids a request names in one place: guids(), at most MAX_IDS of them. */
function requestGuids(value) {
  if (Array.isArray(value) && value.length > MAX_IDS) throw new TooManyIds();
  return guids(value);
}

/**
 * Whether any of `brandIds` is a demo brand. Throws when the brands can't be
 * read. The one check every demo guard goes through (this middleware, the
 * internal endpoints the MCP calls, a read that would otherwise fetch).
 *
 * @param {string|string[]} brandIds
 * @returns {Promise<boolean>}
 */
export async function isDemoBrand(brandIds) {
  const ids = [...new Set(guids(brandIds))];
  if (ids.some((id) => demoByBrand.get(id) === true)) return true;
  const unknown = ids.filter((id) => !demoByBrand.has(id));
  if (unknown.length === 0) return false;
  const { data, error } = await selectInChunks(unknown, (chunk) =>
    supabaseAdmin.from('brands').select('id, is_demo').in('id', chunk),
  );
  if (error) throw new Error(`brands read: ${error.message}`);
  for (const brand of data ?? []) remember(brand.id, Boolean(brand.is_demo));
  return (data ?? []).some((brand) => brand.is_demo);
}

/**
 * Whether any of `brandIds` is a brand Ansvisor staff stopped (00624). Read
 * every time, never remembered: staff start a brand again. Throws when the
 * brands can't be read.
 *
 * @param {string|string[]} brandIds
 * @returns {Promise<boolean>}
 */
export async function isStoppedBrand(brandIds) {
  const ids = [...new Set(guids(brandIds))];
  if (ids.length === 0) return false;
  const { data, error } = await selectInChunks(ids, (chunk) =>
    supabaseAdmin.from('brands').select('id').in('id', chunk).not('staff_stopped_at', 'is', null),
  );
  if (error) throw new Error(`brands read: ${error.message}`);
  return (data ?? []).length > 0;
}

/** The brands of the rows of `table` whose ids are `ids`. */
async function brandsOfRows(table, ids) {
  const owner = OWNERS[table] ?? BRAND_COLUMN;
  const { data, error } = await selectInChunks(ids, (chunk) =>
    supabaseAdmin.from(table).select(owner.select).in('id', chunk),
  );
  if (error) throw new Error(`${table} read: ${error.message}`);
  return (data ?? []).map(owner.brand).filter(Boolean);
}

/**
 * Whether any of the rows of `table` whose ids are `ids` belongs to a demo
 * brand: for a caller that names a row rather than a brand (the internal
 * endpoints the MCP calls). Rows that aren't found answer false.
 *
 * @param {string} table
 * @param {string|string[]} ids
 * @returns {Promise<boolean>}
 */
export async function isDemoBrandRow(table, ids) {
  const brands = await brandsOfRows(table, guids(ids));
  return brands.length > 0 && isDemoBrand(brands);
}

function valueAt(req, match, { where, key }) {
  if (where === 'path') {
    const raw = match.groups?.[key];
    if (raw === undefined) return raw;
    // Express hands the route its params decoded (%34a0… is 4a0…): read the
    // id the route will act on, not the raw text.
    try {
      return decodeURIComponent(raw);
    } catch {
      throw new BadPathParam();
    }
  }
  if (where === 'body') return req.body?.[key];
  return req.query?.[key];
}

/**
 * The brands a guarded request names, by its route's sources.
 *
 * @returns {Promise<string[]>}
 */
export async function brandsNamedBy(req, { entry, match }) {
  const brands = [];
  for (const source of entry.sources) {
    const ids = requestGuids(valueAt(req, match, source));
    if (ids.length === 0) continue;
    if (source.table) brands.push(...(await brandsOfRows(source.table, ids)));
    else brands.push(...ids);
  }
  return brands;
}

/**
 * Express middleware: refuses a signed-in person's writes on a demo brand
 * with 402 demo_brand, and on a brand Ansvisor staff stopped with 403
 * brand_stopped. Runs after decodeToken, before the plan's check, so the
 * answer is the same with a plan or without one.
 */
export async function refuseDemoBrandWrites(req, res, next) {
  if (READ_METHODS.has(req.method)) return next();
  const route = demoRouteFor(req);
  if (!route?.guarded) return next();
  try {
    const brands = await brandsNamedBy(req, route);
    if (brands.length > 0) {
      if (await isDemoBrand(brands)) return res.status(402).json(DEMO_BRAND);
      if (await isStoppedBrand(brands)) return res.status(403).json(BRAND_STOPPED);
    }
    return next();
  } catch (err) {
    if (err instanceof TooManyIds) {
      return res
        .status(400)
        .json({ success: false, error: 'invalid', message: `At most ${MAX_IDS} ids at once` });
    }
    if (err instanceof BadPathParam) {
      return res.status(400).json({ success: false, error: 'invalid', message: 'Invalid path' });
    }
    (req.log ?? logger).error({ err }, 'demo brand check failed');
    return res.status(500).json({ message: 'Internal Error' });
  }
}

// Test hook — what is refused depends on what is remembered.
export function clearDemoBrandCache() {
  demoByBrand.clear();
}
