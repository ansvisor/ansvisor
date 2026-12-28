/**
 * One answer's sentiment: how it treats our brand and each tracked
 * competitor it names, from ONE model call (sentiment.js
 * analyzeAnswerSentimentAI), never one per competitor. Shared by the Cloro
 * result handler and the tracking worker's two paths, so every answer is read
 * the same way.
 *
 *   - Our brand is read when the answer names it and staff left its
 *     sentiment on (unanalysedSentiment, 00622), as before.
 *   - The competitors it names are read in the same call. With the brand's
 *     sentiment off, none is. With RIVAL_SENTIMENT_ONLY_WITH_BRAND=true, only
 *     in answers that also name the brand, so no call is added for an answer
 *     that names competitors alone.
 *   - An answer naming no competitor is read exactly as before
 *     (analyzeSentimentAI), the same prompt and model.
 *
 * Never throws: a failed analysis saves the brand neutral and gives no
 * competitor a verdict, and is counted (sentiment-failures.js).
 */

import { analyzeSentimentAI, analyzeAnswerSentimentAI } from './ai-tracker.js';
import { namedCompetitors, unanalysedSentiment } from './response-parser.js';
import { noteSentimentResult } from './sentiment-failures.js';

/** Whether competitors are read only in answers that also name the brand. */
export function rivalsOnlyWithBrand(env = process.env) {
  return String(env.RIVAL_SENTIMENT_ONLY_WITH_BRAND ?? '').toLowerCase() === 'true';
}

/**
 * The competitors the answer's analysis reads: those it names, unless the
 * brand's sentiment is off, or the answer doesn't name the brand and the
 * server reads competitors only beside it.
 */
export function rivalsToRead(text, brandInfo, competitors, mentionCount, env = process.env) {
  if (brandInfo?.sentimentEnabled === false) return [];
  if (mentionCount <= 0 && rivalsOnlyWithBrand(env)) return [];
  return namedCompetitors(text, competitors ?? [], brandInfo);
}

/**
 * @param {object} args
 * @param {string} args.text - the answer
 * @param {string} args.brandId
 * @param {{ brandName: string, domains: string[], aliases?: string[], sentimentEnabled?: boolean }} args.brandInfo
 * @param {Array<{ id: string, name: string, domain?: string }>} args.competitors
 * @param {number} args.mentionCount - countBrandMentions'
 * @returns {Promise<{ sentimentResult: { sentiment: string, confidence: number, reason: string }, rivalSentiments: Map<string, { sentiment: string, reason?: string }> | null }>}
 */
export async function answerSentiment({ text, brandId, brandInfo, competitors, mentionCount }) {
  const unanalysed = unanalysedSentiment(mentionCount, brandInfo);
  const rivals = rivalsToRead(text, brandInfo, competitors, mentionCount);

  if (rivals.length === 0) {
    if (unanalysed) return { sentimentResult: unanalysed, rivalSentiments: null };
    const sentimentResult = await analyzeSentimentAI(
      text,
      brandInfo.brandName,
      brandInfo.domains,
      brandInfo.aliases,
    );
    noteSentimentResult(brandId, sentimentResult);
    return { sentimentResult, rivalSentiments: null };
  }

  const read = await analyzeAnswerSentimentAI(text, brandInfo, {
    analyseBrand: !unanalysed,
    rivals,
  });
  if (unanalysed) {
    // Competitors only: counted on the server's tally, not as the brand's
    // answers saved neutral.
    noteSentimentResult(null, read);
    return { sentimentResult: unanalysed, rivalSentiments: read.rivals };
  }
  noteSentimentResult(brandId, read.brand);
  return { sentimentResult: read.brand, rivalSentiments: read.rivals };
}
