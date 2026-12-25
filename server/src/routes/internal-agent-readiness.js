import { isIP } from 'node:net';
import express, { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { isCloud } from '../config/plans.js';
import logger from '../lib/logger.js';
import { checkSite } from '../lib/public-readiness/check.js';
import { compareSites, openComparison } from '../lib/public-readiness/compare.js';
import { webhookSecretsMatch } from '../lib/webhook-secret.js';
import { anonymousIpKey } from '../middleware/rate-limiter.js';

/**
 * POST /internal/agent-readiness { domain, visitor }: one check on the free
 * page /tools/agent-readiness (#3833), for people without an account. Ansvisor
 * Cloud only, and only the web app's /api/public/agent-readiness may ask, with
 * CRON_SECRET: `visitor` is the address its own edge saw, and the limits are
 * counted by it, so no one else may name it.
 *
 * Mounted outside /api: the per-address limit there would count every visitor
 * as the web app's few shared addresses, and take other calls down with them.
 * The page's limits are the database's (lib/public-readiness/check.js); the
 * one here only keeps a flood from one visitor off the database. The domain
 * asked for isn't logged.
 *
 * POST …/compare { site, rival, visitor }: two sites side by side (#3848), the
 * same way (lib/public-readiness/compare.js). POST …/comparison { id, visitor }
 * opens a kept one by its link's id; it reads no site.
 */

const router = Router();

/** The visitor's address; anything that isn't one shares a single bucket. */
const visitorIp = (req) => {
  const { visitor } = req.body ?? {};
  return typeof visitor === 'string' && isIP(visitor) ? visitor : undefined;
};

const visitorLimiter = (max) =>
  rateLimit({
    windowMs: 15 * 60 * 1000,
    max,
    keyGenerator: (req) => anonymousIpKey(visitorIp(req)),
    standardHeaders: false,
    legacyHeaders: false,
    handler: (_req, res) => res.status(429).json({ code: 'visitor_limit', retryAfter: 900 }),
  });

/** One count for both pages' checks. */
const floodLimiter = visitorLimiter(60);
/** Links opened, their preview images among them. */
const openLimiter = visitorLimiter(300);

const answerWith = (work) => async (req, res) => {
  try {
    const { status, body } = await work(req);
    return res.status(status).json(body);
  } catch (err) {
    logger.error({ err }, '[agent-readiness] check failed');
    return res.status(500).json({ code: 'error' });
  }
};

router.use(
  (req, res, next) => {
    if (!isCloud()) return res.status(404).json({ code: 'not_found' });
    const secret = req.headers.authorization?.replace('Bearer ', '');
    if (!webhookSecretsMatch(process.env.CRON_SECRET, secret)) {
      return res.status(401).json({ code: 'unauthorized' });
    }
    return next();
  },
  express.json({ limit: '2kb' }),
);

router.post(
  '/',
  floodLimiter,
  answerWith((req) => checkSite(req.body?.domain, { ip: visitorIp(req) })),
);

router.post(
  '/compare',
  floodLimiter,
  answerWith((req) =>
    compareSites({ site: req.body?.site, rival: req.body?.rival }, { ip: visitorIp(req) }),
  ),
);

router.post(
  '/comparison',
  openLimiter,
  answerWith((req) => openComparison(req.body?.id)),
);

// A body that isn't JSON, or is too large.
router.use((err, _req, res, next) => {
  if (err?.type === 'entity.parse.failed' || err?.type === 'entity.too.large') {
    return res.status(422).json({ code: 'invalid' });
  }
  return next(err);
});

export default router;
