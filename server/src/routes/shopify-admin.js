import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import logger from '../lib/logger.js';
import { shopifyConfig } from '../lib/shopify/config.js';
import { readProductReadiness, shopifyProductId } from '../lib/shopify/readiness.js';
import { bearerToken, shopFromSessionToken } from '../lib/shopify/session-token.js';

/**
 * What the Shopify app's admin extensions read (#3812), outside /api:
 *
 *   - GET /shopify/admin/products/:id/readiness: the product block's AI
 *     shopping readiness (lib/shopify/readiness.js). `:id` is the Shopify
 *     product (its GID or number).
 *
 * The extension runs in Shopify's admin, on Shopify's own origin, and sends
 * Shopify's session token as a bearer token: no cookie, so any origin may
 * call (the token, not the origin, says who it is). Mounted before the
 * dashboard's CORS, which would refuse that origin. The token names the
 * shop; every read is limited to the brand that shop is connected to.
 */

const router = Router();

export const shopifyAdminLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 120,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'rate_limited' },
});

function cors(req, res, next) {
  res.set({
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, OPTIONS',
    'Access-Control-Allow-Headers': 'Authorization, Content-Type',
    'Access-Control-Max-Age': '86400',
  });
  next();
}

router.use(cors);
router.options('*', (req, res) => res.status(204).end());

router.get('/products/:id/readiness', shopifyAdminLimiter, async (req, res) => {
  const config = shopifyConfig();
  if (!config) return res.status(404).json({ error: 'Not found' });
  res.set('Cache-Control', 'no-store');
  const shop = shopFromSessionToken(bearerToken(req.get('authorization')), config);
  if (!shop) return res.status(401).json({ error: 'Unauthorized' });
  const productId = shopifyProductId(req.params.id);
  if (!productId) return res.status(400).json({ error: 'Unknown product' });
  try {
    return res.json(await readProductReadiness({ shop, productId }, { config }));
  } catch (err) {
    logger.error({ err: { name: err?.name } }, '[shopify] readiness read error');
    return res.status(500).json({ error: 'Failed to read the readiness' });
  }
});

export default router;
