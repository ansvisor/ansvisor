import supabaseAdmin from '../../config/supabase.js';
import { weekRivals } from './rivals.js';

/**
 * The database reads behind the Rivals parts (rivals.js), apart so the
 * renderers stay free of the client.
 */

/**
 * The open "Recover ground lost to …" action for a competitor that passed the
 * brand (rule R07, from its competitor_crossed signal); null when there is none
 * yet. Both ids come from our own rows, never from a model.
 */
export async function recoverActionId(brandId, competitorId) {
  if (!competitorId) return null;
  const { data, error } = await supabaseAdmin
    .from('signals')
    .select('action_id')
    .eq('brand_id', brandId)
    .eq('dedup_key', `competitor_crossed:${competitorId}`)
    .in('status', ['new', 'acknowledged'])
    .not('action_id', 'is', null)
    .order('last_detected_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data?.action_id ?? null;
}

/** A weekly pulse's passes with the Recover action for the widest one (best-effort). */
export async function readRivals(brandId, metrics) {
  const rivals = weekRivals(metrics);
  let recover = null;
  if (rivals.passedYou.length) {
    try {
      recover = await recoverActionId(brandId, rivals.passedYou[0].id);
    } catch {
      recover = null;
    }
  }
  return { ...rivals, recoverActionId: recover };
}
