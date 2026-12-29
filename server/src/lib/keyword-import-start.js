import supabaseAdmin from '../config/supabase.js';
import { ROUNDS_PER_DAY } from './keyword-groups.js';

/** What starts a keyword import's work: its status moved on, and its round counted. */

const DAY_MS = 24 * 3600 * 1000;

/** Counts a round toward the brand's day: its id; null past ROUNDS_PER_DAY. */
export async function claimRound(imp) {
  const { count, error } = await supabaseAdmin
    .from('keyword_import_rounds')
    .select('id', { count: 'exact', head: true })
    .eq('brand_id', imp.brand_id)
    .gte('started_at', new Date(Date.now() - DAY_MS).toISOString());
  if (error) throw error;
  if ((count ?? 0) >= ROUNDS_PER_DAY) return null;
  const { data, error: insertError } = await supabaseAdmin
    .from('keyword_import_rounds')
    .insert({ import_id: imp.id, brand_id: imp.brand_id })
    .select('id')
    .single();
  if (insertError) throw insertError;
  return data.id;
}

/** Gives a round back that wrote nothing. */
export async function returnRound(id) {
  await supabaseAdmin.from('keyword_import_rounds').delete().eq('id', id);
}

/**
 * Moves the import from one status to the next as its work starts; false
 * when another click moved it first, so no work runs twice.
 */
export async function begin(imp, from, to) {
  const startedAt = new Date().toISOString();
  const { data, error } = await supabaseAdmin
    .from('keyword_imports')
    .update({ status: to, work_started_at: startedAt, stop_reason: null, updated_at: startedAt })
    .eq('id', imp.id)
    .eq('status', from)
    .select('id');
  if (error) throw error;
  return (data ?? []).length > 0;
}

/** Back to waiting: its round never started. */
export async function backToReady(imp) {
  await supabaseAdmin
    .from('keyword_imports')
    .update({ status: 'ready', work_started_at: null })
    .eq('id', imp.id);
}
