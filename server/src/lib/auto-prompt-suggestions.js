/**
 * New prompt suggestions when the opportunities run out.
 *
 * Each need (prompt cluster) gets one content opportunity, so once every
 * need with answers has one, the nightly run writes none: new opportunities
 * only come from new needs, that is new prompts. On such a night the brand's
 * prompt suggestions are refreshed by themselves (Prompts › Suggestions, whose
 * menu dot then turns yellow), so there is something to add.
 *
 * Sparingly: at most once every AUTO_SUGGEST_EVERY_DAYS, never over
 * suggestions still waiting for a decision (a refresh used to replace those), only
 * on a plan with prompt suggestions and for a brand with a topic.
 *
 * And a full list when the plan renews (the owner, 2026-12-01): a brand that
 * never had suggestions, or whose last list came before the current billing
 * period began, gets a new one that night, on top of the undecided ones
 * (they stay since 2026-12-22, up to MAX_WAITING_SUGGESTIONS).
 *
 * A new brand doesn't wait for that night (2026-12-09): its first list is
 * written once its first answers are in (firstSuggestPrompts).
 */

import supabaseAdmin from '../config/supabase.js';
import { hasFeature, isSubscriptionActive } from '../config/plans.js';
import { BUSINESS_HUB_SOURCE } from './business-hub/topic-prompts.js';
import { quotaPeriodStart } from './plan-guard.js';
import { LIST_FULL, refreshBrandSuggestions } from './prompt-suggestion-refresh.js';

/** Days between two refreshes of the brand's suggestions, by hand or by night. */
export const AUTO_SUGGEST_EVERY_DAYS = 7;

const DAY_MS = 86_400_000;

/**
 * Whether a nightly opportunity run left no need without an opportunity:
 * it wrote none, wasn't held back by the monthly limit, and every need in
 * its scope with answers is covered (generateContentOpportunities' `scope`).
 *
 * @param {{ generated?: number, limited?: boolean, scope?: { needs: number, covered: number, noAnswers: number } } | null | undefined} result
 */
export function everyNeedCovered(result) {
  if (!result || result.limited || (result.generated ?? 0) > 0 || !result.scope) return false;
  const { needs, covered, noAnswers } = result.scope;
  return needs > 0 && needs - covered - noAnswers <= 0;
}

/**
 * Whether the brand's suggestions are due a refresh: none still waiting for a
 * decision, and the last batch at least AUTO_SUGGEST_EVERY_DAYS old.
 *
 * @param {{ waiting: number, lastGeneratedAt: string | null, now?: number }} input
 */
export function suggestionsDue({ waiting, lastGeneratedAt, now = Date.now() }) {
  if (waiting > 0) return false;
  if (!lastGeneratedAt) return true;
  const last = Date.parse(lastGeneratedAt);
  return !Number.isFinite(last) || now - last >= AUTO_SUGGEST_EVERY_DAYS * DAY_MS;
}

/**
 * The funnel stage the lists written on their own are for: "balanced", a
 * third of each stage, as Find New Prompts' recommended choice, so every new
 * suggestion says its stage (owner, 11 Dec 2026).
 */
const AUTO_STAGE = 'balanced';

/**
 * Whether the plan renewed since the brand's last list: it never had one, or
 * the last came before the current billing period began (quotaPeriodStart).
 *
 * @param {{ lastGeneratedAt: string | null, periodStart: Date }} input
 */
export function renewalDue({ lastGeneratedAt, periodStart }) {
  if (!lastGeneratedAt) return true;
  const last = Date.parse(lastGeneratedAt);
  return !Number.isFinite(last) || last < periodStart.getTime();
}

/**
 * Refreshes the brand's prompt suggestions on a nightly run: when the plan
 * renewed since the last list (renewalDue), or when the opportunity run found
 * every need covered and they're due (suggestionsDue). Never throws: a
 * failure is logged, and the next night tries again.
 *
 * @param {string} brandId
 * @param {{ orgId: string, plan: object, result: object, log: import('pino').Logger, now?: number }} opts
 * @returns {Promise<{ refreshed: boolean, count?: number, reason?: 'renewal' | 'covered' }>}
 */
export async function autoSuggestPrompts(brandId, { orgId, plan, result, log, now = Date.now() }) {
  try {
    if (!hasFeature(plan, 'prompt_suggestions')) return { refreshed: false };
    const [topicsRead, waitingRead, lastRead, periodStart] = await Promise.all([
      supabaseAdmin
        .from('topics')
        .select('id')
        .eq('brand_id', brandId)
        .eq('is_active', true)
        .limit(1),
      supabaseAdmin
        .from('prompt_suggestions')
        .select('id', { count: 'exact', head: true })
        .eq('brand_id', brandId)
        .eq('status', 'new')
        // Every one the list shows, expired or not: none is replaced now.
        .neq('source', BUSINESS_HUB_SOURCE),
      supabaseAdmin
        .from('prompt_suggestions')
        .select('generated_at')
        .eq('brand_id', brandId)
        .neq('source', BUSINESS_HUB_SOURCE)
        .order('generated_at', { ascending: false })
        .limit(1),
      quotaPeriodStart(orgId, new Date(now)),
    ]);
    for (const read of [topicsRead, waitingRead, lastRead]) {
      if (read.error) throw read.error;
    }
    if (!(topicsRead.data ?? []).length) return { refreshed: false };
    const lastGeneratedAt = lastRead.data?.[0]?.generated_at ?? null;
    const reason = renewalDue({ lastGeneratedAt, periodStart })
      ? 'renewal'
      : everyNeedCovered(result) &&
          suggestionsDue({ waiting: waitingRead.count ?? 0, lastGeneratedAt, now })
        ? 'covered'
        : null;
    if (!reason) return { refreshed: false };

    // The ones waiting stay (owner, 2026-12-22); a full list gets none.
    const suggestions = await refreshBrandSuggestions(brandId, {
      orgId,
      log,
      plan,
      stage: AUTO_STAGE,
      append: true,
    }).catch((err) => {
      if (err?.code === LIST_FULL) return null;
      throw err;
    });
    if (!suggestions) return { refreshed: false };
    log.info(
      { brandId, count: suggestions.length, reason },
      reason === 'renewal'
        ? '[auto-suggestions] new billing period: suggestions refreshed'
        : '[auto-suggestions] every need covered: suggestions refreshed',
    );
    return { refreshed: true, count: suggestions.length, reason };
  } catch (err) {
    log.error({ err, brandId }, '[auto-suggestions] refresh failed');
    return { refreshed: false };
  }
}

/** Brands whose first list is being written in this process, so two runs don't both write it. */
const writingFirst = new Set();

/**
 * Writes the brand's first list of prompt suggestions after a run that isn't
 * the nightly one (a payment's or a trial's first run, Run All), so
 * Visibility's Opportunities card and Prompts › Suggestions have suggestions
 * on the first visit, not the morning after. Only for a brand that never had
 * a list, decided or not: the nightly run would have written this same list
 * (renewalDue), and finds it within the billing period. As the nightly run:
 * the plan's prompt suggestions and a topic; and an active subscription, so
 * a read-only workspace starts no cost. Never throws: the night tries again.
 *
 * @param {string} brandId
 * @param {{ orgId: string, plan: object, subscriptionStatus?: string | null, log: import('pino').Logger }} opts
 * @returns {Promise<{ refreshed: boolean, count?: number, reason?: 'first' }>}
 */
export async function firstSuggestPrompts(brandId, { orgId, plan, subscriptionStatus, log }) {
  if (writingFirst.has(brandId)) return { refreshed: false };
  writingFirst.add(brandId);
  try {
    if (!hasFeature(plan, 'prompt_suggestions') || !isSubscriptionActive(subscriptionStatus)) {
      return { refreshed: false };
    }
    const [topicsRead, everRead] = await Promise.all([
      supabaseAdmin
        .from('topics')
        .select('id')
        .eq('brand_id', brandId)
        .eq('is_active', true)
        .limit(1),
      supabaseAdmin
        .from('prompt_suggestions')
        .select('id', { count: 'exact', head: true })
        .eq('brand_id', brandId)
        .neq('source', BUSINESS_HUB_SOURCE),
    ]);
    for (const read of [topicsRead, everRead]) {
      if (read.error) throw read.error;
    }
    if (!(topicsRead.data ?? []).length || (everRead.count ?? 0) > 0) return { refreshed: false };

    const suggestions = await refreshBrandSuggestions(brandId, {
      orgId,
      log,
      plan,
      stage: AUTO_STAGE,
    });
    log.info(
      { brandId, count: suggestions.length, reason: 'first' },
      '[auto-suggestions] first answers in: first suggestions written',
    );
    return { refreshed: true, count: suggestions.length, reason: 'first' };
  } catch (err) {
    log.error({ err, brandId }, '[auto-suggestions] first list failed');
    return { refreshed: false };
  } finally {
    writingFirst.delete(brandId);
  }
}
