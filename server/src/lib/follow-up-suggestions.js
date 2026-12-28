/**
 * ChatGPT follow-up suggestion candidates (#3530).
 *
 * ChatGPT ends many answers with follow-up questions it suggests to the
 * person; tracking stores them on the answer (prompt_results.follow_up_questions,
 * 00652). The ones it suggested most often after this brand's answers in the
 * last 30 days, none already tracked or recently dismissed, go to the
 * suggestion generator like Search Console queries do: it rewrites each as a
 * prompt to track and names the question it came from (sourceFollowUp).
 *
 * Reads only what tracking already stored: no request and no model call of
 * its own. Any failure returns [] so the suggestion flow never degrades.
 */

import supabaseAdmin from '../config/supabase.js';
import { isCoveredByTokenSets, promptTokenSets } from './gsc-suggestions.js';
import { logger } from './logger.js';
import { readAllRpcRows } from './rpc-pages.js';

const WINDOW_DAYS = 30;
/** The most recent answers read; enough for a month of ChatGPT on a large brand. */
const MAX_ROWS = 5000;
/** A question suggested after fewer answers than this is noise. */
export const MIN_ANSWERS = 2;
export const MAX_FOLLOW_UP_CANDIDATES = 10;

/** A question as compared: lower case, single spaces, no closing punctuation. */
export function followUpKey(text) {
  return String(text ?? '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .replace(/[\s?.!]+$/u, '')
    .trim();
}

/**
 * The candidates from stored answers' follow-up lists: each question once
 * (its first wording), with how many answers suggested it, most first, then
 * in the order first seen. Skips questions suggested after fewer than
 * MIN_ANSWERS answers, ones a tracked prompt already covers and dismissed
 * ones (`excluded`, as followUpKey gives them). Pure.
 *
 * @param {Array<{ follow_up_questions: unknown }>} rows
 * @param {string[]} existingPromptTexts
 * @param {Set<string>} [excluded]
 * @param {{ limit?: number }} [opts] at most this many; MAX_FOLLOW_UP_CANDIDATES
 *   unless a list is written from the follow-ups alone
 * @returns {Array<{ question: string, answers: number }>}
 */
export function composeFollowUpCandidates(
  rows,
  existingPromptTexts,
  excluded = new Set(),
  { limit = MAX_FOLLOW_UP_CANDIDATES } = {},
) {
  const byKey = new Map();
  for (const row of rows) {
    const list = Array.isArray(row?.follow_up_questions) ? row.follow_up_questions : [];
    // One answer counts once for a question, however it repeats it.
    const inAnswer = new Set();
    for (const text of list) {
      if (typeof text !== 'string' || !text.trim()) continue;
      const key = followUpKey(text);
      if (!key || inAnswer.has(key)) continue;
      inAnswer.add(key);
      const entry = byKey.get(key);
      if (entry) entry.answers += 1;
      else byKey.set(key, { question: text.replace(/\s+/g, ' ').trim(), answers: 1 });
    }
  }
  const tokenSets = promptTokenSets(existingPromptTexts);
  return [...byKey.entries()]
    .filter(([key, c]) => c.answers >= MIN_ANSWERS && !excluded.has(key))
    .filter(([, c]) => !isCoveredByTokenSets(c.question, tokenSets))
    .map(([, c]) => c)
    .sort((a, b) => b.answers - a.answers)
    .slice(0, limit);
}

/**
 * Candidate list for the suggestion generator. Empty array (never a throw)
 * for brands without ChatGPT follow-ups or on any failure.
 *
 * @param {string} brandId
 * @param {string[]} existingPromptTexts
 * @param {{ limit?: number, used?: string[] }} [opts] `used`: the statuses of
 *   suggestions whose question isn't offered again ('new' still waits, 'added'
 *   is tracked); dismissed ones never are for WINDOW_DAYS
 */
export async function getFollowUpSuggestionCandidates(brandId, existingPromptTexts, opts) {
  try {
    const since = new Date(Date.now() - WINDOW_DAYS * 24 * 60 * 60 * 1000).toISOString();
    const { data: rows, error } = await supabaseAdmin
      .from('prompt_results')
      .select('follow_up_questions')
      .eq('brand_id', brandId)
      .like('platform', 'chatgpt%')
      .gte('created_at', since)
      .not('follow_up_questions', 'is', null)
      .order('created_at', { ascending: false })
      .limit(MAX_ROWS);
    if (error) throw new Error(error.message);
    if (!rows || rows.length === 0) return [];

    // Questions behind recently dismissed follow-up suggestions stay off the
    // table, and the ones a suggestion was already written from (`used`).
    const { data: behind, error: behindError } = await readAllRpcRows(
      'follow-up suggestions',
      (from, to) =>
        supabaseAdmin
          .from('prompt_suggestions')
          .select('id, status, updated_at, source_data')
          .eq('brand_id', brandId)
          .eq('source', 'chatgpt')
          .in('status', ['dismissed', ...(opts?.used ?? [])])
          .order('id', { ascending: true })
          .range(from, to),
    );
    if (behindError) throw new Error(behindError.message);
    const excluded = new Set(
      behind
        .filter((s) => s.status !== 'dismissed' || Date.parse(s.updated_at) >= Date.parse(since))
        .map((s) => s.source_data?.question)
        .filter((q) => typeof q === 'string')
        .map(followUpKey),
    );

    return composeFollowUpCandidates(rows, existingPromptTexts, excluded, opts);
  } catch (err) {
    logger.error({ err, brandId }, '[follow-up-suggestions] candidate mining failed');
    return [];
  }
}
