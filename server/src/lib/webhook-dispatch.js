import supabaseAdmin from '../config/supabase.js';
import { logger } from './logger.js';
import { deliverWebhook } from './webhook-deliveries.js';

/**
 * Deliver an event payload to a brand's active webhook configs.
 *
 * Same wire format as the Content Optimization send routes: a flat JSON
 * payload with an `event` field, plus the shared secret echoed in the
 * `X-Webhook-Secret` header when one is configured. Posted as Send to CMS
 * posts (postJson): no private address on Cloud, no redirect followed, 15 s.
 * Delivery is best-effort — failures are logged, never thrown. Each send is
 * kept in the brand's delivery history (webhook-deliveries.js, #3468).
 *
 * Returns { sent, failed } delivery counts.
 */
export async function dispatchBrandWebhook(brandId, payload) {
  const { data: configs } = await supabaseAdmin
    .from('webhook_configs')
    .select('id, webhook_url, webhook_secret, events')
    .eq('brand_id', brandId)
    .eq('is_active', true)
    .contains('events', [payload.event]);

  if (!configs?.length) return { sent: 0, failed: 0 };

  let sent = 0;
  let failed = 0;
  const body = JSON.stringify(payload);

  for (const config of configs) {
    const { response, error } = await deliverWebhook({
      brandId,
      config,
      event: payload.event,
      body,
    });
    if (error) {
      failed++;
      logger.warn(
        { err: error, brandId, configId: config.id, event: payload?.event },
        'webhook delivery failed',
      );
    } else if (response.status >= 200 && response.status < 300) {
      sent++;
    } else {
      failed++;
      logger.warn(
        { brandId, configId: config.id, status: response.status, event: payload?.event },
        'webhook delivery got non-2xx response',
      );
    }
  }

  return { sent, failed };
}
