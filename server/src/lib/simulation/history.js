import supabaseAdmin from '../../config/supabase.js';
import { RESULT_COLUMNS, namesFor, resultRow } from './results.js';
import { isHome, regionsOf, shownRegions, unitId } from './unit.js';

/**
 * Every prompt the brand simulated, once for each country: its latest finished run's
 * results and when each of its runs finished (simulation_history, 00825).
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
 * The simulated prompts to switch between, the brand's own country's first and by topic: each with its latest
 * finished run's prediction on every platform (simulation_tried_prompts, 00825).
 *
 * @param {{ id: string, region?: string | null }} brand
 */
export async function readTriedPrompts(brand, { db = supabaseAdmin } = {}) {
  const prompts = must(
    await db.rpc('simulation_tried_prompts', { p_brand_id: brand.id }),
    'tried prompts',
  );
  const shown = shownRegions(prompts.map((p) => p.region));
  const away = (p) => Number(!isHome(p.region, brand.region));
  return prompts
    .map((p) => ({ ...p, regions: shown(p.region, p.regions) }))
    .sort((a, b) => away(a) - away(b));
}

/**
 * @param {{ id: string, name: string }} brand
 * @param {{ search?: string, topicId?: string | null, from?: number, limit?: number }} [ask]
 */
export async function readHistory(
  brand,
  { search = '', topicId = null, from = 0, limit = HISTORY_PAGE } = {},
  { db = supabaseAdmin } = {},
) {
  const { total, topics, regions, rows } = must(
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
  const shown = shownRegions(regions);
  return {
    total,
    topics,
    rows: rows.flatMap(({ times, dates, ids: own }) => {
      const results = own.flatMap((id) => byId.get(id) ?? []);
      // Deleted between the two reads.
      if (!results.length) return [];
      const [{ prompt_id: promptId, region, prompts }] = results;
      const tracked = Boolean(prompts?.is_active);
      return [
        {
          promptId: tracked ? promptId : null,
          // Null for one no longer tracked there: it can't be run again.
          again: tracked && regionsOf(prompts).includes(region) ? unitId(promptId, region) : null,
          times,
          dates,
          results: results.map((r) => resultRow(r, brand, names, shown)),
        },
      ];
    }),
    next: from + rows.length < total && rows.length ? from + rows.length : null,
  };
}
