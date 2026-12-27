/**
 * Keeps which answers likely mean something else with the brand's name
 * (prompt_result_name_notes, 00750; #3533). One small row per flagged answer,
 * none for the others, so the app counts them without reading every answer's
 * entities. Best effort: the answer is stored already, and a note that fails
 * to save (or an API deployed before the table) must never fail it.
 */
import supabaseAdmin from '../config/supabase.js';
import { nameConfusion } from './brand-confusion.js';
import { logger } from './logger.js';

export async function saveNameNote({
  promptResultId,
  promptId,
  brandId,
  createdAt,
  aiResponse,
  mentionCount,
  brandInfo,
}) {
  try {
    const found = nameConfusion({
      entities: aiResponse.entities,
      citations: aiResponse.citations,
      text: aiResponse.text,
      mentionCount,
      brand: brandInfo,
    });
    if (!found) return false;
    const { error } = await supabaseAdmin.from('prompt_result_name_notes').upsert(
      {
        prompt_result_id: promptResultId,
        prompt_id: promptId,
        brand_id: brandId,
        reason: found.reason,
        host: found.host,
        created_at: createdAt,
      },
      { onConflict: 'prompt_result_id', ignoreDuplicates: true },
    );
    if (error) throw error;
    return true;
  } catch (err) {
    logger.warn({ err: err?.message, promptResultId }, '[name-notes] note not saved');
    return false;
  }
}
