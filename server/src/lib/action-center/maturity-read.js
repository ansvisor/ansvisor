/**
 * What data maturity is judged from (maturity.js), read once a night for a
 * brand the nightly pass runs for: its tracking runs, and how many days of
 * data each trend source it has holds.
 */

import supabaseAdmin from '../../config/supabase.js';

const DAY_MS = 86_400_000;

/** Recorded passes read for a finding's lasting wait: more than it ever needs. */
const PASSES_READ = 10;

/** The oldest row's date or time in a source's data, or null. */
async function earliest(db, table, column, brandId) {
  const { data, error } = await db
    .from(table)
    .select(column)
    .eq('brand_id', brandId)
    .order(column, { ascending: true })
    .limit(1);
  if (error) throw new Error(error.message);
  const value = data?.[0]?.[column];
  return value ? Date.parse(value) : null;
}

/** Each trend source's oldest data, by the tables sources.js finds it in. */
const OLDEST = {
  search_console: (db, brandId) => earliest(db, 'gsc_query_stats', 'date', brandId),
  analytics: (db, brandId) => earliest(db, 'ga_ai_traffic_stats', 'date', brandId),
  // AI traffic comes from Analytics or the tracking snippet: whichever began first.
  ai_traffic: async (db, brandId) => {
    const found = (
      await Promise.all([
        earliest(db, 'ga_ai_traffic_stats', 'date', brandId),
        earliest(db, 'ai_traffic_logs', 'created_at', brandId),
      ])
    ).filter((time) => time !== null);
    return found.length ? Math.min(...found) : null;
  },
};

/**
 * @param {string} brandId
 * @param {{ now: Date, sources?: string[], db?: object }} options
 *   `sources`: the trend sources to read, those the brand has
 * @returns {Promise<{ runs: number, days: Record<string, number>, passes: string[] }>}
 *   `runs`: tracking runs, tonight's included (the pass records it after
 *   actions are generated); `days`: days of data per source, 1 on its first;
 *   `passes`: the latest recorded passes' times, newest first, enough to tell
 *   whether a finding has lasted (maturity.js, lastingRuns)
 */
export async function readMaturityFacts(brandId, { now, sources = [], db = supabaseAdmin } = {}) {
  const [runs, passes, ...oldest] = await Promise.all([
    db
      .from('signal_runs')
      .select('id', { count: 'exact', head: true })
      .eq('brand_id', brandId)
      .eq('outcome', 'recorded')
      .then(({ count, error }) => {
        if (error) throw new Error(error.message);
        return count ?? 0;
      }),
    db
      .from('signal_runs')
      .select('ran_at')
      .eq('brand_id', brandId)
      .eq('outcome', 'recorded')
      .order('ran_at', { ascending: false })
      .limit(PASSES_READ)
      .then(({ data, error }) => {
        if (error) throw new Error(error.message);
        return (data ?? []).map((row) => row.ran_at).filter(Boolean);
      }),
    ...sources.filter((source) => OLDEST[source]).map((source) => OLDEST[source](db, brandId)),
  ]);
  const days = {};
  sources
    .filter((source) => OLDEST[source])
    .forEach((source, index) => {
      const first = oldest[index];
      days[source] =
        first === null ? 0 : Math.max(1, Math.floor((now.getTime() - first) / DAY_MS) + 1);
    });
  return { runs: runs + 1, days, passes };
}
