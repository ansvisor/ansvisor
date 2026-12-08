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

/** Workspaces in their free trial, with what dates it. */
export async function trialingOrgs() {
  const { data, error } = await supabaseAdmin
    .from('organizations')
    .select('id, subscription_status, subscription_ends_at, no_card_trial_started_at')
    .eq('subscription_status', 'trialing');
  if (error) throw new Error(`organizations: ${error.message}`);
  return data ?? [];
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
