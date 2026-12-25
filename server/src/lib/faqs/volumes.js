import supabaseAdmin from '../../config/supabase.js';
import { getSearchVolumes, isDataForSeoConfigured } from '../dataforseo.js';
import { logger } from '../logger.js';
import { withRetry } from '../retry.js';
import { selectInChunks } from '../chunked-in.js';

/**
 * Google's monthly searches for phrases (Content › FAQs, #3867). A request
 * costs the same for one phrase as for a thousand, so a whole run's phrases
 * go in one, and what comes back is kept 30 days (faq_keyword_volumes).
 */

export const VOLUME_DAYS = 30;
const MAX_KEYWORDS_PER_REQUEST = 1000;
const WRITE_CHUNK = 500;

/**
 * @param {string[]} keywords as keywordText gives them
 * @returns {Promise<Map<string, number>>} the measured ones only: a phrase
 *   that couldn't be looked up isn't in the map, and gets no volume
 */
export async function keywordVolumes(
  keywords,
  { locationCode, languageCode, db = supabaseAdmin, fetchVolumes = getSearchVolumes } = {},
) {
  const wanted = [...new Set(keywords.filter(Boolean))];
  const found = new Map();
  if (!wanted.length) return found;
  const location = locationCode ?? 0;
  const language = languageCode ?? '';
  const since = new Date(Date.now() - VOLUME_DAYS * 86_400_000).toISOString();
  const { data, error } = await selectInChunks(wanted, (chunk) =>
    db
      .from('faq_keyword_volumes')
      .select('keyword, volume')
      .eq('location_code', location)
      .eq('language_code', language)
      .gte('fetched_at', since)
      .in('keyword', chunk),
  );
  if (error) throw new Error(`faq_keyword_volumes read: ${error.message}`);
  for (const row of data ?? []) found.set(row.keyword, row.volume);

  const missing = wanted.filter((k) => !found.has(k));
  if (!missing.length || (fetchVolumes === getSearchVolumes && !isDataForSeoConfigured())) {
    return found;
  }
  for (let i = 0; i < missing.length; i += MAX_KEYWORDS_PER_REQUEST) {
    const chunk = missing.slice(i, i + MAX_KEYWORDS_PER_REQUEST);
    let volumes;
    try {
      volumes = await withRetry(() => fetchVolumes(chunk, { locationCode, languageCode }), {
        attempts: 2,
        label: 'faq keyword volumes',
      });
    } catch (err) {
      // The questions go on without volumes rather than not at all.
      logger.warn({ err: { message: err?.message } }, '[faqs] keyword volumes not read');
      continue;
    }
    const rows = [];
    for (const keyword of chunk) {
      const volume = volumes[keyword]?.volume;
      if (!Number.isFinite(volume)) continue;
      found.set(keyword, volume);
      rows.push({
        keyword,
        location_code: location,
        language_code: language,
        volume: Math.round(volume),
        fetched_at: new Date().toISOString(),
      });
    }
    for (let j = 0; j < rows.length; j += WRITE_CHUNK) {
      const { error: kept } = await db
        .from('faq_keyword_volumes')
        .upsert(rows.slice(j, j + WRITE_CHUNK), {
          onConflict: 'keyword,location_code,language_code',
        });
      if (kept) logger.warn({ err: kept }, '[faqs] keyword volumes not kept');
    }
  }
  return found;
}
