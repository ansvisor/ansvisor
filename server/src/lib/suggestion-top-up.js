/**
 * The suggestion list filled up again as it runs low (owner, 2026-12-14):
 * the more prompts a brand adds, the better, so once adding leaves fewer
 * than TOP_UP_BELOW suggestions waiting, a new batch fills the list back to
 * the plan's size (suggestionTarget). The ones still waiting stay where
 * they are; none is replaced.
 *
 * At most once a day (UTC) for each brand, counted in this process's memory
 * as onboarding's calls are (middleware/subscription.js): a top-up costs AI,
 * and New prompts stays there for more.
 */

import supabaseAdmin from '../config/supabase.js';
import { BUSINESS_HUB_SOURCE } from './business-hub/topic-prompts.js';
import { refreshBrandSuggestions } from './prompt-suggestion-refresh.js';

/** Fewer suggestions waiting than this, and the list is filled up again. */
export const TOP_UP_BELOW = 20;

/**
 * The funnel stage a top-up writes for when the page names none: "balanced",
 * a third of each stage, as the lists written on their own are
 * (auto-prompt-suggestions.js). The page sends the stage last picked in New
 * prompts' menu (owner, 2026-12-15).
 */
const TOP_UP_STAGE = 'balanced';

/** Brands remembered at most; the oldest day goes first. */
export const MAX_BRANDS = 5000;

const DAY_MS = 24 * 60 * 60 * 1000;

/** Brand id → the day (UTC) its list was last filled up. */
const toppedUp = new Map();

/**
 * Takes the brand's top-up for today (UTC): false once it had one. Brands
 * are kept in the order their day began, so the oldest goes first when
 * MAX_BRANDS are kept.
 */
export function takeTopUp(brandId, now = Date.now()) {
  const day = Math.floor(now / DAY_MS);
  if (toppedUp.get(brandId) === day) return false;
  toppedUp.delete(brandId);
  if (toppedUp.size >= MAX_BRANDS) toppedUp.delete(toppedUp.keys().next().value);
  toppedUp.set(brandId, day);
  return true;
}

/** Forgets every brand's top-up, for tests. */
export function resetTopUps() {
  toppedUp.clear();
}

/**
 * The brand's suggestions waiting for a decision, as the Suggestions tab
 * lists them: undecided, and not from ChatGPT Business Hub's topics, which
 * keep their own 30 days.
 */
async function waitingSuggestions(brandId) {
  const { count, error } = await supabaseAdmin
    .from('prompt_suggestions')
    .select('id', { count: 'exact', head: true })
    .eq('brand_id', brandId)
    .eq('status', 'new')
    .neq('source', BUSINESS_HUB_SOURCE);
  if (error) throw error;
  return count ?? 0;
}

/**
 * Fills the brand's suggestion list up again when fewer than TOP_UP_BELOW
 * are waiting and it wasn't filled today. The caller has checked the
 * person's access, role, plan feature and the brand's topics.
 *
 * @param {string} brandId
 * @param {{ orgId: string, log: import('pino').Logger, language?: string, stage?: string, now?: number }} opts
 * @returns {Promise<{ refreshed: false } | { refreshed: true, suggestions: object[] }>}
 */
export async function topUpBrandSuggestions(
  brandId,
  { orgId, log, language, stage = TOP_UP_STAGE, now = Date.now() },
) {
  const waiting = await waitingSuggestions(brandId);
  if (waiting >= TOP_UP_BELOW) return { refreshed: false };
  // Taken before the batch is written, so two pages asking at once write one.
  if (!takeTopUp(brandId, now)) return { refreshed: false };
  const suggestions = await refreshBrandSuggestions(brandId, {
    orgId,
    log,
    language,
    stage,
    keeping: waiting,
  });
  log.info({ brandId, waiting, stage, count: suggestions.length }, '[suggestions] list filled up');
  return { refreshed: true, suggestions };
}
