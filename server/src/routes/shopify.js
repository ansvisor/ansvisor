import { Router } from 'express';
import { matchBrandLater } from '../lib/catalog/card-match.js';
import { syncSource } from '../lib/catalog/sources.js';
import { ShopifyConnectError, completeConnect, landingUrl } from '../lib/shopify/connect.js';
import { verifyWebhookHmac } from '../lib/shopify/hmac.js';
import { SHOP_DOMAIN, shopifyConfig } from '../lib/shopify/config.js';
import { handleWebhook } from '../lib/shopify/webhooks.js';
import { publicLimiter, shopifyWebhookLimiter } from '../middleware/rate-limiter.js';
import { assertWriter } from './catalog.js';

/**
 * The Shopify app's public routes (#1266), outside /api: Shopify reaches
 * them, not the dashboard, so they carry no session. Each is checked with
 * Shopify's own signature (lib/shopify/hmac.js) instead.
 *
 *   - GET /shopify/callback: the person back from approving the app on
 *     Shopify. The state started in Ansvisor names the brand; the grant is
 *     kept as its catalog source and read in the background. The person
 *     lands on Settings › Integrations › Shopify, told how it went
 *     (?shopify=connected, or the failure's code). Nothing about the grant
 *     goes in the address or a log.
 *   - POST /shopify/webhooks: Shopify's webhooks (lib/shopify/webhooks.js),
 *     its raw body signed with the app's secret (X-Shopify-Hmac-Sha256); a
 *     bad signature gets 401, as Shopify's review checks. Mounted with
 *     express.raw in server.js. A handler that fails answers 500, so
 *     Shopify sends the webhook again.
 */

const router = Router();

/** The store's first read, behind the redirect; its AI shopping cards matched after. */
function readLater(req, source) {
  syncSource(source)
    .then((outcome) => {
      if (outcome?.status === 'ok') matchBrandLater(source.brand_id);
    })
    .catch((err) =>
      req.log.error({ err: { name: err?.name }, sourceId: source.id }, 'shopify first read error'),
    );
}

router.get('/callback', publicLimiter, async (req, res) => {
  const config = shopifyConfig();
  if (!config) return res.status(404).json({ error: 'Not found' });
  // The address the person came with names a code and a state: never stored by a referrer.
  res.set('Referrer-Policy', 'no-referrer');
  try {
    const { brandId, source } = await completeConnect(req.query, {
      config,
      checkWriter: (brand, user) => assertWriter(brand, user, 'connect a store'),
    });
    readLater(req, source);
    return res.redirect(303, landingUrl(config, { result: 'connected', brandId }));
  } catch (err) {
    if (err instanceof ShopifyConnectError) {
      req.log.info({ code: err.code }, 'shopify callback refused');
      return res.redirect(303, landingUrl(config, { result: err.code }));
    }
    req.log.error({ err: { name: err?.name } }, 'shopify callback error');
    return res.redirect(303, landingUrl(config, { result: 'failed' }));
  }
});

router.post('/webhooks', shopifyWebhookLimiter, async (req, res) => {
  const config = shopifyConfig();
  if (!config) return res.status(404).json({ error: 'Not found' });
  const raw = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
  if (!verifyWebhookHmac(raw, req.get('x-shopify-hmac-sha256'), config.apiSecret)) {
    return res.status(401).json({ error: 'Unauthorized' });
  }
  const topic = String(req.get('x-shopify-topic') ?? '');
  const shop = String(req.get('x-shopify-shop-domain') ?? '').toLowerCase();
  if (!SHOP_DOMAIN.test(shop)) return res.status(400).json({ error: 'Unknown shop' });
  try {
    const { status } = await handleWebhook({ topic, shop });
    return res.status(status).end();
  } catch (err) {
    req.log.error({ err: { name: err?.name }, topic }, 'shopify webhook error');
    return res.status(500).end();
  }
});

export default router;
