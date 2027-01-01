/**
 * The answers a simulation run reads: the brand's own, to its chosen prompts
 * in their chosen countries (unit.js) on its chosen platforms, over the last days. First only which ones, then
 * their text a batch at a time, so a large brand's never sit in memory whole.
 */

import { readUnit, unitId } from './unit.js';

const PAGE = 1000;
/** Ids in one read: they travel in the address. */
const CHUNK = 50;
/** Answers a prompt gives a run in one country on one platform, at most: the latest. */
export const ANSWERS_PER_PROMPT = 7;

/** Days of answers a run reads, today included. */
const DAYS = 7;
const DAY_MS = 86_400_000;
const dayOf = (ms) => new Date(ms).toISOString().slice(0, 10);

/** The first and the last day a run started now reads. */
export const daysRead = (now = Date.now()) => ({
  fromDay: dayOf(now - (DAYS - 1) * DAY_MS),
  toDay: dayOf(now),
});

const chunks = (list, size) =>
  Array.from({ length: Math.ceil(list.length / size) }, (_, i) =>
    list.slice(i * size, (i + 1) * size),
  );

const must = ({ data, error }, what) => {
  if (error) throw new Error(`simulation: ${what} not read: ${error.message}`);
  return data ?? [];
};

/**
 * Which answers: the latest of each prompt and country on each platform,
 * without the ones a later answer replaced on its day.
 *
 * @param {{ units: string[] }} input - unitId()s
 * @returns {Promise<Array<{ id: string, prompt_id: string, region: string | null, platform: string, created_at: string }>>}
 */
export async function listAnswers(db, { brandId, units, platforms, fromDay, toDay }) {
  const replaced = new Set(
    must(
      await db.rpc('prompt_results_superseded', {
        p_brand_id: brandId,
        p_day_from: fromDay,
        p_day_to: toDay,
      }),
      'replaced answers',
    ),
  );
  const wanted = new Set(units);
  const promptIds = [...new Set(units.map((id) => readUnit(id).promptId))];
  const count = new Map();
  const list = [];
  for (const ids of chunks(promptIds, CHUNK)) {
    for (let from = 0; ; from += PAGE) {
      let query = db
        .from('prompt_results')
        .select('id, prompt_id, region, platform, created_at')
        .eq('brand_id', brandId)
        .in('prompt_id', ids)
        .gte('created_at', `${fromDay}T00:00:00Z`)
        .lte('created_at', `${toDay}T23:59:59.999Z`);
      if (platforms.length) query = query.in('platform', platforms);
      const rows = must(
        await query
          .order('created_at', { ascending: false })
          .order('id')
          .range(from, from + PAGE - 1),
        'answers',
      );
      for (const row of rows) {
        const unit = unitId(row.prompt_id, row.region);
        const key = `${unit} ${row.platform}`;
        const had = count.get(key) ?? 0;
        if (!wanted.has(unit) || replaced.has(row.id) || had >= ANSWERS_PER_PROMPT) continue;
        count.set(key, had + 1);
        list.push(row);
      }
      if (rows.length < PAGE) break;
    }
  }
  return list;
}

/** The answers in batches, with their text; an empty one is no answer. */
export async function* answerBatches(db, { brandId, list }) {
  for (const part of chunks(list, CHUNK)) {
    const rows = must(
      await db
        .from('prompt_results')
        .select('id, prompt_id, region, platform, created_at, response, citations')
        .eq('brand_id', brandId)
        .in(
          'id',
          part.map((a) => a.id),
        ),
      'answers',
    );
    yield { size: part.length, rows: rows.filter((r) => r.response?.trim()) };
  }
}
