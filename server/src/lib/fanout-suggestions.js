/**
 * ChatGPT fan-out suggestion candidates (owner, 2026-12-24).
 *
 * While answering a tracked prompt, ChatGPT runs its own web searches; tracking
 * keeps them on the answer (prompt_results.search_queries, 00021). Find New
 * Prompts › ChatGPT fan-outs brings them in as suggestions as ChatGPT searched
 * them: no model call, most searched first. Searches are one per wording
 * (fanoutKey: case, punctuation, a year and word order aside), and the ones a
 * tracked prompt covers, a waiting suggestion repeats or a recent dismissal
 * named are left out.
 *
 * Reads only what tracking already stored (fanout_suggestion_candidates, 00683).
 */

import supabaseAdmin from '../config/supabase.js';
import { currentYear } from './current-year.js';
import { isCoveredByTokenSets, promptTokenSets } from './gsc-suggestions.js';

/** The searches read: the last 30 days, as ChatGPT's follow-ups. */
export const FANOUT_WINDOW_DAYS = 30;
/** Searches the database returns at most, most answers first. */
export const MAX_FANOUT_ROWS = 5000;
/** A search shorter than this many words is a name, not a question. */
const MIN_WORDS = 2;
/** Longer than this, a search is a pasted sentence rather than a prompt. */
const MAX_CHARS = 200;
/** Prompt ids read at once (URL length, as fanout.ts reads them). */
const PROMPT_READ_CHUNK = 100;

const YEAR = '(?:19|20)\\d{2}';
/** The words that make the year beside them what is looked for, before it. */
const YEAR_WANTED_BEFORE =
  '(?:mod[eè]l\\p{L}*(?:\\s+(?:year|yılı))?|baujahr|(?:from|since|after|before|ab|seit|vor|nach|desde|depuis|dal|vanaf|od|do|à\\s+partir\\s+de|a\\s+partir\\s+de))\\s+';
/** And after it: "2021 model", "2021 ve üzeri", "2021 or newer", "2021+". */
const YEAR_WANTED_AFTER =
  '(?:\\s*\\+|\\s*[-–—/]\\s*\\d{2}|\\s+(?:yılı\\s+)?mod[eè]l|\\s+(?:ve\\s+)?(?:üst|üzer|sonra|alt|önce)\\p{L}*|\\s+(?:or|and)\\s+(?:newer|later|older|up|above|below)|\\s+(?:oder|und)\\s+(?:neuer|jünger|älter|später)|\\s+(?:o|e|et|ou|of)\\s+(?:más|mais|plus|più|nieuwer)|\\s*年?\\s*(?:モデル|式|款|以降|以後|以后|以上)|\\s*(?:년형|년식|년\\s*이후))';
/** Every year in a search: one looked for with its words, or alone. */
const YEARS = new RegExp(
  `(?<!\\p{L})${YEAR_WANTED_BEFORE}${YEAR}(?!\\d)|(?<!\\d)${YEAR}${YEAR_WANTED_AFTER}|(?<!\\p{L})(?:(?:in|for|of)\\s+)?(?<![\\d\\p{L}])${YEAR}(?:['’]\\p{L}+)?(?![\\p{L}\\p{N}])`,
  'giu',
);
const ONLY_A_YEAR = new RegExp(`^(?:(?:in|for|of)\\s+)?(${YEAR})(?:['’]\\p{L}+)?$`, 'iu');

/**
 * A search's text as a suggestion: the year ChatGPT adds for fresh results
 * taken out ("best running shoes 2026" stays a good prompt next year),
 * spacing tidied, no stray marks at either end. A year that is looked for
 * stays: a model year or its limit ("2021 ve üzeri satılık Corsa"), a range,
 * and any year before last year.
 */
export function cleanFanoutText(text, year = currentYear()) {
  return String(text ?? '')
    .replace(YEARS, (match) => {
      const alone = match.match(ONLY_A_YEAR);
      return alone && Number(alone[1]) >= year - 1 ? ' ' : match;
    })
    .replace(/\(\s*\)|\[\s*\]/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[\s,.:;!?|/-]+|[\s,.:;|/-]+$/gu, '')
    .trim();
}

/** A search as two are compared: its words, without case, marks, a year or their order. */
export function fanoutKey(text) {
  const words = cleanFanoutText(text)
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter(Boolean);
  return [...new Set(words)].sort().join(' ');
}

/**
 * The candidates from the database's rows (most answers first): each search
 * once, as its most searched wording, with the prompts every wording ran for.
 * Skips ones too short or too long to be a prompt, `excluded` ones (fanoutKey
 * of waiting and dismissed suggestions) and ones a tracked prompt covers.
 * Most answers first, then the most prompts, then in the order read; at most
 * `limit`. Pure.
 *
 * @param {Array<{ query: unknown, answers: unknown, prompt_ids?: unknown }>} rows
 * @param {string[]} trackedTexts
 * @param {Set<string>} [excluded]
 * @param {{ limit?: number }} [opts]
 * @returns {Array<{ query: string, answers: number, promptIds: string[] }>}
 */
export function composeFanoutCandidates(
  rows,
  trackedTexts,
  excluded = new Set(),
  { limit = MAX_FANOUT_ROWS } = {},
) {
  const trackedKeys = new Set(trackedTexts.map(fanoutKey));
  const tokenSets = promptTokenSets(trackedTexts);
  const byKey = new Map();
  for (const row of rows ?? []) {
    const query = cleanFanoutText(row?.query);
    if (!query || query.length > MAX_CHARS || query.split(' ').length < MIN_WORDS) continue;
    const key = fanoutKey(query);
    if (!key || excluded.has(key) || trackedKeys.has(key)) continue;
    const promptIds = Array.isArray(row.prompt_ids)
      ? row.prompt_ids.filter((id) => typeof id === 'string')
      : [];
    const seen = byKey.get(key);
    if (seen) {
      // Another wording of a search kept: its prompts join, its answers may
      // be the same ones, so they aren't added.
      for (const id of promptIds) if (!seen.promptIds.includes(id)) seen.promptIds.push(id);
      continue;
    }
    byKey.set(key, { query, answers: Number(row.answers) || 0, promptIds: [...promptIds] });
  }
  return [...byKey.values()]
    .filter((c) => !isCoveredByTokenSets(c.query, tokenSets))
    .sort((a, b) => b.answers - a.answers || b.promptIds.length - a.promptIds.length)
    .slice(0, Math.max(0, limit));
}

/** Tracked prompts read a page at a time, and at most (as fanout.ts's roster). */
const PROMPT_PAGE = 1000;
const MAX_PROMPTS_READ = 20_000;

/**
 * The texts of every prompt the brand has, paused ones too, a page at a time:
 * a brand tracking thousands gets none of them suggested back.
 */
export async function allBrandPromptTexts(brandId) {
  const texts = [];
  for (let from = 0; from < MAX_PROMPTS_READ; from += PROMPT_PAGE) {
    const { data, error } = await supabaseAdmin
      .from('prompts')
      .select('id, text, prompt_sets!inner(brand_id)')
      .eq('prompt_sets.brand_id', brandId)
      .order('id', { ascending: true })
      .range(from, from + PROMPT_PAGE - 1);
    if (error) throw new Error(error.message);
    for (const row of data ?? []) if (typeof row.text === 'string') texts.push(row.text);
    if ((data ?? []).length < PROMPT_PAGE) break;
  }
  return texts;
}

/** The keys of the searches behind the brand's fan-out suggestions dismissed in the window. */
async function dismissedKeys(brandId, since) {
  const { data, error } = await supabaseAdmin
    .from('prompt_suggestions')
    .select('source_data')
    .eq('brand_id', brandId)
    .eq('source', 'fanout')
    .eq('status', 'dismissed')
    .gte('updated_at', since);
  if (error) throw new Error(error.message);
  return (data ?? [])
    .map((row) => row.source_data?.query)
    .filter((query) => typeof query === 'string')
    .map(fanoutKey);
}

/**
 * The brand's fan-out candidates, most searched first (composeFanoutCandidates).
 * `waitingTexts`: the suggestions waiting, so none is repeated. Throws when the
 * searches can't be read: a list from them alone has nothing else to fall back on.
 *
 * @param {string} brandId
 * @param {{ trackedTexts: string[], waitingTexts?: string[], limit?: number }} opts
 */
export async function getFanoutSuggestionCandidates(
  brandId,
  { trackedTexts, waitingTexts = [], limit = MAX_FANOUT_ROWS },
) {
  const since = new Date(Date.now() - FANOUT_WINDOW_DAYS * 86_400_000).toISOString();
  const [{ data: rows, error }, dismissed] = await Promise.all([
    supabaseAdmin.rpc('fanout_suggestion_candidates', {
      p_brand_id: brandId,
      p_since: since,
      p_limit: MAX_FANOUT_ROWS,
    }),
    dismissedKeys(brandId, since),
  ]);
  if (error) throw new Error(error.message);
  const excluded = new Set([...dismissed, ...waitingTexts.map(fanoutKey)]);
  return composeFanoutCandidates(rows ?? [], trackedTexts, excluded, { limit });
}

/**
 * The topic a search's suggestion goes under: the one most of its prompts
 * are in, the first read on a tie; null when none has one. Pure.
 */
export function topicOfPrompts(promptIds, promptsById) {
  const counts = new Map();
  for (const id of promptIds) {
    const topicId = promptsById.get(id)?.topic_id;
    if (topicId) counts.set(topicId, (counts.get(topicId) ?? 0) + 1);
  }
  let best = null;
  for (const [topicId, count] of counts) if (!best || count > best[1]) best = [topicId, count];
  return best?.[0] ?? null;
}

/**
 * The brand's own prompts among `ids` (by its prompt sets, so another brand's
 * read as none), with their topics' names.
 *
 * @returns {Promise<{ prompts: Map<string, { text: string, topic_id: string | null }>, topics: Map<string, string> }>}
 */
export async function brandPromptsById(brandId, ids) {
  const prompts = new Map();
  const unique = [...new Set(ids)];
  for (let i = 0; i < unique.length; i += PROMPT_READ_CHUNK) {
    const { data, error } = await supabaseAdmin
      .from('prompts')
      .select('id, text, topic_id, prompt_sets!inner(brand_id)')
      .eq('prompt_sets.brand_id', brandId)
      .in('id', unique.slice(i, i + PROMPT_READ_CHUNK));
    if (error) throw new Error(error.message);
    for (const row of data ?? []) {
      prompts.set(row.id, { text: row.text, topic_id: row.topic_id ?? null });
    }
  }
  const topicIds = [...new Set([...prompts.values()].map((p) => p.topic_id).filter(Boolean))];
  const topics = new Map();
  if (topicIds.length) {
    const { data, error } = await supabaseAdmin
      .from('topics')
      .select('id, name')
      .eq('brand_id', brandId)
      .in('id', topicIds);
    if (error) throw new Error(error.message);
    for (const row of data ?? []) topics.set(row.id, row.name);
  }
  return { prompts, topics };
}

/**
 * Suggestion rows for the candidates, as ChatGPT searched them: the search is
 * the text, under the topic most of its prompts are in, with what the list
 * shows of where it came from (source_data). No reason and no AI volume: no
 * model wrote them. Pure.
 */
export function fanoutSuggestionRows(brandId, candidates, { prompts, topics }, expiresAt) {
  return candidates.map((c) => {
    const own = c.promptIds.filter((id) => prompts.has(id));
    const topicId = topicOfPrompts(own, prompts);
    return {
      brand_id: brandId,
      suggested_text: c.query,
      topic_name: topicId ? (topics.get(topicId) ?? null) : null,
      topic_id: topicId && topics.has(topicId) ? topicId : null,
      reason: null,
      est_volume: null,
      source: 'fanout',
      source_data: {
        query: c.query,
        answers: c.answers,
        prompts: own.length,
        examplePrompt: own.length ? prompts.get(own[0]).text : null,
      },
      status: 'new',
      expires_at: expiresAt,
    };
  });
}
