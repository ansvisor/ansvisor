import { Router } from 'express';
import { logStore } from '../lib/activity-log.js';
import { matchBrandLater } from '../lib/catalog/card-match.js';
import { syncSource } from '../lib/catalog/sources.js';
import { ShopifyConnectError, completeConnect, landingUrl } from '../lib/shopify/connect.js';
import { verifyWebhookHmac } from '../lib/shopify/hmac.js';
import { SHOP_DOMAIN, shopifyConfig } from '../lib/shopify/config.js';
import {
  INSTALL_COOKIE,
  INSTALL_COOKIE_MAX_AGE_S,
  completeInstall,
  installCookie,
  matchesInstallCookie,
  startInstall,
} from '../lib/shopify/install.js';
import { handleWebhook } from '../lib/shopify/webhooks.js';
import { publicLimiter, shopifyWebhookLimiter } from '../middleware/rate-limiter.js';
import { assertWriter } from './catalog.js';

/**
 * The Shopify app's public routes (#1266), outside /api: Shopify reaches
 * them, not the dashboard, so they carry no session. Each is checked with
 * Shopify's own signature (lib/shopify/hmac.js) instead.
 *
 *   - GET /shopify/install: the app installed or opened from Shopify (the
 *     App Store, the store's admin), signed by Shopify (lib/shopify/install.js).
 *     A store a brand has opens Ansvisor; any other goes to Shopify's approve
 *     page with a one-time nonce, also kept in this browser's cookie.
 *   - GET /shopify/callback: the person back from approving the app on
 *     Shopify. The state started in Ansvisor names the brand; the grant is
 *     kept as its catalog source and read in the background. The person
 *     lands on Settings › Integrations › Shopify, told how it went
 *     (?shopify=connected, or the failure's code). Nothing about the grant
 *     goes in the address or a log. A callback whose state is this browser's
 *     install nonce is an install from Shopify instead: the store is kept
 *     for a brand that has it, or held for a claim link that opens
 *     /dashboard/shopify/connect.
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

/** A cookie's value from the request, or null (no cookie parser on this server). */
function cookieOf(req, name) {
  for (const part of String(req.headers.cookie ?? '').split(';')) {
    const [key, ...rest] = part.trim().split('=');
    if (key === name) {
      try {
        return decodeURIComponent(rest.join('='));
      } catch {
        return null;
      }
    }
  }
  return null;
}

const installCookieOptions = {
  httpOnly: true,
  secure: true,
  // Shopify's approve page sends the person back with a top-level GET.
  sameSite: 'lax',
  path: '/shopify',
};

/** Where a claim link opens: the page to pick or make the brand. */
const claimUrl = (config, claim) => {
  const url = new URL('/dashboard/shopify/connect', config.appUrl);
  url.searchParams.set('claim', claim);
  return url.toString();
};

router.get('/install', publicLimiter, async (req, res) => {
  const config = shopifyConfig();
  if (!config) return res.status(404).json({ error: 'Not found' });
  try {
    const started = await startInstall(req.query, { config });
    if (started.connectedTo) {
      return res.redirect(
        303,
        landingUrl(config, { result: 'opened', brandId: started.connectedTo }),
      );
    }
    res.cookie(INSTALL_COOKIE, installCookie(started.nonce, req.query.shop), {
      ...installCookieOptions,
      maxAge: INSTALL_COOKIE_MAX_AGE_S * 1000,
    });
    return res.redirect(303, started.url);
  } catch (err) {
    if (err instanceof ShopifyConnectError) {
      return res.status(err.status).json({ error: err.message, code: err.code });
    }
    req.log.error({ err: { name: err?.name } }, 'shopify install error');
    return res.status(500).json({ error: 'Failed to start the install' });
  }
});

/** The callback of an install Shopify started: kept for its brand, or held for a claim link. */
async function installCallback(req, res, config) {
  res.clearCookie(INSTALL_COOKIE, installCookieOptions);
  try {
    const done = await completeInstall(req.query, { config });
    if (done.claim) return res.redirect(303, claimUrl(config, done.claim));
    readLater(req, done.source);
    return res.redirect(303, landingUrl(config, { result: 'connected', brandId: done.brandId }));
  } catch (err) {
    if (err instanceof ShopifyConnectError) {
      req.log.info({ code: err.code }, 'shopify install refused');
      return res.redirect(303, landingUrl(config, { result: err.code }));
    }
    req.log.error({ err: { name: err?.name } }, 'shopify install callback error');
    return res.redirect(303, landingUrl(config, { result: 'failed' }));
  }
}

router.get('/callback', publicLimiter, async (req, res) => {
  const config = shopifyConfig();
  if (!config) return res.status(404).json({ error: 'Not found' });
  // The address the person came with names a code and a state: never stored by a referrer.
  res.set('Referrer-Policy', 'no-referrer');
  if (matchesInstallCookie(cookieOf(req, INSTALL_COOKIE), req.query.state, req.query.shop)) {
    return installCallback(req, res, config);
  }
  try {
    const { brandId, source, organizationId, userId } = await completeConnect(req.query, {
      config,
      checkWriter: (brand, user) => assertWriter(brand, user, 'connect a store'),
    });
    await logStore(source, { orgId: organizationId, actorId: userId, change: 'connected' });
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
