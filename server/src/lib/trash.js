/**
 * Trash (#4240, 00797): a deleted prompt, topic or draft is kept 30 days,
 * away from every table the app reads. The daily run deletes for good the
 * ones past their day.
 */
import supabaseAdmin from '../config/supabase.js';
import { logger } from './logger.js';

/** Items deleted for good per call: a prompt's holds its whole history. */
export const TRASH_PURGE_BATCH = 20;
/** Calls per daily run at most; the rest waits a day. */
export const MAX_TRASH_PURGE_CALLS = 200;

/**
 * The daily purge of expired items, TRASH_PURGE_BATCH a call (00797
 * trash_purge), so no one DELETE runs into the statement timeout. Stops when
 * a call deletes fewer than a batch.
 */
export async function purgeTrash() {
  for (let call = 0; call < MAX_TRASH_PURGE_CALLS; call++) {
    const { data, error } = await supabaseAdmin.rpc('trash_purge', { p_limit: TRASH_PURGE_BATCH });
    if (error) {
      logger.warn({ err: error }, '[trash] purge failed');
      return;
    }
    if ((data ?? 0) < TRASH_PURGE_BATCH) return;
  }
  logger.warn(
    { calls: MAX_TRASH_PURGE_CALLS },
    '[trash] purge stopped early; the rest goes tomorrow',
  );
}
