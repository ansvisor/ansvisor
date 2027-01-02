/**
 * What the demo brand covers. Every brand-scoped table (one with a
 * `brand_id` column, as the migrations leave it) is either built by a demo
 * module (its `tables`), skipped here with the reason, or pending here with
 * the PR that will build it. coverage.test.js reads the migrations and fails
 * on a table that is in none of these, so a new feature's table can't ship
 * without the demo saying what it shows for it.
 */

/** Tables a demo brand never has rows in, and why. */
export const SKIPPED = {
  cloro_pending_tasks: "Tracking's queue of scraper tasks: a demo brand is never tracked.",
  tracking_cell_misses:
    "Tracking's empty answer cells, kept for the same-day catch-up (00692): a demo brand is never tracked.",
  tracking_pauses:
    'When a prompt or the brand was paused (00844), written by triggers on both: nothing to build.',
  answer_exports:
    'Answer exports (00633): files a person asks for; a demo brand starts none (its writes are refused).',
  jobs: 'The tracking and content job queue: no job runs for a demo brand.',
  shopify_oauth_states:
    'A Shopify connection started in Settings (00697): the demo brand’s writes are refused, so it starts none.',
  shopify_product_faqs:
    'Product FAQ questions for a connected Shopify store (00701): the demo brand has no Shopify store, and its writes are refused.',
  brand_first_times:
    'First times in AI (00713): found in a real brand’s own data since it was added; a demo brand’s sample data is older than it, and the card isn’t shown there.',
  faq_pages:
    'Content › FAQs pages (00709): asked for by a person; the demo brand’s writes are refused.',
  faq_sets: 'Content › FAQs question sets (00709): the demo brand’s writes are refused.',
  faq_items: 'Content › FAQs questions (00709): the demo brand’s writes are refused.',
  content_draft_queue:
    'Content plan drafts waiting to be written (00763): asked for by a person; the demo brand’s writes are refused.',
  brand_bing_webmaster:
    "A brand's Bing Webmaster Tools key (00694): a person's own secret; the demo brand's writes are refused.",
  brand_pitches:
    'Pitch projects (00677): a row per pitch an agency started; the demo brand is never one.',
  keyword_imports:
    'Keyword imports (00666): files a person imports into Suggestions; a demo brand starts none (its writes are refused).',
  keyword_import_groups:
    "A keyword import's groups (00666): only an import makes them, and a demo brand has none.",
  keyword_import_rounds: "A brand's keyword import rounds a day (00666): a demo brand runs none.",
  keyword_uses:
    "The keywords a brand's own lists were written for (00758): a demo brand imports none.",
  prompt_fills:
    "The Playbook's prompt fill (00785): a person asks for it; the demo brand's writes are refused.",
  prompt_writing_usage:
    'Prompts AI wrote when a person asked (00765): a demo brand asks for none (its writes are refused).',
  mention_recounts:
    "Which counting a brand's stored mentions have (00757): the recount on start notes it, a demo brand's included.",
  sent_pulses: 'Pulse e-mails sent: nobody is mailed about a demo brand.',
  slack_posts:
    "Messages posted to a brand's Slack channel (00515): a demo brand never posts to Slack; its card shows sample data from the web's own list (web lib/demo/integrations.ts).",
  pulse_settings:
    'Pulse e-mail settings: a demo brand is never mailed; its settings show the defaults.',
  ai_traffic_digests: 'Weekly AI traffic e-mails sent: never for a demo brand.',
  ai_survey_answers:
    "Thank-you survey answers (00613) come only from a site's own visitors once the brand turns the survey on, which a demo brand never does: AI Traffic's survey card stays hidden without answers.",
  brand_thank_you_pages:
    "A brand's thank-you pages (00616), added by an Admin or a Manager, which is refused on a demo brand: its conversions are the sample journeys' own, and the Thank-you pages table starts empty.",
  suggestion_relevance_usage:
    'AI spend on suggestion relevance: nothing is spent for a demo brand.',
  suggestion_source_counts:
    "Find New Prompts' source counts (00743): kept the first time the menu asks for them.",
  visibility_lost_month_snapshots:
    "Lost's stored 30 days (00598), kept for brands past 1,000 prompts: a demo brand is smaller, so its tab reads the 30 days live.",
  prompt_summaries_30d:
    "Tracked Prompts' stored 30 days (00630), kept for brands past 1,000 prompts: a demo brand is smaller, so its table reads its answers live.",
  prompt_summaries_30d_brands:
    "When each brand's Tracked Prompts 30 days were stored (00630): never for a demo brand, which is smaller than 1,000 prompts and left out of the nightly sweep.",
  fast_rollups_ready:
    'The brands whose Topics and Perception reads use the summed rollups (00536), listed as a brand is added (00725) and, for older ones, by the backfill script (src/scripts/backfill-fast-rollups.js); both leave demo brands out: a demo brand is small, and reads the rollups it always has.',
  brand_number_counters:
    "Each brand's last action and signal number (00534), kept by the insert trigger as the demo's rows are written: nothing is built for it.",
  mentions_terms_packed_ready:
    'The brands whose live Perception read sums the packed terms (00540), listed as a brand is added (00725) and, for older ones, by the backfill script (src/scripts/backfill-perception-packed.js): never a demo brand, which reads the rollups it always has.',
  brand_filter_values:
    "The region and model filter options' counts (00544), kept by the triggers on prompt_results as the demo's answers are written: nothing is built for it, and a write of its own would make its counts wrong.",
  brand_filter_values_backfill:
    'Where each brand stands in the filter options backfill (00544): a demo brand made after 00544 is listed ready by the brands trigger, and one from before by the backfill script (src/scripts/backfill-filter-values.js); nothing is built for it.',
  webhook_configs: 'Outgoing webhooks: a demo brand never calls out.',
  webhook_deliveries:
    'Webhook sends (00682): a demo brand has no webhook and never calls out, so it has no history.',
  warehouse_export_files:
    "Each brand's day written to a workspace's bucket (00645): the sweep leaves demo brands out, so nothing is ever written for one.",
  notification_preferences:
    "A person's own e-mail choices (00554), made with their own clicks: nobody is mailed about a demo brand, and Settings › Notifications doesn't list it.",
  notification_sends:
    'Which notification e-mail went to whom (00556): written as an e-mail goes, and nobody is mailed about a demo brand.',
  brand_visibility_alerts:
    "A brand's Visibility score alert line (00607), set by an Admin or a Manager: nobody is mailed about a demo brand, and Settings › Notifications doesn't list it.",
  brand_change_alerts:
    'Sharp changes found by the hourly check (00691): it leaves demo brands out, so none is ever kept for one.',
  brand_change_alert_settings:
    "A brand's Change alert thresholds (00691), set by an Admin or a Manager: the hourly check leaves demo brands out, and demo writes are refused.",
  brand_youtube_channels:
    "A brand's own YouTube channel handles (00696), added by an Admin or a Manager: demo writes are refused, so the demo's cited videos all show as other channels'.",
  brand_youtube_videos:
    "YouTube videos an Admin or a Manager marked as the brand's own (00696): a mark is a person's click, refused on a demo brand.",
  brand_favorite_sites:
    "Sites an Admin or a Manager starred on the Outreach list (00772): a star is a person's click, refused on a demo brand.",
  brand_creators:
    "People and communities an Admin or a Manager follows on Influencers, with the contact's stage and note (00838): a person's clicks, refused on a demo brand.",
  brand_notes:
    "Notes an Admin or a Manager writes on the visibility trend (00800): a person's own words, refused on a demo brand, so it has none.",
  simulation_settings:
    'Customer simulation (00813), in development: set up by a person; the demo brand’s writes are refused.',
  simulation_prompts:
    'The prompts a customer simulation runs for (00813), in development: the demo brand has no simulation yet.',
  simulation_audiences:
    'A customer simulation’s needs and personas (00813), in development: the demo brand has none yet.',
  simulation_readings:
    'What a customer simulation read in answers (00813), in development: nothing is read for the demo brand yet.',
  simulation_runs:
    'A customer simulation’s refreshes (00813), in development: none runs for the demo brand yet.',
  simulation_predictions:
    'What a customer simulation predicted (00813), in development: none runs for the demo brand yet.',
  simulation_tries:
    "A customer simulation's saved what-if tries (00817), in development: saved by a person; the demo brand's writes are refused.",
  simulation_pages:
    'What the brand’s own pages say of the things customers look for (00824), looked up as a customer simulation runs: none runs for the demo brand yet.',
  simulation_usage:
    'How many prompts a workspace simulated (00823), counted per run: none runs for the demo brand yet.',
  simulation_agent_settings:
    'Which AI agent behaviours a brand has on (00836), in development: chosen by a person; the demo brand’s writes are refused.',
  simulation_agent_behaviours:
    'AI agent behaviours a person wrote (00836), in development: the demo brand’s writes are refused.',
  simulation_agent_tasks:
    'Prompts worded as tasks for an AI agent (00836), in development: none is worded for the demo brand yet.',
  simulation_agent_runs: 'AI agent runs (00836), in development: none runs for the demo brand yet.',
  simulation_agent_results:
    'What AI agent runs found (00836), in development: none runs for the demo brand yet.',
  simulation_agent_pages:
    'What pages said, as AI agent runs read them (00836), in development: none runs for the demo brand yet.',
  purchase_requests:
    "A person's own requests to buy more (00816), read by staff only and refused on a demo brand.",
  brand_moves:
    'Brands staff handed over to another account (00830): the demo brand is refused, so it is never one.',
  trash_items:
    'Trash (00797): prompts, topics and content deleted in the last 30 days; the demo brand’s own can’t be deleted, so it holds none.',
  prompt_table_views:
    "A person's saved Tracked Prompts columns (00363): the demo brand starts on the default ones.",
  saved_views:
    "Named views of a list's filters (00796), a person's own or shared by an Admin or a Manager: the demo brand starts with none.",
  sentiment_overrides:
    "A person's sentiment corrections on Mentions: the demo's answers carry their own.",
  merged_competitors:
    "A brand's merged competitors (00543): a merge is a person's own click, refused on a demo brand, whose competitors are the sample ones.",
  user_brand_state:
    "A person's own Today and menu state on a brand (00529): their visits, focus and hidden cards, made by their own clicks, never sample data; on the demo brand everyone starts with none.",
  integration_requests:
    "A person's own requests for integrations still to come (00571), made with their own clicks and refused on a demo brand, whose I want this opens the plan dialog.",

  // demo-site
  brand_cms_connections:
    "A CMS connection holds a Composio account's ids, which reach a real CMS account; the demo's Webflow shows as connected from the web's own list (web lib/demo/integrations.ts), and nothing is ever sent.",
  content_draft_deliveries:
    "Drafts sent to a webhook or a CMS: a demo brand never sends anything out (its drafts are the Content module's).",
  dashboards:
    'Custom dashboards (00665): saved views a person builds with their own clicks, refused on a demo brand, so it has none.',
  content_share_links:
    "A draft's client approval links (00606): made with an Admin's or a Manager's click, which is refused on a demo brand, so it has none and no client is ever sent a demo draft.",
  brand_catalog_focus:
    "A store's focus categories for catalog prompt suggestions (00635): the demo's sample catalog keeps the default turn order, and its writes are refused.",
  catalog_images:
    'Product images: the demo shows none, so no page of it ever loads an image from outside.',
  catalog_orders:
    'A demo brand has no connected merchant store; real orders and refund totals are private purchase history, not feed catalog sample data.',
  catalog_order_items:
    'The demo catalog is built from a public product feed and has no order history; order line items must not imply a merchant’s real purchases.',
  catalog_item_issues:
    "Merchant Center's item issues: the demo's catalog comes from a product feed, and Merchant Center shows as Soon in the demo.",
  hubspot_ai_contacts:
    "HubSpot's AI-sourced contacts (00520), read from a connected HubSpot account: the demo brand connects none, so AI Traffic's pipeline section says HubSpot isn't connected.",
  hubspot_ai_deals:
    "The deals of HubSpot's AI-sourced contacts (00520): the demo brand connects no HubSpot account, so it has none.",
  catalog_item_matches:
    "GA items matched to the catalog after a GA sync (00493): the demo's Analytics is sample data that is never synced, so nothing is matched.",
  topic_catalog_categories:
    "A person's topic ↔ category decisions (00494): the demo's links are the worked-out ones.",

  // demo-workflows
  action_candidates:
    "The nightly engine's queue of findings not yet raised as actions: no page reads it, and the engine never runs for a demo brand.",
  action_task_runs:
    "The audit trail of the agent's tool runs on a task: no page reads it, and no agent runs for a demo brand.",
  site_sitemap_reads:
    "Whether a brand's sitemap lists more pages than are kept (00733), written with them from the live site: a demo brand's sitemap is never read, so its page list has nothing left out to say.",
  site_sitemap_urls:
    "Every page address a brand's sitemap lists (00581), written when the page inventory refreshes from the live site: a demo brand's site_pages are built, and with no sitemap past them it keeps none.",
  signal_runs:
    "The nightly signal pass's run log (one row per tracking run it covered): no page reads it, and the pass never runs for a demo brand.",
  content_author_defaults:
    "A brand's default author points at one of the organization's own content_authors: the demo adds no people to the person's organization, so its drafts name no author.",
  chat_activity_log:
    "Chat's log of the changes it made (00402): Chat's precedence refuses every change on a demo brand, so none is logged.",
  ads_activity_log:
    "Ads' append-only log of changes (00530): every Ads change on a demo brand is refused, so none is logged, and a row could never be removed again.",
  workspace_activity_log:
    "The workspace's append-only log of its people's changes (00602): every change a person makes on a demo brand is refused (00381, the API's 402 demo_brand), so none is logged, and a row could never be removed again.",
  ads_decision_overrides:
    "A person's decision on an Ads prompt (00531): made with their click, and refused on a demo brand, whose decisions are the rule's.",
  ads_opportunity_snapshots:
    "Each Ads prompt's weekly decision (00531): never written for a demo brand, whose sample data doesn't change week to week.",
  ads_ad_drafts:
    "Ads' ad drafts (00532): written by a model call a person starts, which is refused on a demo brand, so it has none.",
  ads_accounts:
    "Ads Phase 1's ad accounts (00560): each reaches a real Google Ads or ChatGPT Ads account through a person's own sign-in or key, and connecting one is refused on a demo brand.",
  chat_access_requests:
    "A person's request to their Admins for a Chat change (00403): theirs, not sample data, and a demo brand's refusal offers no Ask your Admin.",
  chat_tool_cache:
    "A chat's reads kept for reuse within it (00410): the server's, from a person's own chat, never sample data.",
  chat_files:
    "Files Chat filed from a person's runs and saved answers (00411): made by their own Chat work, not sample data, and Chat's precedence refuses changes on a demo brand.",
  chat_agent_go_live_events:
    'What agents published or sent on their own (00443): no agent runs for a demo brand, and nothing is ever published or sent for one.',
  chat_agent_trigger_claims:
    "An agent's fire once per brand, When a brand is added (00482): the demo brand is made by the API server, not added by a person, and no trigger ever fires for it.",
  chat_agent_plans:
    "An AEO Operator run's daily plan (00545): made only when an Operator's schedule fires, and no agent runs for a demo brand, so it has none.",
  chat_notices:
    "A person's notes from the system (00446): one about a brand tells of an agent going live on its own, which never happens for a demo brand.",
  chat_why_analyses:
    "Why did it move analyses (00420): made in a person's own chat from their question, not sample data.",
  ship_events:
    "Changes that went live (00421): a demo brand never publishes, and Chat's precedence refuses Mark as shipped on it, so nothing is measured.",
  chat_suggestions: 'Daily suggestions sent (00422): CHAT-26 sends none for a demo brand.',
  chat_suggestion_feeds:
    "A person's daily suggestions switch for a brand (00422): off for a demo brand (CHAT-26 §6).",
  chat_schedules:
    "Chat's scheduled jobs (00457): a person's own, made with a click on a confirm card, and Chat's precedence refuses every change on a demo brand.",
  chat_memory_items:
    "What Chat remembers (00459): saved only with a person's click, never sample data, and Chat's precedence refuses saving on a demo brand.",
  gsc_shopping_page_stats:
    "Search Console's shopping results by page (00377): the sync that reads them never runs for a demo brand, and with the brand's gsc_shopping_synced_at left empty, Readiness shows that item as not read yet and leaves it out of the score.",
  gsc_daily_clicks:
    "Search Console's property clicks by day (00685): the sync that reads them never runs for a demo brand, so its Google clicks card reads the sample query rows (gsc_query_stats), as every brand did before its first sync with them.",
  gsc_hourly_clicks:
    "Search Console's clicks by hour (00685): never read for a demo brand, so its 24-hour Google clicks show the latest sample day.",
  gsc_gen_ai_daily:
    "Search Console's Generative AI report by day (00583): uploaded by hand from a CSV, and import_gsc_gen_ai refuses a demo brand's rows, so the demo brand shows the upload prompt.",
  gsc_gen_ai_pages:
    "Search Console's Generative AI report by page (00583): from the same hand upload, which a demo brand can't make.",
  gsc_gen_ai_imports:
    'The latest Generative AI report upload (00583): a demo brand never uploads, so it has none.',
  member_brands:
    "The brands shared with a Selected-brands person (00388): the organization's own people, set by its admins; everyone sees the demo brand without a row.",
  team_brands:
    "The brands a Selected-brands team gives its people (00670): the organization's own teams, set by its admins; everyone sees the demo brand without a row.",
  agent_conversations:
    "The old Agent chat's conversations (00009): with the new Chat on, the demo brand shows Chat's own sample chats (chat.js) and the old Agent chat page isn't shown.",
  brand_integrations:
    "The sign-in a brand uses per integration (00470): the demo builds none. Like every brand of the Account, the demo brand uses the Account's own Google connection when there is one (nothing is synced for it), and its Webflow shows as connected from the web's own list (web lib/demo/integrations.ts).",
};

const FOLLOW_UP =
  'demo follow-up (PR 7): a draft with product links, checked against the demo catalog';

/** Tables a later demo PR builds; listed so the gap stays visible until then. */
export const PENDING = {
  content_shopping_checks: FOLLOW_UP,

  cited_page_features:
    "demo follow-up (PR 7): what the pages a demo answer cites have (learning C1, 00369); never read for a demo brand, whose tasks don't run",
  competitor_page_events:
    "demo follow-up (PR 7): a demo competitor's pages over time (learning C3, 00376); the nightly read never runs for a demo brand",
  competitor_timeline_scans:
    "demo follow-up (PR 7): when a demo competitor's pages were last read (learning C3, 00376); the nightly read never runs for a demo brand",

  prompt_demand:
    "demo follow-up (PR 7): each demo prompt's demand level (PROMPT-014, 00370); the nightly read never runs for a demo brand",
};

const name = (raw) =>
  raw
    .replace(/"/g, '')
    .replace(/^public\./i, '')
    .toLowerCase();

/** The text of a parenthesized list starting at `open` (the index of its "("). */
function balanced(sql, open) {
  let depth = 0;
  for (let i = open; i < sql.length; i++) {
    if (sql[i] === '(') depth++;
    else if (sql[i] === ')' && --depth === 0) return sql.slice(open + 1, i);
  }
  return sql.slice(open + 1);
}

const BRAND_ID_COLUMN = /(^|[\s,(])"?brand_id"?\s+/i;

/**
 * The tables with a `brand_id` column once the given migrations have run,
 * in order: created with one, given one (`add column brand_id`), losing it,
 * renamed or dropped.
 *
 * @param {string[]} migrations - each migration's SQL, in order
 * @returns {Set<string>}
 */
export function brandScopedTables(migrations) {
  const tables = new Map();
  const statement =
    /create\s+table\s+(?:if\s+not\s+exists\s+)?([\w."]+)\s*\(|alter\s+table\s+(?:if\s+exists\s+)?(?:only\s+)?([\w."]+)\s+([^;]*);|drop\s+table\s+(?:if\s+exists\s+)?([\w.",\s]+?)\s*(?:cascade|restrict)?\s*;/gi;
  for (const migration of migrations) {
    const sql = migration.replace(/--[^\n]*/g, '').replace(/\/\*[\s\S]*?\*\//g, '');
    for (const m of sql.matchAll(statement)) {
      if (m[1]) {
        tables.set(name(m[1]), BRAND_ID_COLUMN.test(balanced(sql, m.index + m[0].length - 1)));
      } else if (m[2]) {
        const table = name(m[2]);
        const rename = m[3].match(/^rename\s+to\s+([\w."]+)/i);
        if (rename) {
          const had = tables.get(table);
          tables.delete(table);
          tables.set(name(rename[1]), had);
        } else if (/add\s+column\s+(?:if\s+not\s+exists\s+)?"?brand_id"?\s/i.test(m[3])) {
          tables.set(table, true);
        } else if (/drop\s+column\s+(?:if\s+exists\s+)?"?brand_id"?/i.test(m[3])) {
          tables.set(table, false);
        }
      } else if (m[4]) {
        for (const table of m[4].split(',')) tables.delete(name(table.trim()));
      }
    }
  }
  return new Set([...tables].filter(([, hasBrandId]) => hasBrandId).map(([table]) => table));
}
