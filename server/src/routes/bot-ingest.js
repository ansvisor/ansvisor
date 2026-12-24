/**
 * POST /bots/ingest — AI-bot requests from a brand's own edge (AT-010, spec
 * §6.1). Public, outside /api: the sender is the customer's Cloudflare,
 * Vercel, Fastly, Netlify, Akamai or AWS (CloudFront through Firehose),
 * authenticated by its connection secret (Authorization: Bearer, Basic
 * authentication's password for Akamai, or Firehose's access key header)
 * before its body is read, so a caller without one can't make the server
 * take in 20 MB. The body is read by the connection's kind
 * (bot-log-formats.js): a Worker's JSON batch, a Logpush file, a Vercel
 * drain's entries or Fastly's JSON log stream. A log sender's file is claimed, counted against the
 * month's raw cap and written in one transaction, so a file it sends again
 * (after timing out, say) is read once, and a read that fails leaves nothing
 * for the retry to count twice.
 *
 * Once the organization's plan has ended (2026-10-27), a sender's requests
 * are answered 200 and nothing is read or stored: the customer's edge keeps
 * working and doesn't retry, and we pay for no read, verification or row.
 */

import express, { Router } from 'express';
import { isOrgActive, isOrgActiveCached } from '../lib/active-subscriptions.js';
import { PlanLimitError } from '../lib/plan-guard.js';
import {
  connectionForSecret,
  ingestBotRequests,
  ingestLogFile,
  logFileHash,
  logFileRead,
} from '../lib/bot-ingest.js';
import { LogTooLargeError, readSenderBody } from '../lib/bot-log-formats.js';
import { logger } from '../lib/logger.js';
import { botIngestLimiter } from '../middleware/rate-limiter.js';
import { botSenderCredential, markBotSenderVerified } from '../middleware/verified-tokens.js';

const router = Router();

// Fastly's domain-control challenge (RFC 8615): `*` permits any Fastly service
// to use the public endpoint. The actual ingest route still requires a
// connection-specific bearer secret before it reads a request body.
router.get('/.well-known/fastly/logging/challenge', (_req, res) => {
  res.type('text/plain').send('*');
});

// Raw: each kind has its own body, and a Logpush file comes gzipped. A body
// sent with Content-Encoding: gzip is inflated here, within the limit.
// Mounted before the app's JSON parser (server.js), so this reads it.
const body = express.raw({ type: () => true, limit: '20mb' });

/** The answer to a sender whose organization's plan has ended: nothing read. */
export const NOT_STORED = { received: 0, verified: 0, stored: 0, inactive: true };

/**
 * The live connection the secret names, before the body is read; 401
 * otherwise. Once the organization's plan has ended, 200 with nothing read
 * (whether it has is remembered a few minutes, active-subscriptions.js).
 */
/**
 * The connection secret from an Authorization header: a bearer token, or the
 * password of Basic authentication, for a sender that can't set a custom
 * Authorization header (Akamai DataStream 2, #2165).
 */
export function senderSecret(authorization) {
  const header = typeof authorization === 'string' ? authorization.trim() : '';
  const basic = /^Basic\s+(\S+)$/i.exec(header);
  if (!basic) return header.replace(/^Bearer\s+/i, '');
  const decoded = Buffer.from(basic[1], 'base64').toString('utf8');
  const colon = decoded.indexOf(':');
  return colon === -1 ? '' : decoded.slice(colon + 1);
}

/**
 * Amazon Data Firehose (CloudFront, #2166) sends the connection secret as its
 * HTTP endpoint's access key, in X-Amz-Firehose-Access-Key, and counts a
 * delivery as made only when the answer is JSON carrying the request's
 * requestId and a timestamp (ms); anything else is retried. Every answer to
 * a Firehose request carries both; other senders' answers are unchanged.
 */
export function firehoseAnswer(req, res, next) {
  const requestId = req.headers['x-amz-firehose-request-id'];
  if (typeof requestId !== 'string' || !requestId) return next();
  const json = res.json.bind(res);
  res.json = (body) =>
    json({
      ...(body && typeof body === 'object' ? body : {}),
      requestId,
      timestamp: Date.now(),
      ...(res.statusCode !== 200 && body?.error ? { errorMessage: String(body.error) } : {}),
    });
  return next();
}

async function sender(req, res, next) {
  try {
    const firehoseKey = req.headers['x-amz-firehose-access-key'];
    const secret =
      senderSecret(req.headers.authorization) ||
      (typeof firehoseKey === 'string' ? firehoseKey.trim() : '');
    const connection = await connectionForSecret(secret);
    if (!connection) return res.status(401).json({ error: 'unknown_connection' });
    // Its next requests count against the connection's bucket, not the IP's.
    markBotSenderVerified(botSenderCredential(req.headers), connection.id);
    if (!(await isOrgActiveCached(connection.organizationId))) return res.json(NOT_STORED);
    res.locals.connection = connection;
    return next();
  } catch (error) {
    logger.error({ err: error }, 'bot ingest error');
    return res.status(500).json({ error: 'ingest_failed' });
  }
}

router.post('/bots/ingest', firehoseAnswer, botIngestLimiter, sender, body, async (req, res) => {
  const { connection } = res.locals;
  try {
    const worker = connection.kind === 'cloudflare_worker';
    const hash = worker ? null : logFileHash(req.body);
    // Answered with 200 so the sender stops sending what was read.
    const duplicate = { received: 0, verified: 0, stored: 0, duplicate: true };
    if (!worker && (await logFileRead(connection, hash))) return res.json(duplicate);

    let parsed;
    try {
      parsed = await readSenderBody(connection.kind, req.body);
    } catch (err) {
      if (err instanceof LogTooLargeError) {
        logger.warn({ connectionId: connection.id, err }, '[ai-bots] log file too large');
        return res.status(413).json({ error: 'too_large', message: err.message });
      }
      return res.status(400).json({ error: 'unreadable_body' });
    }

    // A capped or locked file is answered with 200 too, so the sender doesn't
    // retry what won't be read.
    const result = worker
      ? await ingestBotRequests(connection, parsed.requests)
      : await ingestLogFile(connection, hash, parsed);
    return res.json({ ...result, records: parsed.records });
  } catch (error) {
    // A plan that ended within the minutes `sender` remembers raises it here
    // (plan-guard.js): asked again, unremembered, it is answered as `sender`
    // would. Anything else, a failed read too, is a 500 the sender retries.
    if (error instanceof PlanLimitError) {
      try {
        if (!(await isOrgActive(connection.organizationId))) return res.json(NOT_STORED);
      } catch (err) {
        logger.error({ err }, 'bot ingest plan check failed');
        return res.status(500).json({ error: 'ingest_failed' });
      }
      logger.error({ err: error }, 'bot ingest refused for an organization on a plan');
      return res.status(500).json({ error: 'ingest_failed' });
    }
    // Mounted before the request-id middleware: there is no req.log here.
    logger.error({ err: error }, 'bot ingest error');
    return res.status(500).json({ error: 'ingest_failed' });
  }
});

export default router;
