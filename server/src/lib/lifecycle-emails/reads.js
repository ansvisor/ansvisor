import supabaseAdmin from '../../config/supabase.js';
import { BUSINESS_HUB_SOURCE } from '../business-hub/topic-prompts.js';
import { loadCandidates, loadStartNow } from '../chat-suggestions/reads.js';
import { rankActions } from '../chat-suggestions/rules.js';

/**
 * What the trial e-mails (lifecycle-emails/index.js) read, in one place so
 * the sweep's rules can be tested without a database. Every read is by an
 * id the server picked itself, never one from a request.
 */

const MISSING_TABLE = new Set(['42P01', 'PGRST205']);
/** The most answers read for the day-8 offer's questions answered without the brand. */
const ANSWERS_READ = 2000;

/** Workspaces in their free trial, with what dates it. */
export async function trialingOrgs() {
  const { data, error } = await supabaseAdmin
    .from('organizations')
    .select('id, subscription_status, subscription_ends_at, no_card_trial_started_at')
    .eq('subscription_status', 'trialing');
  if (error) throw new Error(`organizations: ${error.message}`);
  return data ?? [];
}

/**
 * Workspaces whose plan ended (`statuses`, e.g. canceled) with a last
 * period that ended `since` or later, with what dates their trial and when
 * the workspace was made: the day-8 offer's candidates (index.js
 * endedUnpaid decides which of them never paid).
 * @param {readonly string[]} statuses
 * @param {Date} since
 */
export async function endedOrgs(statuses, since) {
  const { data, error } = await supabaseAdmin
    .from('organizations')
    .select(
      'id, subscription_status, subscription_ends_at, no_card_trial_started_at, no_card_trial_extended_at, created_at',
    )
    .in('subscription_status', [...statuses])
    .gte('subscription_ends_at', since.toISOString());
  if (error) throw new Error(`organizations: ${error.message}`);
  return data ?? [];
}

/** The ids of the workspace's admins (profiles.role), who alone can choose a plan. */
export async function orgAdmins(orgId) {
  const { data, error } = await supabaseAdmin
    .from('profiles')
    .select('id')
    .eq('organization_id', orgId)
    .eq('role', 'admin');
  if (error) throw new Error(`profiles: ${error.message}`);
  return (data ?? []).map((row) => row.id);
}

/** The workspace's first real brand (not a demo, not turned off), or null. */
export async function primaryBrand(orgId) {
  const { data, error } = await supabaseAdmin
    .from('brands')
    .select('id, name')
    .eq('organization_id', orgId)
    .eq('is_demo', false)
    .eq('is_active', true)
    .order('created_at', { ascending: true })
    .limit(1);
  if (error) throw new Error(`brands: ${error.message}`);
  return data?.[0] ?? null;
}

/**
 * The brand's suggestions waiting for a decision, from its own list (not
 * ChatGPT Business Hub's topics), as Prompts › Suggestions lists them.
 */
export async function newSuggestions(brandId) {
  const { data, error } = await supabaseAdmin
    .from('prompt_suggestions')
    .select('id, suggested_text, est_volume, topic_name')
    .eq('brand_id', brandId)
    .eq('status', 'new')
    .neq('source', BUSINESS_HUB_SOURCE)
    .limit(500);
  if (error) throw new Error(`prompt_suggestions: ${error.message}`);
  return data ?? [];
}

/**
 * The brand's AI Visibility aggregates over whole UTC days, as the
 * Competitors page and Overview read them (ai_visibility_aggregates_daily,
 * every model and region), on one platform or, with `platform` null, all.
 * @param {string} brandId
 * @param {{ from: string, to: string }} days 'YYYY-MM-DD', both ends included
 * @param {string|null} [platform] prompt_results.platform, e.g. 'chatgpt-web'
 */
export async function visibilityAggregates(brandId, days, platform = null) {
  const { data, error } = await supabaseAdmin.rpc('ai_visibility_aggregates_daily', {
    p_brand_id: brandId,
    p_platform: platform ?? undefined,
    p_day_from: days.from,
    p_day_to: days.to,
  });
  if (error) throw new Error(`ai_visibility_aggregates_daily: ${error.message}`);
  return data ?? {};
}

/**
 * The brand's open Action Center action ranked first for the whole team, or
 * null: the unassigned open ones, by the ranking the Today card and the
 * Inbox share (rankActions: Priority Score, days waiting, "Start now"), read
 * with their kind and payload for a title.
 * @returns {Promise<{ id: string, kind: string, payload: object } | null>}
 */
export async function topOpenAction(brandId, now = new Date()) {
  const actions = await loadCandidates(supabaseAdmin, brandId, []);
  if (actions.length === 0) return null;
  const startNow = await loadStartNow(
    supabaseAdmin,
    actions.map((action) => action.id),
  );
  const [first] = rankActions({ actions, userId: null, startNow, now });
  if (!first) return null;
  const { data, error } = await supabaseAdmin
    .from('actions')
    .select('id, kind, payload')
    .eq('id', first.action.id)
    .eq('brand_id', brandId)
    .maybeSingle();
  if (error) throw new Error(`actions: ${error.message}`);
  return data ?? null;
}

/** The trial e-mails claimed for these people (notification_sends, 00556). */
export async function sendsOf(kind, userIds) {
  if (userIds.length === 0) return [];
  const { data, error } = await supabaseAdmin
    .from('notification_sends')
    .select('user_id, subject, created_at')
    .eq('kind', kind)
    .in('user_id', userIds);
  if (error) {
    if (MISSING_TABLE.has(error.code)) return [];
    throw new Error(`notification_sends: ${error.message}`);
  }
  return data ?? [];
}

/** The time zone each person picked in Settings › Account (00468): id → zone or null. */
export async function timeZonesOf(userIds) {
  if (userIds.length === 0) return new Map();
  const { data, error } = await supabaseAdmin
    .from('profiles')
    .select('id, time_zone')
    .in('id', userIds);
  if (error) throw new Error(`profiles: ${error.message}`);
  return new Map((data ?? []).map((row) => [row.id, row.time_zone ?? null]));
}

/**
 * How many of the brand's prompts are tracked (active), or, with `since`,
 * how many of its prompts, tracked or not, were added since then.
 * @param {string} brandId
 * @param {{ since?: string }} [options] an ISO time
 */
export async function promptCount(brandId, { since } = {}) {
  let query = supabaseAdmin
    .from('prompts')
    .select('id, prompt_sets!inner(brand_id)', { count: 'exact', head: true })
    .eq('prompt_sets.brand_id', brandId);
  query = since ? query.gte('created_at', since) : query.eq('is_active', true);
  const { count, error } = await query;
  if (error) throw new Error(`prompts: ${error.message}`);
  return count ?? 0;
}

/** How many Chat conversations the workspace's people started since `since` (an ISO time). */
export async function chatsStarted(orgId, since) {
  const { count, error } = await supabaseAdmin
    .from('chat_conversations')
    .select('id', { count: 'exact', head: true })
    .eq('organization_id', orgId)
    .gte('created_at', since);
  if (error) {
    if (MISSING_TABLE.has(error.code)) return 0;
    throw new Error(`chat_conversations: ${error.message}`);
  }
  return count ?? 0;
}

/**
 * The brand's AI visits between two times, as the AI Traffic page counts
 * them (ai_traffic_merged: the snippet's and log sources' visits, and
 * Analytics' AI sessions), or null when the brand never had AI traffic from
 * either origin: nothing is connected, so there's no number to show.
 * @param {string} brandId
 * @param {{ from: string, to: string }} times ISO times, `to` excluded
 */
export async function aiVisits(brandId, { from, to }) {
  const [logs, ga] = await Promise.all([
    supabaseAdmin.from('ai_traffic_logs').select('id').eq('brand_id', brandId).limit(1),
    supabaseAdmin
      .from('ga_ai_traffic_stats')
      .select('id')
      .eq('brand_id', brandId)
      .gt('sessions', 0)
      .limit(1),
  ]);
  if (logs.error) throw new Error(`ai_traffic_logs: ${logs.error.message}`);
  if (ga.error) throw new Error(`ga_ai_traffic_stats: ${ga.error.message}`);
  if ((logs.data ?? []).length === 0 && (ga.data ?? []).length === 0) return null;
  const { data, error } = await supabaseAdmin.rpc('ai_traffic_merged', {
    p_brand_id: brandId,
    p_from: from,
    p_to: new Date(Date.parse(to) - 1000).toISOString(),
    p_to_inclusive: true,
    p_analytics: true,
  });
  if (error) throw new Error(`ai_traffic_merged: ${error.message}`);
  return Number(data?.visits) || 0;
}

/**
 * The brand's answers between two times that don't name it, newest first,
 * with the competitors each names (prompt_results; ChatGPT Shopping's
 * product answers left out, as the visibility counts leave them).
 * @param {string} brandId
 * @param {{ from: string, to: string }} times ISO times, `to` excluded
 */
export async function answersWithoutBrand(brandId, { from, to }) {
  const { data, error } = await supabaseAdmin
    .from('prompt_results')
    .select('prompt_id, competitor_mentions')
    .eq('brand_id', brandId)
    .neq('platform', 'chatgpt-shopping')
    .eq('mention_count', 0)
    .gte('created_at', from)
    .lt('created_at', to)
    .order('created_at', { ascending: false })
    .limit(ANSWERS_READ);
  if (error) throw new Error(`prompt_results: ${error.message}`);
  return data ?? [];
}

/** The texts of the brand's prompts among `ids`: id → text. Another brand's ids find nothing. */
export async function promptTexts(brandId, ids) {
  if (ids.length === 0) return new Map();
  const { data, error } = await supabaseAdmin
    .from('prompts')
    .select('id, text, prompt_sets!inner(brand_id)')
    .eq('prompt_sets.brand_id', brandId)
    .in('id', ids);
  if (error) throw new Error(`prompts: ${error.message}`);
  return new Map((data ?? []).map((row) => [row.id, row.text]));
}
