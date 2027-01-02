// @vitest-environment node
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { basename, join, relative } from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

/**
 * Every write the web app makes straight to Supabase checks the plan first,
 * read from the code: each server action in lib/actions that writes —
 * itself or through a helper in its file — calls assertWritable, and each
 * POST, PUT, PATCH or DELETE route under app/api checks the plan, unless it
 * is named below with why it stays open while the workspace is read-only.
 * A new write is gated, or named here, before it ships.
 *
 * A write is .insert/.update/.upsert/.delete on a .from() query, a storage
 * change (a signed upload address too), an auth change, or an RPC whose
 * database function isn't declared STABLE or IMMUTABLE (supabase/schema.sql).
 * A query or bucket kept in a name first (`const images = ….storage.from(…)`)
 * is followed to it.
 *
 * The check comes first: it is the first thing a gated action awaits. And a
 * setup action (assertWritable({ onboarding: true })) never runs one in its
 * file that checks without it — that check would refuse the organization
 * setup lets through.
 *
 * A gated action that takes a brand id hands it to its check
 * (assertWritable({ brandId })), which refuses the demo brand (00380): a
 * parameter named brandId, an object parameter whose type in its file has
 * one, or a brand's own id named below.
 */

const ACTIONS_DIR = join(__dirname, 'actions');
const API_DIR = join(__dirname, '../app/api');
const SCHEMA = join(__dirname, '../../../supabase/schema.sql');

/**
 * Server actions that write and stay open while read-only: file:function →
 * why. One that writes through the API (a fetch that posts, puts, patches or
 * deletes) is named here when the API keeps that route open too.
 */
const OPEN_ACTIONS: Record<string, string> = {
  // Settings › Organization › Export your data (00642): taking your data is a right
  // (owner, 2026-12-17), so a workspace whose plan ended may still export it.
  'account-exports.ts:startAccountExport':
    "an Admin's export of the workspace's own data (GDPR / KVKK portability), open on every plan and while read-only; one at a time, three in seven days",
  'account-exports.ts:cancelAccountExport':
    "an Admin cancels the workspace's own data export; nothing that runs or costs",
  'account-exports.ts:retryAccountExport':
    "an Admin starts the workspace's own data export again (portability), under the same one-at-a-time and weekly limits",
  'organization.ts:updateAccountName': "the person's own profile",
  // Settings › Team & access › Sign-in & security (00684): turning the IP allowlist
  // off is how a workspace undoes the rule, so it stays open while read-only.
  'ip-allowlist.ts:disableIpAllowlist':
    "an Admin turns off the workspace's own IP allowlist (a lock-out's undo), nothing that runs or costs",
  // Two-factor (00679, #3482): the person's own account security, open on every plan.
  'two-factor.ts:createRecoveryCodes':
    "the person's own two-factor recovery codes, nothing that runs or costs",
  'two-factor.ts:turnOffTwoFactor':
    'the person turns off their own two-factor, nothing that runs or costs',
  'two-factor.ts:redeemRecoveryCode':
    'the person signs in with one of their own recovery codes; a read-only workspace must still let them in',
  'ga4-events.ts:claimGa4Events':
    "the person's own record of an analytics event handed out (sign_up, trial_start), nothing that runs or costs",
  'organization.ts:updateAccountTimeZone':
    "the person's own profile: the time zone their own times are read in, nothing that costs",
  // Overview's first times in AI (00713, #3849): a read that keeps each date it finds, once.
  'first-times.ts:getFirstTimes':
    "a read: the database keeps the day of each first time it finds in the brand's own stored data; nothing that runs or costs",
  'menu-layout.ts:saveMenuLayout':
    "the person's own profile: how they arranged their own left menu (00779), nothing that costs",
  'kpi-pins.ts:saveKpiPins':
    "the person's own profile: the metric cards they keep in Visibility's row (00586), nothing that costs",
  'ui-language.ts:setUiLanguage':
    "the person's own profile: the language of their own screens (00549), nothing that costs",
  'translation-suggestions-review.ts:reviewTranslationSuggestion':
    "Ansvisor staff's own review queue (STAFF_EMAILS), never a customer's workspace; nothing that runs or costs",
  // The staff Accounts page (00618): Ansvisor staff set a workspace's plan from its
  // Stripe subscription, which is what a read-only workspace may need to come back.
  'staff-accounts.ts:assignContractPlan':
    "Ansvisor staff only (STAFF_EMAILS): links a workspace to its own Stripe subscription's contract plan; nothing that runs or costs",
  'staff-accounts.ts:changeContractPlan':
    'Ansvisor staff only (STAFF_EMAILS): moves a contract plan to the other preset of its Stripe subscription; nothing that runs or costs',
  'staff-accounts.ts:removeContractPlan':
    "Ansvisor staff only (STAFF_EMAILS): puts a workspace back on its Stripe subscription's standard plan; nothing that runs or costs",
  'staff-accounts.ts:setAgencyPlans':
    "Ansvisor staff only (STAFF_EMAILS): shows or hides the agency plans on a workspace's Billing (00621); nothing that runs or costs",
  // The staff Accounts page (00625): staff stop a whole account, or start it again.
  'staff-accounts.ts:stopAccount':
    'Ansvisor staff only (STAFF_EMAILS): makes a workspace read-only so nothing that costs runs for it; columns the client may not write',
  'staff-accounts.ts:startAccount':
    'Ansvisor staff only (STAFF_EMAILS): puts back the status a workspace staff stopped had; columns the client may not write',
  // The staff Accounts page (scale PR 8): a hand-made Enterprise contract's own limits.
  // The staff Accounts page (00639): a workspace's company sign-in (SAML SSO).
  'staff-sso.ts:saveSsoConnection':
    "Ansvisor staff only (STAFF_EMAILS): adds or changes a workspace's company sign-in in Supabase Auth and sso_connections; nothing that runs or costs",
  'staff-sso.ts:removeSsoConnection':
    "Ansvisor staff only (STAFF_EMAILS): removes a workspace's company sign-in; people keep their accounts; nothing that runs or costs",
  'staff-accounts.ts:setPlanPlatforms':
    "Ansvisor staff only (STAFF_EMAILS): sets a hand-made Enterprise contract's AI platforms in plan_overrides, a column the client may not write",
  'staff-accounts.ts:setPlanLimit':
    "Ansvisor staff only (STAFF_EMAILS): sets a hand-made Enterprise contract's own limits in plan_overrides, a column the client may not write; nothing that runs or costs",
  // The staff Sentiment page (00622): the API analyses again the answers saved
  // neutral while the sentiment analysis failed, across every workspace.
  'sentiment-repair.ts:startSentimentRepair':
    "Ansvisor staff only (STAFF_EMAILS): repairs answers the sentiment outage saved as neutral, in every workspace, never one customer's write",
  // The same page (00622): staff turn one brand's sentiment analysis off or on.
  'staff-brand-sentiment.ts:setBrandSentiment':
    'Ansvisor staff only (STAFF_EMAILS): turns a brand’s sentiment analysis off or on, a column the client may not write; nothing that runs or costs',
  // The staff Prompt data sets page (00740): Ansvisor's own prompt sets by industry.
  'staff-prompt-data-sets.ts:startPromptDataSet':
    "Ansvisor staff only (STAFF_EMAILS): writes an industry's prompt set from our own keyword list on our own keys, never a customer's workspace",
  'staff-prompt-data-sets.ts:publishPromptDataSet':
    "Ansvisor staff only (STAFF_EMAILS): publishes one of our own prompt sets, a table only the server reads; no customer's data",
  'staff-prompt-data-sets.ts:deletePromptDataSet':
    "Ansvisor staff only (STAFF_EMAILS): deletes one of our own prompt sets, a table only the server reads; no customer's data",
  // The staff account page (00631): staff turn a workspace's automatic jobs off or cap them.
  'staff-automation.ts:saveAutomationSettings':
    "Ansvisor staff only (STAFF_EMAILS): turns off or caps a workspace's automatic jobs, a column the client may not write; it only lowers what runs",
  // The staff Tracking health page (00632): the provider's balance after a top-up and the alert limits.
  'staff-tracking-health.ts:saveTrackingSettings':
    "Ansvisor staff only (STAFF_EMAILS): the scraping provider's balance and the staff alerts' limits, a table only the server reads; no customer's data, nothing that runs or costs",
  // The staff Requests page (00816): customers asking to buy more, and whom the e-mail goes to.
  'staff-purchase-requests.ts:setPurchaseRequestDone':
    "Ansvisor staff only (STAFF_EMAILS): marks a customer's request as dealt with, a table only the servers read; nothing that runs or costs",
  'staff-purchase-requests.ts:giveSimulationAccess':
    "Ansvisor staff only (STAFF_EMAILS): opens the simulation's trial for the workspace that asked, through the staff allowance, and e-mails who asked",
  'staff-purchase-requests.ts:setRequestRecipient':
    "Ansvisor staff only (STAFF_EMAILS): which of the team's own addresses a request is e-mailed to; no customer's data, nothing that runs or costs",
  // The staff account page (00638): staff allow a workspace's prompts more runs a day, or turn it off.
  'staff-daily-runs.ts:saveDailyRuns':
    "Ansvisor staff only (STAFF_EMAILS): how many runs a day a workspace's prompts may have, a column the client may not write; the customer's own prompts then count each run against their plan",
  // The staff account page (00659): staff give a workspace weekly tracking, or take it away.
  'staff-weekly-tracking.ts:saveWeeklyTracking':
    "Ansvisor staff only (STAFF_EMAILS): whether a workspace's prompts may run weekly, a column the client may not write; taking it away moves weekly prompts back to daily",
  // The staff account page (00765): staff set how many prompts AI writes for a workspace.
  'staff-prompt-writing.ts:savePromptWriting':
    'Ansvisor staff only (STAFF_EMAILS): the monthly allowance of prompts AI writes for a workspace, extra for the month, or writing off; a column the client may not write',
  'staff-simulation.ts:saveSimulationAllowance':
    'sets how many prompts a workspace may simulate a month, also a read-only one (00823)',
  // The staff account page (00831): staff set what an account set up by hand may do.
  'staff-account-access.ts:saveAccountAccess':
    "Ansvisor staff only (STAFF_EMAILS): makes a hand-made account read only, puts it on a trial's rights or opens it in full; columns the client may not write",
  // The staff account page (00832): staff set the plans a handed-over account may buy.
  'staff-plan-offer.ts:savePlanOffer':
    'Ansvisor staff only (STAFF_EMAILS): the plans and prices offered to a handed-over account; columns the client may not write, nothing that runs or costs',
  // A brand's page on the staff Accounts page (00624): staff stop a brand, or start it again.
  'staff-brand-stop.ts:setBrandStopped':
    'Ansvisor staff only (STAFF_EMAILS): stops a brand so nothing that costs runs for it, or starts it again; a column the client may not write',
  // The staff account page (00830): staff hand a brand over to a customer's account.
  'staff-brand-move.ts:moveBrand':
    'Ansvisor staff only (STAFF_EMAILS): moves a brand to another account, paused; nothing that runs or costs',
  'staff-brand-move.ts:inviteAccountAdmin':
    'Ansvisor staff only (STAFF_EMAILS): invites an admin to an account nobody runs or a brand was handed over to; nothing that runs or costs',
  // The staff account page (00837): staff take a person out of an account.
  'staff-members.ts:removeAccountMember':
    'Ansvisor staff only (STAFF_EMAILS): takes back a person’s access, never gives it; nothing that runs or costs',
  'staff-members.ts:cancelAccountInvitation':
    'Ansvisor staff only (STAFF_EMAILS): cancels an invitation nobody accepted; nothing that runs or costs',
  // The staff account page (00677): staff extend, end or delete a workspace's pitch project.
  'staff-pitch-projects.ts:extendPitchProject':
    'Ansvisor staff only (STAFF_EMAILS): gives a pitch project its one extension; columns the client may not write',
  'staff-pitch-projects.ts:endPitchProject':
    'Ansvisor staff only (STAFF_EMAILS): ends a pitch project now so nothing that costs runs for it; columns the client may not write',
  'staff-pitch-projects.ts:deletePitchProject':
    'Ansvisor staff only (STAFF_EMAILS): deletes a pitch project and everything under it; nothing that runs or costs',
  'chat-notices.ts:markChatNoticesRead':
    "the person's own record of seeing a notice (00441), nothing that runs or costs",
  'chat-notices.ts:closeChatNotice':
    "the person's own record of opening a notice about an agent (00446), nothing that runs or costs",
  'chat-prefs.ts:saveChatMenuOpen': "the person's own Chat layout, no cost",
  'chat-prefs.ts:saveChatRailOpen': "the person's own Chat layout, no cost",
  'chat-prefs.ts:saveChatGeneralSettings':
    "the person's own Chat settings, no cost; a run they start is checked by the engine",
  'chat-prefs.ts:saveUsageNoticePeriod':
    "the person's own record of a notice seen, nothing that costs",
  'team.ts:acceptInvitation': "the invited person's own account joins",
  'team.ts:revokeInvitation': 'takes back access, never gives it',
  'team.ts:removeMember': 'takes back access, never gives it',
  'teams.ts:deleteTeam': 'takes away the brands a team gave, never gives any',
  'scim.ts:revokeScimToken': 'stops the SCIM token, so the identity provider can change no one',
  'google-workspace.ts:disconnectGoogleWorkspace':
    'stops reading the Google directory, so nobody is added or removed from then on',
  'account.ts:deleteMyAccount':
    "deletes the person's own account and what they gave us: leaving needs no purchase",
  'getting-started.ts:markGettingStartedPageOpened': 'a trace of reading a page',
  'content-images.ts:prepareImageUpload':
    'checks the plan itself (isSubscriptionActive), to answer "plan" instead of throwing',
  'brand.ts:deleteBrand':
    'deleting a brand only removes what the person gave us (Ansvisor, 2026-10-27)',
  'prompt-table-views.ts:savePromptTableView':
    'a column layout: costs nothing, and read-only shows the data the same way',
  'prompt-table-views.ts:removePromptTableView':
    'a column layout: costs nothing, and read-only shows the data the same way',
  'saved-views.ts:createSavedView':
    'a name for a set of filters: costs nothing, and read-only shows the data the same way',
  'saved-views.ts:updateSavedView':
    'a name for a set of filters: costs nothing, and read-only shows the data the same way',
  'saved-views.ts:deleteSavedView':
    'a name for a set of filters: costs nothing, and read-only shows the data the same way',
  // A person's Today and menu state on a brand (00529): UI state, on the demo brand too.
  'user-brand-state.ts:markSeen':
    "the person's own record of opening a page (a menu dot clears), nothing that costs",
  'user-brand-state.ts:setFocus':
    "the person's own Today focus: which open actions they keep in view, nothing that costs",
  'user-brand-state.ts:hideCard':
    "the person's own hidden or snoozed Today cards, nothing that costs",
  'user-brand-state.ts:showCard':
    "the person's own hidden Today card shown again, nothing that costs",
  'user-brand-state.ts:markPageSeen':
    "the person's own record of opening an action or an Audit tab (a page dot clears), nothing that costs",
  'menu-access.ts:setMyWorkAreas':
    "the person's own profile: their work areas only narrow their own menu",
  'chat-uploads.ts:prepareChatUpload':
    'checks the plan itself (isSubscriptionActive), to answer read_only instead of throwing',
  'chat-uploads.ts:finishChatUpload':
    "marks the person's own file, already let up by prepareChatUpload, as arrived",
  'chat-uploads.ts:removeChatUpload': "takes the person's own draft file away, never adds one",
  'chat-prefs.ts:saveChatPanelSize':
    "the person's own Chat layout (panel size), nothing that costs",
  'chat-prefs.ts:saveHomeSeen': "the person's own record of leaving Chat Home, nothing that costs",
  'chat-prefs.ts:dismissAgentsForYou':
    "the person's own record of hiding Agents for you on Chat Home, nothing that costs",
  'chat-prefs.ts:saveChatFocus':
    "the person's own Chat focus: it only shapes suggestions, nothing that costs",
  'chat-prefs.ts:saveDefaultHome': "the person's own Chat Home view, nothing that costs",
  'chat-prefs.ts:dismissChatWelcome':
    "the person's own Not now on Chat Home's welcome card (00486), nothing that costs",
  // The product tour (00486): scripted turns in the person's own tour chat, no run. A
  // read-only workspace and the demo meet the product through it.
  'chat-tour.ts:showTourTopic':
    "adds the tour's scripted turn to the person's own tour chat: no model run, nothing that costs",
  'chat-tour.ts:endChatTour':
    "adds the tour's last scripted line and keeps the tour ended on the person: nothing that costs",
  'chat-prefs.ts:skipChatFocus': "the person's own Chat focus left empty, nothing that costs",
  'chat-prefs.ts:markFocusPrompted':
    "the person's own record of being asked their focus, nothing that costs",
  'chat-prefs.ts:saveOpenIn':
    "the person's own Open Ansvisor in (00572): where their sign-in opens, nothing that costs",
  'chat-prefs.ts:saveLastMode':
    "the person's own record of the mode they were in (00572), nothing that costs",
  'chat-range.ts:saveChatDateRange':
    "the person's own Chat date range (00528): it only sets the period a run reads, nothing that costs",
  // requestAccess writes through lib/chat/access-request-store.ts: asking an Admin
  // costs nothing, and a read-only workspace is one of the things to ask about.
  'chat-access-requests.ts:withdrawAccessRequest': 'takes back a request, never gives access',
  'chat-access-requests.ts:decideAccessRequest':
    "marks a request decided; it changes no one's access, and an approved memory line is checked against the plan by the memory store (read_only)",
  // Chat's settings (Admins): asAdmin() checks the plan itself (ctx.plan.writable,
  // as assertWritable) to answer read_only as a result instead of throwing.
  'chat-settings.ts:setToolPolicy': 'checks ctx.plan.writable itself, answering read_only',
  'chat-settings.ts:resetToolPolicies': 'checks ctx.plan.writable itself, answering read_only',
  'chat-settings.ts:setChatSwitch': 'checks ctx.plan.writable itself, answering read_only',
  'chat-settings.ts:setManagerExecute': 'checks ctx.plan.writable itself, answering read_only',
  'chat-settings.ts:setAutoGoLive': 'checks ctx.plan.writable itself, answering read_only',
  'chat-settings.ts:setModelProvider': 'checks ctx.plan.writable itself, answering read_only',
  'chat-settings.ts:setAgentWork': 'checks ctx.plan.writable itself, answering read_only',
  'chat-settings.ts:removeAutoChoice':
    "removes the person's own Don't ask again tick: takes an auto-approval back, never gives one",
  // An add-on pack (CHAT-18): only on an active, paid plan.
  'add-ons.ts:startAddOnPurchase':
    'checks the plan itself (subscription_status active), answering trial or no_plan',
  // Client approval (00606): a client answers a shared draft without signing in.
  'content-share-answer.ts:answerSharedDraft':
    "no one is signed in (a client's answer through a draft's share link): it checks the draft's workspace plan itself (subscriptionActiveFor), answering readOnly",
};

/** Actions that take a brand's own id under another name: file:function → the parameter. */
const BRAND_ID_PARAMS: Record<string, string> = {
  'brand.ts:updateBrand': 'id',
};

/** Write routes that stay open while read-only: path:METHOD → why. */
const OPEN_ROUTES: Record<string, string> = {
  'aeo/[...path]:POST': 'a proxy to the API, which answers 402 itself',
  'aeo/[...path]:PUT': 'a proxy to the API, which answers 402 itself',
  'aeo/[...path]:PATCH': 'a proxy to the API, which answers 402 itself',
  'aeo/[...path]:DELETE': 'a proxy to the API, which answers 402 itself',
  // Company sign-in (00639): the log-in page asks whether a domain has SSO.
  'auth/sso:POST': 'before sign-in, only reads whether a domain has company sign-in: no write',
  'agent/conversations/[id]:DELETE': 'deleting a conversation starts no cost',
  'keys:POST': 'a key costs nothing and only reads while read-only (2026-10-14 decision)',
  'keys/[id]:DELETE': 'revoking a key takes back access',
  // SCIM (#3483 part 6): authenticateScim('give') and scimPlanGives refuse
  // adding or turning someone back on while read-only; the rest takes access away.
  'scim/v2/Users:POST': 'adding someone is refused while read-only (authenticateScim give)',
  'scim/v2/Users/[id]:PUT':
    'turning someone back on is refused while read-only (scimPlanGives); the rest takes access away or renames',
  'scim/v2/Users/[id]:PATCH':
    'turning someone back on is refused while read-only (scimPlanGives); the rest takes access away or renames',
  'scim/v2/Users/[id]:DELETE': 'takes someone out of the workspace: access away, none given',
  // SCIM Groups (#3483 part 7): members get a mapped team and role.
  'scim/v2/Groups:POST': 'a group is refused while read-only (authenticateScim give)',
  'scim/v2/Groups/[id]:PUT': 'members are refused while read-only (authenticateScim give)',
  'scim/v2/Groups/[id]:PATCH': 'members are refused while read-only (authenticateScim give)',
  'scim/v2/Groups/[id]:DELETE': 'deleting a group takes its access away, gives none',
  'mcp:POST': 'its tools are gated one by one (gateWriteTools)',
  'mcp:DELETE': 'ends an MCP session',
  // MCP over OAuth (#2141): no person is signed in here, and no workspace is
  // known yet. The plan is checked at the consent page and on every MCP call.
  'oauth/register:POST': 'an app registers itself, before any workspace: no cost',
  'oauth/token:POST':
    'an app redeems a code or refreshes its tokens; the MCP calls check the plan (oauthMcpAccess)',
  'oauth/revoke:POST': 'an app ends its own connection: takes back access',
  'settings/ai-providers:DELETE': 'removing a key takes back access',
  // The free agent readiness page (#3833): no one is signed in, and no
  // workspace is known. Its own limits hold (readiness_claim, 00707).
  'public/agent-readiness:POST': 'a free check of a public site, before any account',
  'public/agent-readiness/compare:POST': 'the same check of two sites (#3848), before any account',
  // The demo MCP server (#3840): made-up sample data from a file, no one signed
  // in and no workspace. public-demo/mcp/safety.test.ts keeps the database out.
  'public/demo-mcp:POST':
    'reads only: the sample brand, from a file; no workspace, nothing written',
  'public/demo-mcp:DELETE': 'answers 405: the demo keeps no session to end',
  'stripe/add-card:POST': 'billing: starting the plan from a trial without a card',
  'stripe/agency:POST': 'billing: buying an agency plan',
  'stripe/checkout:POST': 'billing: choosing a plan',
  'stripe/offer:POST': 'billing: buying a plan staff offer a handed-over account',
  'stripe/portal:POST': 'billing: the payment method',
  'stripe/promo-code:POST': 'billing: checking a promo code',
  'stripe/subscription:PATCH': 'billing: changing the plan',
  'stripe/subscription:DELETE': 'billing: canceling the plan',
  'stripe/trial:POST': 'billing: starting the free trial without a card',
  'stripe/webhook:POST': "Stripe's own calls",
  // The activity log (#3891): a file taken out while read-only is logged too.
  'activity/transfers:POST':
    "a row in the workspace's own activity log for a file the browser saved: no cost",
  'action-center/read:POST': 'reads only',
  'content/read:POST': 'reads only',
  'traffic/read:POST': 'reads only',
  'visibility/read:POST': 'reads only',
  'prompts/read:POST': 'reads only (Tracked Prompts: the table and its volumes)',
  'menu-state:POST': 'reads only: what the menu’s dots compare',
  'prompts/tabs:POST': 'reads only (Suggestions and Topics)',
  'content/drafts/[id]/export-images:POST':
    "reads only: a draft's public images for its export, nothing stored or charged",
  // Settings › Connected apps (MCP over OAuth, #2141): Disconnect ends one of
  // the person's own connections.
  'oauth/connections/[id]:DELETE': 'disconnecting an app takes back access',
  // Chat's runs: the engine answers 402 with the server's body itself
  // (startChatRun, prepareResume), but for a request to the Admins.
  'chat/conversations:POST':
    'an empty chat of your own starts no cost; its first message is a run, which the engine refuses with 402',
  'chat/conversations/[id]:PATCH':
    'pinning, renaming, sharing or archiving your own chat starts no cost',
  'chat/conversations/[id]:DELETE':
    'deleting your own chat starts no cost, as the old Agent chats (#1613)',
  'chat/conversations/bulk:POST':
    'clearing your own chats, or undoing that, starts no cost, as Delete does for one',
  // Memory (W3-11): a person's own Me lines are their personal data (KVKK/GDPR).
  'chat/memory/[id]:DELETE':
    "deleting your own Me memory line stays open; the store answers 402 for a brand's or the workspace's",
  'chat/memory/[id]/restore:POST':
    'bringing back your own Me line you just deleted; the store answers 402 for the rest',
  'chat/memory/settings:PATCH':
    "turning your own Use memory off or on stays open; the store answers 402 for the workspace's switch",
  'chat/conversations/[id]/read:POST': 'marking your own chat read starts no cost',
  'chat/home-seen:POST': "the person's own record of leaving Chat Home starts no cost",
  'chat/whats-new/read:POST':
    "marking What's new read is the person's own record and starts no cost",
  'chat/conversations/[id]/restore:POST': 'undoing a delete starts no cost',
  'chat/runs:POST': 'the engine refuses a read-only workspace with the 402 body (startChatRun)',
  'chat/runs/[id]/approve:POST': 'the engine answers 402 (prepareResume), but for Ask your Admin',
  'chat/runs/[id]/skip:POST': 'saying no to a change starts no cost',
  'chat/runs/[id]/answer:POST': 'the engine answers 402 (prepareResume) while read-only',
  'chat/runs/[id]/stop:POST': 'stopping a run starts no cost',
  'chat/files/zip:POST': 'reads only: the picked files as one .zip, nothing kept',
  // The Content Editor's AI image options (W4-09): making them is gated (images:POST).
  'content/drafts/[id]/images/options:POST':
    'dropping unused AI image options stays open (cleanup, no cost); keeping one checks the plan (writeRefusal) before it moves',
  // The API server's cron and hooks (CHAT_INTERNAL_SECRET), never a person: the
  // triggers fire nothing in a read-only workspace, and the agent run driver
  // starts no run in one (readArmedOrgs, openAgentRun).
  'internal/chat/agents/tick:POST':
    "the server's cron; it starts no agent run in a read-only workspace",
  'internal/chat/agents/signals:POST':
    "the server's signal hook; it starts no agent run in a read-only workspace",
  'internal/chat/agents/events:POST':
    "the server's event hook (a page published); it starts no agent run in a read-only workspace",
  // The same cron after the agents': a read-only workspace's due job is kept as
  // Skipped, and runs nothing (fireDueJobs).
  'internal/chat/schedules/tick:POST':
    "the server's cron; it runs no scheduled job in a read-only workspace",
  // The API server's report card queue (CRON_SECRET): Ansvisor's own free report card, no workspace.
  'internal/report-card/pdf:POST':
    "draws a free report card's PDF for the API server; no workspace, nothing written",
  // The API server's daily suggestions job (CRON_SECRET): words an action for its Slack post (#2139).
  'internal/slack/suggestion:POST':
    "words an action for the API server's Slack post; reads only, nothing written",
  // The API server's Slack message for an agent run that waits (#2139): reads the card only.
  // Its Approve and Reject (internal/chat/slack/decide) check the plan.
  'internal/chat/slack/card:POST':
    "reads the card an agent run waits on for the API server's Slack message; nothing written",
  // The API server, after a run's stamp (CRON_SECRET): fills the Visibility result cache.
  'internal/visibility-prewarm:POST':
    "warms the Visibility cache with reads after the server's run stamp; no table written",
  // The API server, after counting a brand's answers again (CRON_SECRET): drops its cached results.
  'internal/visibility-invalidate:POST':
    "drops the brand's cached Visibility results after the server's recount; no table written",
};

/** What checks a route's plan before it writes. */
const ROUTE_GATES = new Set([
  'writeRefusal',
  'assertWritable',
  'subscriptionActiveFor',
  'assertSubscriptionActive',
  'authenticateMcpRequest',
]);

const WRITE_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
const DB_WRITES = new Set(['insert', 'update', 'upsert', 'delete']);
const STORAGE_WRITES = new Set([
  'upload',
  'update',
  'remove',
  'move',
  'copy',
  'createSignedUploadUrl',
]);

/** The database functions that only read: their last definition is STABLE or IMMUTABLE. */
function readOnlyFunctions(): Set<string> {
  const sql = readFileSync(SCHEMA, 'utf8');
  const volatility = new Map<string, boolean>();
  const create = /create\s+(?:or\s+replace\s+)?function\s+(?:"?public"?\.)?"?(\w+)"?\s*\(/gi;
  for (const match of sql.matchAll(create)) {
    const rest = sql.slice(match.index);
    const open = /\bas\s+(\$\w*\$)/i.exec(rest);
    if (!open) continue;
    const close = rest.indexOf(open[1], open.index + open[0].length);
    if (close < 0) continue;
    const end = rest.indexOf(';', close + open[1].length);
    const declared = rest.slice(0, open.index) + rest.slice(close, end < 0 ? undefined : end);
    volatility.set(match[1], /\b(stable|immutable)\b/i.test(declared));
  }
  return new Set([...volatility].filter(([, reads]) => reads).map(([name]) => name));
}

interface FunctionFacts {
  exported: boolean;
  writes: string[];
  /** Its fetches that change something through the API: `DELETE`, `POST`… */
  apiWrites: string[];
  gates: string[];
  /** It calls assertWritable() without `onboarding: true`. */
  strictGate: boolean;
  /** It calls assertWritable({ onboarding: true }). */
  onboardingGate: boolean;
  /** The brand id it takes: `brandId`, `input.brandId`… (null when it takes none). */
  brandParam: string | null;
  /** It hands a brand id to assertWritable ({ brandId }). */
  brandGate: boolean;
  /** What it awaits first, outside the functions inside it: the callee's name, else the text. */
  firstAwait: string | null;
  callees: string[];
}

/** What a file names with `const`/`let`, by name: `images` → `supabase.storage.from(…)`. */
type Bindings = Map<string, ts.Expression>;

function readBindings(source: ts.SourceFile): Bindings {
  const bound: Bindings = new Map();
  const visit = (n: ts.Node) => {
    if (ts.isVariableDeclaration(n) && ts.isIdentifier(n.name) && n.initializer) {
      bound.set(n.name.text, n.initializer);
    }
    ts.forEachChild(n, visit);
  };
  visit(source);
  return bound;
}

/**
 * The chain a call hangs off: `supabase.from('x').select()` → true for
 * `.from`. A name is followed to what it was given, and a one-line arrow
 * to what it returns: `const uploads = () => admin.from('x')`.
 */
function chainCalls(node: ts.Expression, name: string, bound: Bindings): boolean {
  let current: ts.Expression = node;
  const followed = new Set<string>();
  for (;;) {
    if (ts.isCallExpression(current)) {
      const callee = current.expression;
      if (ts.isPropertyAccessExpression(callee) && callee.name.text === name) return true;
      current = callee;
    } else if (ts.isPropertyAccessExpression(current)) {
      if (current.name.text === name) return true;
      current = current.expression;
    } else if (ts.isAwaitExpression(current) || ts.isParenthesizedExpression(current)) {
      current = current.expression;
    } else if (ts.isArrowFunction(current) && !ts.isBlock(current.body)) {
      current = current.body;
    } else if (ts.isIdentifier(current) && bound.has(current.text) && !followed.has(current.text)) {
      followed.add(current.text);
      current = bound.get(current.text)!;
    } else {
      return false;
    }
  }
}

/** The first await in a function's own body, in source order: not in the functions inside it. */
function firstAwaitIn(root: ts.Node): string | null {
  let found: string | null = null;
  const visit = (n: ts.Node) => {
    if (found !== null) return;
    if (n !== root && ts.isFunctionLike(n)) return;
    if (ts.isAwaitExpression(n)) {
      const awaited = n.expression;
      found =
        ts.isCallExpression(awaited) && ts.isIdentifier(awaited.expression)
          ? awaited.expression.text
          : awaited.getText().slice(0, 60);
      return;
    }
    ts.forEachChild(n, visit);
  };
  visit(root);
  return found;
}

/** The top-level functions of a file: what each writes, which gates it calls, and its callees there. */
function readFunctions(
  file: string,
  readRpcs: Set<string>,
  gateNames: Set<string>,
): Map<string, FunctionFacts> {
  const source = ts.createSourceFile(
    file,
    readFileSync(file, 'utf8'),
    ts.ScriptTarget.Latest,
    true,
  );
  const bound = readBindings(source);
  // The interfaces and type aliases in the file with a brandId member.
  const hasBrandId = (members: ts.NodeArray<ts.TypeElement>) =>
    members.some((m) => m.name?.getText(source) === 'brandId');
  const brandTypes = new Set<string>();
  for (const statement of source.statements) {
    if (ts.isInterfaceDeclaration(statement) && hasBrandId(statement.members)) {
      brandTypes.add(statement.name.text);
    } else if (
      ts.isTypeAliasDeclaration(statement) &&
      ts.isTypeLiteralNode(statement.type) &&
      hasBrandId(statement.type.members)
    ) {
      brandTypes.add(statement.name.text);
    }
  }
  /** The brand id a function's parameters carry, as its body names it. */
  const brandParamOf = (fn: ts.SignatureDeclaration): string | null => {
    for (const param of fn.parameters) {
      const { name, type } = param;
      if (ts.isIdentifier(name) && name.text === 'brandId') return 'brandId';
      if (
        ts.isObjectBindingPattern(name) &&
        name.elements.some((e) => e.name.getText(source) === 'brandId')
      ) {
        return 'brandId';
      }
      if (
        ts.isIdentifier(name) &&
        type &&
        ((ts.isTypeReferenceNode(type) && brandTypes.has(type.typeName.getText(source))) ||
          (ts.isTypeLiteralNode(type) && hasBrandId(type.members)))
      ) {
        return `${name.text}.brandId`;
      }
    }
    return null;
  };
  const bodies = new Map<string, { node: ts.Node; exported: boolean; brandParam: string | null }>();
  const isExported = (node: ts.Node) =>
    ts.canHaveModifiers(node) &&
    (ts.getModifiers(node) ?? []).some((m) => m.kind === ts.SyntaxKind.ExportKeyword);
  for (const statement of source.statements) {
    if (ts.isFunctionDeclaration(statement) && statement.name && statement.body) {
      const name = statement.name.text;
      bodies.set(name, {
        node: statement.body,
        exported: isExported(statement),
        brandParam: BRAND_ID_PARAMS[`${basename(file)}:${name}`] ?? brandParamOf(statement),
      });
    } else if (ts.isVariableStatement(statement)) {
      for (const declaration of statement.declarationList.declarations) {
        const init = declaration.initializer;
        if (init && (ts.isArrowFunction(init) || ts.isFunctionExpression(init))) {
          const name = declaration.name.getText(source);
          bodies.set(name, {
            node: init,
            exported: isExported(statement),
            brandParam: BRAND_ID_PARAMS[`${basename(file)}:${name}`] ?? brandParamOf(init),
          });
        }
      }
    }
  }

  const facts = new Map<string, FunctionFacts>();
  for (const [name, { node, exported, brandParam }] of bodies) {
    const fact: FunctionFacts = {
      exported,
      writes: [],
      apiWrites: [],
      gates: [],
      strictGate: false,
      onboardingGate: false,
      brandParam,
      brandGate: false,
      firstAwait: firstAwaitIn(node),
      callees: [],
    };
    const visit = (n: ts.Node) => {
      if (ts.isCallExpression(n)) {
        const callee = n.expression;
        if (ts.isPropertyAccessExpression(callee)) {
          const method = callee.name.text;
          const target = callee.expression;
          if (chainCalls(target, 'storage', bound) && STORAGE_WRITES.has(method)) {
            fact.writes.push(`storage.${method}`);
          } else if (DB_WRITES.has(method) && chainCalls(target, 'from', bound)) {
            fact.writes.push(method);
          } else if (method === 'rpc') {
            const arg = n.arguments[0];
            const fn = arg && ts.isStringLiteralLike(arg) ? arg.text : '?';
            if (!readRpcs.has(fn)) fact.writes.push(`rpc ${fn}`);
          } else if (
            method === 'updateUser' ||
            (chainCalls(target, 'admin', bound) &&
              chainCalls(target, 'auth', bound) &&
              !['listUsers', 'getUserById'].includes(method))
          ) {
            fact.writes.push(`auth.${method}`);
          }
        } else if (ts.isIdentifier(callee)) {
          const called = callee.text;
          const opensMcpWrites = n.arguments.some((a) => /gateWrites:\s*false/.test(a.getText()));
          if (gateNames.has(called) && !opensMcpWrites) fact.gates.push(called);
          if (called === 'assertWritable') {
            const onboarding = n.arguments.some((a) => /onboarding:\s*true/.test(a.getText()));
            if (onboarding) fact.onboardingGate = true;
            else fact.strictGate = true;
            // Its brand: `{ brandId }`, or `{ brandId: <the brand id it takes> }`.
            const arg = n.arguments[0];
            if (arg && ts.isObjectLiteralExpression(arg)) {
              for (const prop of arg.properties) {
                if (prop.name?.getText() !== 'brandId') continue;
                const value = ts.isShorthandPropertyAssignment(prop)
                  ? 'brandId'
                  : ts.isPropertyAssignment(prop)
                    ? prop.initializer.getText()
                    : null;
                if (value !== null && value === brandParam) fact.brandGate = true;
              }
            }
          }
          if (bodies.has(called)) fact.callees.push(called);
          if (
            called === 'fetch' &&
            n.arguments[1] &&
            ts.isObjectLiteralExpression(n.arguments[1])
          ) {
            for (const prop of n.arguments[1].properties) {
              if (
                ts.isPropertyAssignment(prop) &&
                prop.name.getText() === 'method' &&
                ts.isStringLiteralLike(prop.initializer) &&
                WRITE_METHODS.has(prop.initializer.text)
              ) {
                fact.apiWrites.push(prop.initializer.text);
              }
            }
          }
        }
      }
      ts.forEachChild(n, visit);
    };
    visit(node);
    facts.set(name, fact);
  }
  return facts;
}

/** What a function writes and which gates it calls, through the helpers in its file. */
function reach(facts: Map<string, FunctionFacts>, name: string) {
  const writes = new Set<string>();
  const apiWrites = new Set<string>();
  const gates = new Set<string>();
  const seen = new Set<string>();
  const walk = (current: string) => {
    if (seen.has(current)) return;
    seen.add(current);
    const fact = facts.get(current)!;
    fact.writes.forEach((w) => writes.add(w));
    fact.apiWrites.forEach((w) => apiWrites.add(w));
    fact.gates.forEach((g) => gates.add(g));
    fact.callees.forEach(walk);
  };
  walk(name);
  return { writes: [...writes], apiWrites: [...apiWrites], gated: gates.size > 0 };
}

function routeFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((entry) => {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) return routeFiles(path);
    return entry === 'route.ts' ? [path] : [];
  });
}

const readRpcs = readOnlyFunctions();

/** The server action files ('use server' in lib/actions), each with its functions. */
const actionFiles = readdirSync(ACTIONS_DIR)
  .filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts'))
  .filter((f) => /^['"]use server['"]/m.test(readFileSync(join(ACTIONS_DIR, f), 'utf8')))
  .map((file) => ({
    file,
    facts: readFunctions(join(ACTIONS_DIR, file), readRpcs, new Set(['assertWritable'])),
  }));

describe('read-only coverage', () => {
  it('reads which database functions only read', () => {
    // A sample each way, so a schema the parser can't read fails here.
    expect(readRpcs.has('mentions_list')).toBe(true);
    expect(readRpcs.has('insights_aggregates_daily')).toBe(true);
    expect(readRpcs.has('import_prompts')).toBe(false);
    expect(readRpcs.has('content_draft_snapshot')).toBe(false);
  });

  it('has every server action that writes call assertWritable, or name why it stays open', () => {
    const ungated: string[] = [];
    const writers = new Set<string>();
    const apiWriters = new Set<string>();
    const gatedOpen: string[] = [];
    for (const { file, facts } of actionFiles) {
      for (const [name, fact] of facts) {
        if (!fact.exported) continue;
        const { writes, apiWrites, gated } = reach(facts, name);
        const key = `${file}:${name}`;
        if (apiWrites.length) apiWriters.add(key);
        if (key in OPEN_ACTIONS && gated) gatedOpen.push(key);
        // A write through the API is the API's to refuse (requireActiveSubscription).
        if (!writes.length) continue;
        writers.add(key);
        if (!(key in OPEN_ACTIONS) && !gated) ungated.push(`${key} (${writes.join(', ')})`);
      }
    }
    expect(ungated).toEqual([]);
    // The open list stays true: each one writes, here or through the API, and doesn't check after all.
    expect(
      Object.keys(OPEN_ACTIONS).filter((key) => !writers.has(key) && !apiWriters.has(key)),
    ).toEqual([]);
    expect(gatedOpen).toEqual([]);
    // Sanity: the scan finds the writes it is meant to.
    expect(writers.size).toBeGreaterThan(90);
  });

  it('has every gated action check the plan before anything else it awaits', () => {
    const late: string[] = [];
    for (const { file, facts } of actionFiles) {
      for (const [name, fact] of facts) {
        const key = `${file}:${name}`;
        if (!fact.exported || key in OPEN_ACTIONS || !reach(facts, name).writes.length) continue;
        if (fact.firstAwait !== 'assertWritable') {
          late.push(`${key} (awaits ${fact.firstAwait ?? 'nothing'} first)`);
        }
      }
    }
    expect(late).toEqual([]);
  });

  it('has every gated action that takes a brand id hand it to the check, which refuses the demo brand', () => {
    const missing: string[] = [];
    let takers = 0;
    for (const { file, facts } of actionFiles) {
      for (const [name, fact] of facts) {
        const key = `${file}:${name}`;
        if (!fact.exported || key in OPEN_ACTIONS || !reach(facts, name).writes.length) continue;
        if (!fact.brandParam) continue;
        takers += 1;
        if (!fact.brandGate) missing.push(`${key} (takes ${fact.brandParam})`);
      }
    }
    expect(missing).toEqual([]);
    // The brand's own id under another name is still one it takes.
    for (const key of Object.keys(BRAND_ID_PARAMS)) {
      const [file, name] = key.split(':');
      const fact = actionFiles.find((a) => a.file === file)?.facts.get(name);
      expect(fact?.brandParam, key).toBe(BRAND_ID_PARAMS[key]);
    }
    // Sanity: the scan finds the actions that take a brand.
    expect(takers).toBeGreaterThan(40);
  });

  it("has no setup action run a function in its file whose check refuses setup's organization", () => {
    // A setup action is open to an organization that never subscribed; a
    // plain assertWritable() it runs on the way would refuse that one.
    const refused: string[] = [];
    for (const { file, facts } of actionFiles) {
      for (const [name, fact] of facts) {
        if (!fact.onboardingGate) continue;
        const seen = new Set([name]);
        const walk = (callee: string) => {
          if (seen.has(callee)) return;
          seen.add(callee);
          const called = facts.get(callee)!;
          if (called.strictGate) refused.push(`${file}:${name} → ${callee}`);
          called.callees.forEach(walk);
        };
        fact.callees.forEach(walk);
      }
    }
    expect(refused).toEqual([]);
  });

  it('has every write route check the plan, or name why it stays open', () => {
    const ungated: string[] = [];
    const handlers = new Set<string>();
    for (const path of routeFiles(API_DIR)) {
      const route = relative(API_DIR, path).replace(/\/route\.ts$/, '');
      const facts = readFunctions(path, readRpcs, ROUTE_GATES);
      for (const [name, fact] of facts) {
        if (!fact.exported || !WRITE_METHODS.has(name)) continue;
        const key = `${route}:${name}`;
        handlers.add(key);
        if (!(key in OPEN_ROUTES) && !reach(facts, name).gated) ungated.push(key);
      }
    }
    expect(ungated).toEqual([]);
    expect(Object.keys(OPEN_ROUTES).filter((key) => !handlers.has(key))).toEqual([]);
  });
});
