/**
 * Reads a brand's other names (brand-aliases.js, 00575) for tracking, from the
 * brand's row: never from the browser.
 */

import supabaseAdmin from '../config/supabase.js';
import { cleanBrandAliases } from './brand-aliases.js';
import logger from './logger.js';

/** A database without brands.aliases yet (the API deployed ahead of 00575). */
const missingColumn = (error) =>
  (error?.code === '42703' || error?.code === 'PGRST204') &&
  String(error.message ?? '').includes('aliases');

/**
 * The brand's other names; none for a brand without, before 00575, or when
 * they can't be read: the brand is then matched by its name alone, as before.
 * Never throws.
 */
export async function readBrandAliases(brandId) {
  if (!brandId) return [];
  try {
    const { data, error } = await supabaseAdmin
      .from('brands')
      .select('aliases')
      .eq('id', brandId)
      .maybeSingle();
    if (error) {
      if (!missingColumn(error)) logger.warn({ err: error, brandId }, 'brand aliases unread');
      return [];
    }
    return cleanBrandAliases(data?.aliases);
  } catch (err) {
    logger.warn({ err, brandId }, 'brand aliases unread');
    return [];
  }
}
