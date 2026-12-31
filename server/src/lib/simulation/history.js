import supabaseAdmin from '../../config/supabase.js';
import { RESULT_COLUMNS, namesFor, resultRow } from './results.js';

/**
 * Every prompt the brand simulated, once each: its latest finished run's
 * results and when each of its runs finished (simulation_history, 00821).
 *
 * The caller has checked that the person may see the brand.
 */

/** Prompts in one page of the list, and the most a download asks for at once. */
export const HISTORY_PAGE = 25;
export const HISTORY_MOST = 100;
/** Ids in one read: they travel in its address. */
const IDS = 100;

const must = ({ data, error }, what) => {
  if (error) throw new Error(`simulation: ${what} not read: ${error.message}`);
  return data;
};

/**
 * The simulated prompts to switch between, by topic: each with its latest
 * finished run's prediction on every platform (simulation_tried_prompts, 00822).
 *
 * @param {{ id: string }} brand
 */
export const readTriedPrompts = async (brand, { db = supabaseAdmin } = {}) =>
  must(await db.rpc('simulation_tried_prompts', { p_brand_id: brand.id }), 'tried prompts');

/**
 * @param {{ id: string, name: string }} brand
 * @param {{ search?: string, topicId?: string | null, from?: number, limit?: number }} [ask]
 */
export async function readHistory(
  brand,
  { search = '', topicId = null, from = 0, limit = HISTORY_PAGE } = {},
  { db = supabaseAdmin } = {},
) {
  const { total, topics, rows } = must(
    await db.rpc('simulation_history', {
      p_brand_id: brand.id,
      p_search: search.trim(),
      p_topic_id: topicId,
      p_limit: limit,
      p_offset: from,
    }),
    'history',
  );
  const ids = rows.flatMap((r) => r.ids);
  const read = [];
  for (let at = 0; at < ids.length; at += IDS) {
    read.push(
      ...must(
        await db
          .from('simulation_predictions')
          .select(RESULT_COLUMNS)
          .eq('brand_id', brand.id)
          .in('id', ids.slice(at, at + IDS)),
        'history results',
      ),
    );
  }
  const names = await namesFor(read, brand, db);
  const byId = new Map(read.map((r) => [r.id, r]));
  return {
    total,
    topics,
    rows: rows.flatMap(({ times, dates, ids: own }) => {
      const results = own.flatMap((id) => byId.get(id) ?? []);
      // Deleted between the two reads.
      if (!results.length) return [];
      const [{ prompt_id: promptId, prompts }] = results;
      return [
        {
          // Null for one that is no longer tracked: it can't be run again.
          promptId: prompts?.is_active ? promptId : null,
          times,
          dates,
          results: results.map((r) => resultRow(r, brand, names)),
        },
      ];
    }),
    next: from + rows.length < total && rows.length ? from + rows.length : null,
  };
}
