import crypto from 'node:crypto';
import supabaseAdmin from '../config/supabase.js';
import { logger } from './logger.js';
import { postJson } from './safe-post.js';

/**
 * Webhook delivery history (#3468, 00681). A send to a brand's webhook goes
 * through deliverWebhook(), which posts it as before (postJson) and keeps a
 * row of it: the event, the status or error, the time it took, the body sent
 * and the start of the answer. Recording never fails a send.
 *
 * Every request carries X-Ansvisor-Delivery: the send's id, or for a resend
 * the id of the first send it repeats, so a receiver can drop duplicates.
 */

export const DELIVERY_HEADER = 'X-Ansvisor-Delivery';

/** How much of the answer is kept with a send. */
export const RESPONSE_EXCERPT_CHARS = 2000;

/** A body over this many bytes is sent but not kept, so it can't be resent. */
export const MAX_STORED_PAYLOAD_BYTES = 512 * 1024;

/** The address's host only: the path of some workflow URLs is itself a key. */
export function webhookHost(address) {
  try {
    return new URL(address).host || null;
  } catch {
    return null;
  }
}

/** Why a send got no answer, in a line: the network error's code when there is one. */
function errorText(err) {
  const message = err?.message || 'Request failed';
  return typeof err?.errno === 'string' && err.errno ? `${message} (${err.errno})` : message;
}

/**
 * Keeps one send. Errors are logged, never thrown: the send has happened.
 * @param {object} row
 */
export async function recordWebhookDelivery(row) {
  try {
    const { error } = await supabaseAdmin.rpc('record_webhook_delivery', {
      p_id: row.id,
      p_brand_id: row.brandId,
      p_webhook_config_id: row.configId ?? null,
      p_event: row.event,
      p_url_host: row.urlHost ?? null,
      p_status_code: row.statusCode ?? null,
      p_error: row.error ?? null,
      p_duration_ms: row.durationMs ?? null,
      p_payload:
        Buffer.byteLength(row.payload ?? '', 'utf8') <= MAX_STORED_PAYLOAD_BYTES
          ? row.payload
          : null,
      p_response_excerpt: row.responseExcerpt ?? null,
      p_redelivery_of: row.redeliveryOf ?? null,
      p_requested_by: row.requestedBy ?? null,
    });
    if (error) throw new Error(error.message);
  } catch (err) {
    logger.warn(
      { err, brandId: row.brandId, event: row.event },
      'webhook delivery could not be recorded',
    );
  }
}

/**
 * Posts a body to a webhook config and records the send.
 *
 * @param {object} args
 * @param {string} args.brandId
 * @param {{ id: string, webhook_url: string, webhook_secret?: string | null }} args.config
 * @param {string} args.event
 * @param {string} args.body - the JSON body, as sent
 * @param {string} [args.redeliveryOf] - the first send this one repeats
 * @param {string} [args.requestedBy] - who resent it
 * @param {number} [args.timeoutMs]
 * @returns {Promise<{ id: string, response: { status: number, answer: string, location?: string } | null, error: Error | null }>}
 *   the postJson answer, or the error it threw (nothing reached the webhook)
 */
export async function deliverWebhook({
  brandId,
  config,
  event,
  body,
  redeliveryOf,
  requestedBy,
  timeoutMs,
}) {
  const id = crypto.randomUUID();
  const headers = { [DELIVERY_HEADER]: redeliveryOf ?? id };
  if (config.webhook_secret) {
    headers['X-Webhook-Secret'] = config.webhook_secret;
  }

  const started = Date.now();
  let response = null;
  let error = null;
  try {
    response = await postJson(config.webhook_url, body, {
      headers,
      ...(timeoutMs ? { timeoutMs } : {}),
    });
  } catch (err) {
    error = err;
  }

  await recordWebhookDelivery({
    id,
    brandId,
    configId: config.id,
    event,
    urlHost: webhookHost(config.webhook_url),
    statusCode: response?.status ?? null,
    error: error ? errorText(error) : null,
    durationMs: Date.now() - started,
    payload: body,
    responseExcerpt: response ? (response.answer ?? '').slice(0, RESPONSE_EXCERPT_CHARS) : null,
    redeliveryOf,
    requestedBy,
  });

  return { id, response, error };
}
