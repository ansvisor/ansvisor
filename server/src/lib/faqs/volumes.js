import supabaseAdmin from '../../config/supabase.js';

/**
 * The Google searches already measured for a brand (Content › FAQs, #3867):
 * its prompts' keywords and their monthly volumes (prompt_volumes). Nothing
 * is looked up here: a question none of them asks shows no volume.
 */

const PAGE = 1000;
const MAX_ROWS = 5000;

/** @returns {Promise<{ query: string, volume: number }[]>} the most searched first */
export async function storedSearches(
  brandId,
  { locationCode, languageCode, db = supabaseAdmin } = {},
) {
  const volumes = new Map();
  for (let from = 0; from < MAX_ROWS; from += PAGE) {
    const { data, error } = await db
      .from('prompt_volumes')
      .select(
        'google_volumes, location_code, language_code, prompts!inner(prompt_sets!inner(brand_id))',
      )
      .eq('prompts.prompt_sets.brand_id', brandId)
      .order('id')
      .range(from, from + PAGE - 1);
    if (error) throw new Error(`prompt_volumes read: ${error.message}`);
    for (const row of data ?? []) {
      // Another market's volume isn't this brand's.
      if ((row.location_code ?? null) !== (locationCode || null)) continue;
      if ((row.language_code ?? null) !== (languageCode || null)) continue;
      for (const [query, volume] of Object.entries(row.google_volumes ?? {})) {
        if (volume > 0) volumes.set(query, Math.max(volume, volumes.get(query) ?? 0));
      }
    }
    if ((data ?? []).length < PAGE) break;
  }
  return [...volumes]
    .map(([query, volume]) => ({ query, volume }))
    .sort((a, b) => b.volume - a.volume);
}
