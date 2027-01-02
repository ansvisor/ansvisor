/**
 * A brand's active prompts for a tracking run, read in pages.
 *
 * PostgREST returns at most `max_rows` (1,000) rows per request, so one plain
 * `select` silently dropped every prompt past the first 1,000 and those
 * prompts were never asked. Prompts are read 1,000 at a time in id order until
 * a short page, and a run of chosen prompts reads them in id slices so the
 * `.in()` filter stays well inside the URL limit.
 */
import { chunkIds } from './chunked-in.js';

/** Rows per request: PostgREST's `max_rows`. */
export const PROMPTS_PAGE = 1000;

/** Every row `build` gives, PROMPTS_PAGE at a time, in id order. */
async function readPages(build) {
  const rows = [];
  for (let from = 0; ; from += PROMPTS_PAGE) {
    const { data, error } = await build()
      .order('id', { ascending: true })
      .range(from, from + PROMPTS_PAGE - 1);
    if (error) return { data: null, error };
    rows.push(...(data ?? []));
    if (!data || data.length < PROMPTS_PAGE) return { data: rows, error: null };
  }
}

/**
 * The active prompts in `setIds`: all of them, one (`promptId`) or a chosen
 * few (`promptIds`). Returns supabase-js's `{ data, error }` shape.
 *
 * @param {object} client a supabase-js client
 * @param {string[]} setIds the brand's prompt set ids
 * @param {{ promptId?: string, promptIds?: string[], columns?: string }} [which]
 *   `columns`: the select's columns, '*' unless the caller needs a few (a
 *   route that names the prompts reads only those)
 */
export async function readActivePrompts(
  client,
  setIds,
  { promptId, promptIds, columns = '*' } = {},
) {
  const base = () =>
    client.from('prompts').select(columns).in('prompt_set_id', setIds).eq('is_active', true);

  if (promptId) return readPages(() => base().eq('id', promptId));

  if (promptIds && promptIds.length > 0) {
    const rows = [];
    for (const chunk of chunkIds(promptIds)) {
      const { data, error } = await readPages(() => base().in('id', chunk));
      if (error) return { data: null, error };
      rows.push(...data);
    }
    return { data: rows, error: null };
  }

  return readPages(base);
}
