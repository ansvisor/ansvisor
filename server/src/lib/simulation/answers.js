/**
 * The answers a simulation run reads: the brand's own, to its chosen prompts
 * on its chosen platforms, over the last days. First only which ones, then
 * their text a batch at a time, so a large brand's never sit in memory whole.
 */

const PAGE = 1000;
/** Ids in one read: they travel in the address. */
const CHUNK = 50;
/** Answers a prompt gives a run on one platform, at most: the latest. */
export const ANSWERS_PER_PROMPT = 7;

const chunks = (list, size) =>
  Array.from({ length: Math.ceil(list.length / size) }, (_, i) =>
    list.slice(i * size, (i + 1) * size),
  );

const must = ({ data, error }, what) => {
  if (error) throw new Error(`simulation: ${what} not read: ${error.message}`);
  return data ?? [];
};

/**
 * Which answers: the latest of each prompt on each platform, without the ones
 * a later answer replaced on its day.
 *
 * @returns {Promise<Array<{ id: string, prompt_id: string, platform: string, created_at: string }>>}
 */
export async function listAnswers(db, { brandId, promptIds, platforms, fromDay, toDay }) {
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
  const count = new Map();
  const list = [];
  for (const ids of chunks(promptIds, CHUNK)) {
    for (let from = 0; ; from += PAGE) {
      let query = db
        .from('prompt_results')
        .select('id, prompt_id, platform, created_at')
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
        const key = `${row.prompt_id} ${row.platform}`;
        const had = count.get(key) ?? 0;
        if (replaced.has(row.id) || had >= ANSWERS_PER_PROMPT) continue;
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
        .select('id, prompt_id, platform, created_at, response, citations')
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
