import type { dbClient } from '@/lib/supabase/scoped';
import { promptOriginsFrom, type PromptOrigins } from '@/lib/prompt-origin';

/**
 * Where each of a brand's prompts was added from (brand_prompt_sources,
 * 00751), through the member's session: the function checks brand access.
 * Read only while the Source column or its filter is on. Null on a database
 * without the function yet, and for a brand the caller can't read: the
 * column then shows a dash.
 */
export async function readBrandPromptOrigins(
  supabase: Awaited<ReturnType<typeof dbClient>>,
  brandId: string,
): Promise<PromptOrigins | null> {
  const { data, error } = await supabase.rpc('brand_prompt_sources', { p_brand_id: brandId });
  if (error?.code === 'PGRST202') return null;
  if (error) throw new Error(error.message);
  return data ? promptOriginsFrom(data) : null;
}
