/**
 * A brand's language (`brands.language`), read once where an action's tasks
 * are planned: their titles and specs are written in it (tasks/language.js).
 */

import supabaseAdmin from '../../config/supabase.js';

/**
 * The brand's language as stored ('tr', 'de'), or null when it can't be
 * read: the tasks are then written in English, as before, rather than not
 * at all.
 */
export async function brandLanguage(brandId) {
  try {
    const { data, error } = await supabaseAdmin
      .from('brands')
      .select('language')
      .eq('id', brandId)
      .maybeSingle();
    if (error) return null;
    return typeof data?.language === 'string' ? data.language : null;
  } catch {
    return null;
  }
}
