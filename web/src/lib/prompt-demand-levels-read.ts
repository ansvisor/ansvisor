import type { SupabaseClient } from '@supabase/supabase-js';
import type { DemandLevel } from '@/lib/prompt-demand';

/** Rows per request: PostgREST's own cap. */
const PAGE = 1000;

/**
 * Each prompt's measured Demand level (prompt_demand.level, PROMPT-014), by
 * prompt id, for Tracked Prompts' Demand column (lib/prompt-demand-level.ts).
 * Read with the signed-in member's own client: the table's RLS lets a
 * brand's members read its rows, and no others. Prompts with no level yet
 * are left out. A read that fails is logged and gives no levels at all, so
 * the column ranks the prompts by their Google searches alone.
 */
export async function readMeasuredDemandLevels(
  client: SupabaseClient,
  brandId: string,
): Promise<Record<string, DemandLevel>> {
  const levels: Record<string, DemandLevel> = {};
  try {
    for (let from = 0; ; from += PAGE) {
      const { data, error } = await client
        .from('prompt_demand')
        .select('prompt_id, level')
        .eq('brand_id', brandId)
        .not('level', 'is', null)
        .order('prompt_id')
        .range(from, from + PAGE - 1);
      if (error) throw new Error(error.message);
      const rows = (data ?? []) as { prompt_id: string; level: DemandLevel }[];
      for (const row of rows) levels[row.prompt_id] = row.level;
      if (rows.length < PAGE) break;
    }
  } catch (err) {
    console.error('[prompts] demand levels read failed; ranking by searches alone', err);
    return {};
  }
  return levels;
}
