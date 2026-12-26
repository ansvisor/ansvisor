/**
 * Visibility gap suggestion candidates (owner, 2026-12-27).
 *
 * A gap is a tracked prompt whose answers keep naming the brand's
 * competitors and rarely or never the brand. The suggestion generator asks
 * the same need other ways (another use, budget, comparison), so the brand
 * sees how wide the gap is and has questions to write for. Each suggestion
 * names the gap it came from (sourceGap).
 *
 * Reads only what tracking already stored (gap_suggestion_candidates, 00739):
 * no request and no look-up of its own. Google Trends is what the demand
 * sweep last read for the prompt (prompt_demand), when it did.
 */

import supabaseAdmin from '../config/supabase.js';
import { logger } from './logger.js';

/**
 * The answers read: two weeks, so a prompt tracked weekly has two days of
 * them and one bad day is never a gap.
 */
export const GAP_WINDOW_DAYS = 14;
/** Gaps the database returns at most, widest first. */
export const MAX_GAPS = 200;
/** Gaps a list from every source is shown. */
export const MAX_GAP_CANDIDATES = 10;
/** Suggestions a list from the gaps alone writes for each. */
export const SUGGESTIONS_PER_GAP = 3;
/**
 * The least relevance (toRelevance, 0-1) a rated suggestion from a gap needs
 * to be kept: below it is off the brand's business.
 */
export const MIN_GAP_RELEVANCE = 0.6;
/** A gap already written from rests this long. */
const REST_DAYS = 30;
/** Google Trends read longer ago than this says nothing about now. */
const TREND_MAX_AGE_DAYS = 30;
const DAY_MS = 86_400_000;

/**
 * Google Trends' rise for the gap's keyword, when it's rising and read
 * lately: the keyword and the change over 12 months in percent (null when
 * nobody searched it a year ago). Null otherwise. Pure.
 */
export function risingTrend(trends, keyword, now = Date.now()) {
  if (trends?.trend !== 'rising' || typeof keyword !== 'string' || !keyword.trim()) return null;
  const at = Date.parse(trends.at);
  if (!Number.isFinite(at) || now - at > TREND_MAX_AGE_DAYS * DAY_MS) return null;
  return {
    keyword: keyword.trim(),
    change: Number.isFinite(trends.change) ? trends.change : null,
  };
}

/** The database's rows as candidates, each keyed G1, G2… for the model to name. Pure. */
export function composeGapCandidates(
  rows,
  resting = new Set(),
  { limit = MAX_GAP_CANDIDATES, now = Date.now() } = {},
) {
  return (rows ?? [])
    .filter((row) => typeof row?.prompt_text === 'string' && !resting.has(row.prompt_id))
    .slice(0, Math.max(0, limit))
    .map((row, i) => ({
      key: `G${i + 1}`,
      promptId: row.prompt_id,
      prompt: row.prompt_text,
      answers: Number(row.answers) || 0,
      brandAnswers: Number(row.brand_answers) || 0,
      rivalAnswers: Number(row.rival_answers) || 0,
      rivals: Array.isArray(row.rivals) ? row.rivals.filter((r) => typeof r === 'string') : [],
      rising: risingTrend(row.trends, row.trend_keyword, now),
    }));
}

/** The tracked prompts whose gap a suggestion was written from lately, whatever became of it. */
async function restingPromptIds(brandId, since) {
  const { data, error } = await supabaseAdmin
    .from('prompt_suggestions')
    .select('source_data')
    .eq('brand_id', brandId)
    .eq('source', 'gap')
    .gte('generated_at', since);
  if (error) throw new Error(error.message);
  return new Set((data ?? []).map((row) => row.source_data?.promptId).filter(Boolean));
}

/**
 * The brand's gaps, widest first, without the ones written from in the last
 * REST_DAYS. Throws when they can't be read.
 *
 * @param {string} brandId
 * @param {{ limit?: number }} [opts]
 */
export async function readGaps(brandId, { limit = MAX_GAPS } = {}) {
  const now = Date.now();
  const [{ data: rows, error }, resting] = await Promise.all([
    supabaseAdmin.rpc('gap_suggestion_candidates', {
      p_brand_id: brandId,
      p_since: new Date(now - (GAP_WINDOW_DAYS - 1) * DAY_MS).toISOString().slice(0, 10),
      p_limit: MAX_GAPS,
    }),
    restingPromptIds(brandId, new Date(now - REST_DAYS * DAY_MS).toISOString()),
  ]);
  if (error) throw new Error(error.message);
  return composeGapCandidates(rows, resting, { limit, now });
}

/**
 * Candidate list for the suggestion generator. Empty (never a throw) for a
 * brand without gaps or on any failure, so the other sources still write.
 */
export async function getGapSuggestionCandidates(brandId, opts = {}) {
  try {
    return await readGaps(brandId, { limit: MAX_GAP_CANDIDATES, ...opts });
  } catch (err) {
    logger.error({ err, brandId }, '[gap-suggestions] candidates not read');
    return [];
  }
}

/** What a suggestion keeps of its gap (prompt_suggestions.source_data). Pure. */
export function gapSourceData(gap) {
  return {
    promptId: gap.promptId,
    gapPrompt: gap.prompt,
    answers: gap.answers,
    brandAnswers: gap.brandAnswers,
    rivalAnswers: gap.rivalAnswers,
    rivals: gap.rivals,
    rising: gap.rising,
  };
}

/**
 * A suggestion's reason without its gap's key: G1, G2… are only for the model
 * to name a gap by, and say nothing to a person. Pure.
 */
export function withoutGapKey(reason, gap) {
  return typeof reason === 'string' && gap
    ? reason.replace(new RegExp(`\\b(?:gap )?${gap.key}\\b`, 'gi'), 'this gap')
    : reason;
}

/** Whether a suggestion from a gap is close enough to the business; an unrated one is kept. Pure. */
export function isRelevantGapSuggestion(relevance) {
  return relevance === null || relevance === undefined || relevance >= MIN_GAP_RELEVANCE;
}
