/**
 * How many candidates each data source has for Find New Prompts' source menu
 * (owner, 2026-12-24): what a list from that source alone would be written
 * from, after the tracked prompts and the waiting suggestions are left out.
 * Reads only stored data: no model call, no page read, no look-up elsewhere.
 * A source whose count can't be read is null, so the menu shows none.
 *
 * ChatGPT's searches and follow-ups are read from a month of answers, which
 * takes half a minute on a large brand, so the menu never waits for them: the
 * last counts are kept (00743) and shown while these are counted again.
 */

import supabaseAdmin from '../config/supabase.js';
import { dataSetIndustries } from './data-set-suggestions.js';
import { countGaSuggestionCandidates } from './ga-suggestions.js';
import { countGscSuggestionCandidates } from './gsc-suggestions.js';
import { getFollowUpSuggestionCandidates } from './follow-up-suggestions.js';
import { readGaps } from './gap-suggestions.js';
import { allBrandPromptTexts, getFanoutSuggestionCandidates } from './fanout-suggestions.js';
import { waitingSuggestionTexts } from './prompt-suggestion-refresh.js';
import { logger } from './logger.js';

/** Follow-up questions counted at most: more than any list takes. */
const FOLLOW_UPS_COUNTED = 5000;

/** The industries with a published data set (00740), and the brand's own industry. */
async function brandDataSets(brandId) {
  const { data, error } = await supabaseAdmin
    .from('brands')
    .select('industry, language')
    .eq('id', brandId)
    .single();
  if (error) throw new Error(error.message);
  return { own: data.industry ?? null, sets: await dataSetIndustries(data.language || 'en') };
}

/** The sources, as the answer and the kept row name them. */
const SOURCES = ['gap', 'gsc', 'ga', 'fanout', 'followUp', 'dataSets'];
/** How long the menu waits for the sources still being counted. */
export const COUNTS_WAIT_MS = 1500;
/** Kept counts this new are the answer: nothing is counted again. */
const COUNTS_FRESH_MS = 60_000;

/** The counts under way, by brand, so two menus count once. */
const running = new Map();

/** The brand's counts as last kept (00743); null when there are none, or they can't be read. */
async function keptCounts(brandId) {
  try {
    const { data, error } = await supabaseAdmin
      .from('suggestion_source_counts')
      .select('counts, took_ms, counted_at')
      .eq('brand_id', brandId)
      .maybeSingle();
    if (error) throw new Error(error.message);
    return data ?? null;
  } catch (err) {
    logger.warn({ err, brandId }, '[suggestion-source-counts] kept counts not read');
    return null;
  }
}

/** Keeps the counts for the next menu; a source not counted this time keeps its last one. */
async function keepCounts(brandId, before, counts, tookMs) {
  try {
    const { error } = await supabaseAdmin.from('suggestion_source_counts').upsert({
      brand_id: brandId,
      counts: { ...before?.counts, ...counts },
      took_ms: tookMs,
      counted_at: new Date().toISOString(),
    });
    if (error) throw new Error(error.message);
  } catch (err) {
    logger.warn({ err, brandId }, '[suggestion-source-counts] counts not kept');
  }
}

/**
 * Counts every source side by side: `counts` fills in as each one is done,
 * `settled` names those done or failed, and `done` resolves (never rejects)
 * once all are and the counts are kept.
 */
function startCounting(brandId, before) {
  const counts = {};
  const tookMs = {};
  const settled = new Set();
  const texts = Promise.all([allBrandPromptTexts(brandId), waitingSuggestionTexts(brandId)]);
  const count = async (source, read) => {
    const started = Date.now();
    try {
      counts[source] = await read();
    } catch (err) {
      logger.warn({ err, brandId, source }, '[suggestion-source-counts] not counted');
    }
    tookMs[source] = Date.now() - started;
    settled.add(source);
  };
  const done = Promise.all([
    count('gap', async () => (await readGaps(brandId)).length),
    count('gsc', async () => countGscSuggestionCandidates(brandId, (await texts)[0])),
    count('ga', () => countGaSuggestionCandidates(brandId)),
    count('fanout', async () => {
      const [trackedTexts, waitingTexts] = await texts;
      return (await getFanoutSuggestionCandidates(brandId, { trackedTexts, waitingTexts })).length;
    }),
    // Its read never throws: a failure reads as none.
    count('followUp', async () => {
      const [trackedTexts] = await texts;
      const found = await getFollowUpSuggestionCandidates(brandId, trackedTexts, {
        limit: FOLLOW_UPS_COUNTED,
        used: ['added', 'new'],
      });
      return found.length;
    }),
    count('dataSets', () => brandDataSets(brandId)),
  ]).then(() => keepCounts(brandId, before, counts, tookMs));
  return { counts, settled, done };
}

/**
 * The counts for the menu, within about COUNTS_WAIT_MS: each source as counted
 * now or, still being counted, as last kept. `pending` names the ones still
 * being counted, for the menu to ask again; the counting goes on without the
 * request. Counts kept less than a minute ago are answered as they are.
 *
 * @param {string} brandId
 * @param {{ waitMs?: number }} [opts]
 * @returns {Promise<{ gap: number | null, gsc: number | null, ga: number | null, fanout: number | null, followUp: number | null, dataSets: { own: string | null, sets: { industry: string, prompts: number }[] } | null, pending: string[], tookMs: Record<string, number> }>}
 */
export async function suggestionSourceCounts(brandId, { waitMs = COUNTS_WAIT_MS } = {}) {
  const kept = await keptCounts(brandId);
  const answer = (counts, pending) => ({
    ...Object.fromEntries(SOURCES.map((s) => [s, counts[s] ?? kept?.counts?.[s] ?? null])),
    pending,
    tookMs: kept?.took_ms ?? {},
  });
  let run = running.get(brandId);
  if (!run) {
    if (kept && Date.now() - Date.parse(kept.counted_at) < COUNTS_FRESH_MS) return answer({}, []);
    run = startCounting(brandId, kept);
    running.set(brandId, run);
    void run.done.finally(() => running.delete(brandId));
  }
  let timer;
  await Promise.race([
    run.done,
    new Promise((resolve) => {
      timer = setTimeout(resolve, waitMs);
    }),
  ]);
  clearTimeout(timer);
  return answer(
    run.counts,
    SOURCES.filter((s) => !run.settled.has(s)),
  );
}
