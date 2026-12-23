/**
 * How many candidates each data source has for Find New Prompts' source menu
 * (owner, 2026-12-24): what a list from that source alone would be written
 * from, after the tracked prompts and the waiting suggestions are left out.
 * Reads only stored data: no model call, no page read, no look-up elsewhere.
 * A source whose count can't be read is null, so the menu shows none.
 */

import { countGaSuggestionCandidates } from './ga-suggestions.js';
import { countGscSuggestionCandidates } from './gsc-suggestions.js';
import { getFollowUpSuggestionCandidates } from './follow-up-suggestions.js';
import { allBrandPromptTexts, getFanoutSuggestionCandidates } from './fanout-suggestions.js';
import { waitingSuggestionTexts } from './prompt-suggestion-refresh.js';
import { logger } from './logger.js';

/** Follow-up questions counted at most: more than any list takes. */
const FOLLOW_UPS_COUNTED = 5000;

/**
 * @param {string} brandId
 * @returns {Promise<{ gsc: number | null, ga: number | null, fanout: number | null, followUp: number | null }>}
 */
export async function suggestionSourceCounts(brandId) {
  const [trackedTexts, waitingTexts] = await Promise.all([
    allBrandPromptTexts(brandId),
    waitingSuggestionTexts(brandId),
  ]);
  const counted = (label, read) =>
    read().catch((err) => {
      logger.warn({ err, brandId, source: label }, '[suggestion-source-counts] not counted');
      return null;
    });
  const [gsc, ga, fanout, followUp] = await Promise.all([
    counted('gsc', () => countGscSuggestionCandidates(brandId, trackedTexts)),
    counted('ga', () => countGaSuggestionCandidates(brandId)),
    counted(
      'fanout',
      async () =>
        (await getFanoutSuggestionCandidates(brandId, { trackedTexts, waitingTexts })).length,
    ),
    // Never throws: a failure reads as none.
    counted(
      'follow_up',
      async () =>
        (
          await getFollowUpSuggestionCandidates(brandId, trackedTexts, {
            limit: FOLLOW_UPS_COUNTED,
          })
        ).length,
    ),
  ]);
  return { gsc, ga, fanout, followUp };
}
