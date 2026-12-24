/**
 * Answer text retention (Scale PR 15, 00641): an AI answer's full text is
 * kept for 13 months, then emptied. The row stays, with its scores, counts,
 * mentions and citations, so trends and totals never change.
 *
 * Nightly, on Ansvisor Cloud only (a self-hosted install keeps its data as it
 * likes). Brand by brand, a small batch at a time, so no statement is ever
 * large; a brand with more to do than one night allows carries on the next.
 * Idempotent: an emptied answer is never picked again.
 */

import supabaseAdmin from '../config/supabase.js';
import { logger } from './logger.js';

export const ANSWER_TEXT_MONTHS = 13;

/**
 * The cut-off: 13 months ago, less a day, so the database's own check (13
 * months to the second, on its clock) never refuses it.
 */
export function retentionCutoff(now = new Date()) {
  const before = new Date(now);
  before.setUTCMonth(before.getUTCMonth() - ANSWER_TEXT_MONTHS);
  before.setUTCDate(before.getUTCDate() - 1);
  return before;
}

/**
 * Empties old answer text for every brand. Answers { brands, cleared }.
 * @param {{ now?: Date, batch?: number, maxBatchesPerBrand?: number }} [options]
 */
export async function clearOldAnswerText({
  now = new Date(),
  batch = 2000,
  maxBatchesPerBrand = 25,
} = {}) {
  const before = retentionCutoff(now).toISOString();
  const { data: brands, error } = await supabaseAdmin.from('brands').select('id').order('id');
  if (error) throw new Error(`answer retention could not list brands: ${error.message}`);

  let cleared = 0;
  let touched = 0;
  for (const { id } of brands ?? []) {
    let brandCleared = 0;
    for (let i = 0; i < maxBatchesPerBrand; i++) {
      const { data, error: rpcError } = await supabaseAdmin.rpc('clear_old_answer_text', {
        p_brand_id: id,
        p_before: before,
        p_limit: batch,
      });
      if (rpcError) {
        // One brand's failure never stops the others; tomorrow tries again.
        logger.warn({ err: rpcError, brandId: id }, '[answer-retention] brand failed');
        break;
      }
      const count = Number(data) || 0;
      brandCleared += count;
      if (count < batch) break;
    }
    if (brandCleared > 0) touched++;
    cleared += brandCleared;
  }
  if (cleared > 0)
    logger.info({ brands: touched, cleared }, '[answer-retention] old answer text emptied');
  return { brands: touched, cleared };
}
