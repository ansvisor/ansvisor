import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/types/supabase';
import { readCitationPositionRows, type CitationPositionRow } from '@/lib/citation-position';

/**
 * Reads citation_position_summary (00662): each platform's (and, `byPrompt`,
 * each prompt and platform's) cited answers and rank sums over the window,
 * and over the period before it from `prevFrom`. Through the client given:
 * the member's session, where the function checks brand access, or the
 * service role after the caller's own brand check.
 *
 * A database before 00662 has no function: no rows, so every figure reads —.
 */
export async function readCitationPositions(
  supabase: SupabaseClient<Database>,
  args: {
    brandId: string;
    from: string;
    to: string;
    prevFrom?: string | null;
    /** Model slugs (the Citations page's platform filter). */
    models?: string[] | null;
    regions?: string[] | null;
    promptIds?: string[] | null;
    byPrompt?: boolean;
  },
): Promise<CitationPositionRow[]> {
  const { data, error } = await supabase.rpc('citation_position_summary', {
    p_brand_id: args.brandId,
    p_from: args.from,
    p_to: args.to,
    p_prev_from: args.prevFrom ?? undefined,
    p_models: args.models && args.models.length > 0 ? args.models : undefined,
    p_regions: args.regions && args.regions.length > 0 ? args.regions : undefined,
    p_prompt_ids: args.promptIds ?? undefined,
    p_by_prompt: args.byPrompt ?? false,
  });
  if (error?.code === 'PGRST202') return [];
  if (error) throw new Error(error.message);
  return readCitationPositionRows(data);
}
