/**
 * "Data ready" webhook (Scale PR 19): when a brand's full tracking run is
 * stamped (run-settlement.js), its webhooks subscribed to
 * `tracking_run.completed` hear about it, so a customer's pipeline can pull
 * the day's answers from the API (`GET /api/v1/answers`) right away instead
 * of polling for them.
 *
 * Fired only for a stamp that landed: a run discarded below the stamp ratio,
 * or superseded, sends nothing. Opt-in like `content_draft.sent`: no webhook
 * receives it until someone ticks it. Best-effort: never throws, so the stamp
 * it follows is never undone.
 */

import supabaseAdmin from '../config/supabase.js';
import { logger } from './logger.js';
import { dispatchBrandWebhook } from './webhook-dispatch.js';

export const TRACKING_RUN_COMPLETED = 'tracking_run.completed';

/** The payload sent, kept apart so its shape is tested on its own. */
export function trackingRunPayload(brand, run) {
  return {
    event: TRACKING_RUN_COMPLETED,
    brand: { id: brand.id, name: brand.name },
    run: {
      id: run.id,
      source: run.source ?? null,
      // The UTC day the run started on: the `date_from` to read its answers by.
      date: String(run.startedAt).slice(0, 10),
      started_at: run.startedAt,
      completed_at: run.completedAt,
      result_count: run.resultCount,
    },
  };
}

export async function sendTrackingRunWebhook({
  brandId,
  runId,
  source,
  startedAt,
  completedAt,
  resultCount,
}) {
  try {
    const { data: brand, error } = await supabaseAdmin
      .from('brands')
      .select('id, name')
      .eq('id', brandId)
      .maybeSingle();
    if (error || !brand) return { sent: 0, failed: 0 };
    return await dispatchBrandWebhook(
      brandId,
      trackingRunPayload(brand, { id: runId, source, startedAt, completedAt, resultCount }),
    );
  } catch (err) {
    logger.warn({ err, brandId, runId }, 'tracking run webhook failed');
    return { sent: 0, failed: 0 };
  }
}
