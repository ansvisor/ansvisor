import cors from 'cors';
import express, { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { isCloud } from '../config/plans.js';
import logger from '../lib/logger.js';
import { checkSite } from '../lib/public-readiness/check.js';
import { anonymousIpKey } from '../middleware/rate-limiter.js';

/**
 * POST /public/agent-readiness { domain }: the free page /tools/agent-readiness
 * (#3833), for people without an account. Ansvisor Cloud only. Mounted before
 * the dashboard's CORS and body parsers: it answers the web app's origins,
 * reads at most 2 KB, and knows nothing of who is signed in.
 *
 * The page's limits are the database's (lib/public-readiness/check.js); the
 * one here only keeps a flood from one address off the database.
 *
 * The visitor is `req.ip`: with `trust proxy` 1 (server.js), the address our
 * own front end saw, never one the request names itself in X-Forwarded-For.
 * The domain asked for isn't logged.
 */

const router = Router();

const appOrigins = () =>
  (process.env.ALLOWED_ORIGINS || 'http://localhost:3000').split(',').map((o) => o.trim());

const floodLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 60,
  keyGenerator: (req) => anonymousIpKey(req.ip),
  standardHeaders: false,
  legacyHeaders: false,
  handler: (_req, res) => res.status(429).json({ code: 'visitor_limit', retryAfter: 900 }),
});

router.use((_req, res, next) => {
  if (!isCloud()) return res.status(404).json({ code: 'not_found' });
  res.set('Cache-Control', 'no-store');
  return next();
});

router.use(
  cors((_req, done) => done(null, { origin: appOrigins(), methods: ['POST'], maxAge: 86400 })),
);

/** A browser on another site may not ask. */
router.use((req, res, next) => {
  const { origin } = req.headers;
  if (origin && !appOrigins().includes(origin)) return res.status(403).json({ code: 'forbidden' });
  return next();
});

router.post(
  '/',
  floodLimiter,
  express.json({ limit: '2kb', type: 'application/json' }),
  async (req, res) => {
    try {
      const { status, body } = await checkSite(req.body?.domain, { ip: req.ip });
      return res.status(status).json(body);
    } catch (err) {
      logger.error({ err }, '[agent-readiness] check failed');
      return res.status(500).json({ code: 'error' });
    }
  },
);

// A body that isn't JSON, or is too large.
router.use((err, _req, res, next) => {
  if (err?.type === 'entity.parse.failed' || err?.type === 'entity.too.large') {
    return res.status(422).json({ code: 'invalid' });
  }
  return next(err);
});

export default router;
