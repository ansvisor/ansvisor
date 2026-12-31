import supabaseAdmin from '../../config/supabase.js';
import { keywordStage } from '../keyword-stages.js';
import { readTriedPrompts } from './history.js';
import { RESULT_COLUMNS, namesFor } from './results.js';

/**
 * What the journey map needs of a prompt's next questions beside their
 * answers: the step each belongs to, by its words, and what the latest
 * simulation of the tracked ones came to. Stored data only: no model.
 *
 * The caller has checked that the person may see the brand.
 */

/** Questions of one map. */
export const JOURNEY_MOST = 12;

/** Whom the customers ended up with on average, the own brand and the strongest other. */
function averageOf(rows, brand, names) {
  const sums = {};
  for (const { shares } of rows) {
    for (const [id, share] of Object.entries(shares)) sums[id] = (sums[id] ?? 0) + share;
  }
  const [rival] = Object.entries(sums)
    .filter(([id, sum]) => id !== brand.id && sum > 0)
    .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
  return {
    stage: rows[0].stage,
    share: (sums[brand.id] ?? 0) / rows.length,
    rival: rival ? { name: names.get(rival[0]) ?? rival[0], share: rival[1] / rows.length } : null,
  };
}

const groupBy = (rows, keyOf) => {
  const groups = new Map();
  for (const row of rows) groups.set(keyOf(row), [...(groups.get(keyOf(row)) ?? []), row]);
  return groups;
};

/**
 * @param {{ id: string, name: string, language?: string | null }} brand
 * @param {{ texts: string[], prompts: string[], region: string }} ask `prompts`: tracked
 *   ones' ids; `region`: the country the map is of, '' for none
 */
export async function readJourney(brand, { texts, prompts, region }, { db = supabaseAdmin } = {}) {
  // As a run does: what its words don't tell is taken for a comparison.
  const steps = texts.map((text) => keywordStage(text, brand.language) ?? 'compare');
  const wanted = new Set(prompts);
  const tried = wanted.size ? await readTriedPrompts(brand, { db }) : [];
  const ids = tried.flatMap((p) =>
    wanted.has(p.promptId) && p.region === region ? Object.values(p.platforms) : [],
  );
  if (!ids.length) return { steps, results: {}, averages: [] };
  const { data: rows, error } = await db
    .from('simulation_predictions')
    .select(RESULT_COLUMNS)
    .eq('brand_id', brand.id)
    .in('id', ids);
  if (error) throw new Error(`simulation: journey results not read: ${error.message}`);
  const names = await namesFor(rows, brand, db);
  return {
    steps,
    results: Object.fromEntries(
      [...groupBy(rows, (r) => r.prompt_id)].map(([id, of]) => [id, averageOf(of, brand, names)]),
    ),
    averages: [...groupBy(rows, (r) => r.stage).values()].map((of) => ({
      ...averageOf(of, brand, names),
      questions: new Set(of.map((r) => r.prompt_id)).size,
    })),
  };
}
