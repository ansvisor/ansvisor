import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/types/supabase';

/** Prompts one read looks at: PostgREST's row cap. A bigger brand takes several. */
const PAGE = 1000;
/** Reads at most, past any plan's prompts, so a loop always ends. */
const MAX_PAGES = 100;

/**
 * The brand's active prompts with no answers yet (Track now on Tracked
 * Prompts): the same question the API's GET /api/tracking/unanalyzed answers,
 * asked of the database the cheap way. Each active prompt is joined to at
 * most one of its answers (`prompt_results`, by its prompt_id index, scoped
 * to the brand), so the read costs one index probe a prompt, never the
 * prompts' result rows. A brand past 1,000 prompts is read a page at a time,
 * by id, so its count is whole. The unanalyzed route reads those rows for every
 * active prompt, and its 1,000-row cap cut a big brand's list short.
 *
 * Read through `supabase`, the member's RLS-scoped client: another
 * organisation's brand has no prompts here.
 */
export async function readUnansweredPromptIds(
  supabase: SupabaseClient<Database>,
  brandId: string,
): Promise<string[]> {
  const unanswered: string[] = [];
  let after: string | null = null;
  for (let page = 0; page < MAX_PAGES; page += 1) {
    let query = supabase
      .from('prompts')
      .select('id, prompt_sets!inner(brand_id), prompt_results(id)')
      .eq('prompt_sets.brand_id', brandId)
      .eq('is_active', true)
      .eq('prompt_results.brand_id', brandId)
      .limit(1, { referencedTable: 'prompt_results' });
    if (after) query = query.gt('id', after);
    const { data, error } = await query.order('id').limit(PAGE);
    if (error) throw new Error(error.message);
    const rows = (data ?? []) as unknown as { id: string; prompt_results: unknown[] | null }[];
    for (const row of rows) if (!row.prompt_results?.length) unanswered.push(row.id);
    if (rows.length < PAGE) break;
    after = rows[rows.length - 1].id;
  }
  return unanswered;
}
