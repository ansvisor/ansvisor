/**
 * The Google keyword behind a suggestion, with its searches a month, on a
 * brand's first list (owner, 2026-12-27): someone new sees that people
 * really search for what the questions are about. The model names a keyword
 * with each prompt it writes; Google's figure for the brand's country decides
 * which are shown, so a keyword nobody searches says nothing. One lookup for
 * the whole list, and only for the first list.
 */

import supabaseAdmin from '../config/supabase.js';
import { getSearchVolumes, isDataForSeoConfigured } from './dataforseo.js';
import { languageToCode, regionToLocationCode } from './dataforseo-codes.js';
import { cleanKeywords } from './prompt-data-sets.js';

/** Searches a month a keyword needs to be shown: fewer say little. */
export const MIN_SEARCHES = 50;
/** The list doesn't wait longer than this for Google's figures. */
export const LOOKUP_TIMEOUT_MS = 12_000;

/** Whether this list is the brand's first: it never had a suggestion, taken or not. */
export async function isFirstList(brandId) {
  const { data, error } = await supabaseAdmin
    .from('prompt_suggestions')
    .select('id')
    .eq('brand_id', brandId)
    .limit(1);
  return !error && (data ?? []).length === 0;
}

/** Whether the list being written names keywords. Never throws. */
export async function namesKeywords(brandId) {
  if (!isDataForSeoConfigured()) return false;
  return isFirstList(brandId).catch(() => false);
}

/** The rule the model gets for it. */
export const keywordRule = (langName) =>
  `- keyword: the short Google search behind the prompt, 1-4 words in ${langName}, as most people type it ("running shoes for women"). A common search on the prompt's own subject, never a brand name. Vary them: no keyword on more than two prompts.`;

/**
 * Each list row with the keyword the model named for it and Google's searches,
 * on the rows no other source is behind: `entries` are { row, keyword }. The
 * same keyword goes to one row only. Rows are changed in place; a
 * failed or late lookup leaves them as they are.
 */
export async function addKeywordSearches(
  entries,
  { brand, log, lookup = getSearchVolumes, timeoutMs = LOOKUP_TIMEOUT_MS },
) {
  const wanted = entries
    .map(({ row, keyword }) => ({ row, keyword: cleanKeywords([keyword])[0] }))
    .filter((e) => e.keyword && e.row.source === 'llm');
  if (!wanted.length) return;
  const region = brand?.region?.split('-')[0] ?? null;
  const locationCode = region ? regionToLocationCode(region) : undefined;
  // Without the country the figure would be the whole world's.
  if (!locationCode) return;

  let volumes;
  let timer;
  try {
    volumes = await Promise.race([
      lookup([...new Set(wanted.map((e) => e.keyword))], {
        locationCode,
        languageCode: brand.language ? languageToCode(brand.language) : undefined,
      }),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error('keyword lookup took too long')), timeoutMs);
      }),
    ]);
  } catch (err) {
    log.warn({ err }, 'first suggestions: keyword searches not read');
    return;
  } finally {
    clearTimeout(timer);
  }

  const shown = new Set();
  for (const { row, keyword } of wanted) {
    const searches = volumes[keyword]?.volume ?? 0;
    if (searches < MIN_SEARCHES || shown.has(keyword)) continue;
    shown.add(keyword);
    row.source_data = { keyword, searches, region };
  }
}
