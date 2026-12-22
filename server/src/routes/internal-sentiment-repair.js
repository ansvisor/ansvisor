/**
 * The staff's Sentiment page's endpoints (web /dashboard/admin/sentiment,
 * which checks the person is Ansvisor staff): why the sentiment analysis
 * fails on this server, and the repair of the answers it saved as neutral
 * (lib/sentiment-repair-job.js). Server to server, CRON_SECRET auth, as the
 * other internal endpoints. Everything is this process's memory.
 *
 * GET  /api/internal/sentiment-repair/status
 *   → 200 { serverStartedAt, tally, jobs }: the last day's analyses and
 *     failures on this server with the last failure (sentimentTally), and
 *     the latest jobs, the running one first.
 * POST /api/internal/sentiment-repair/count  { from, to, startedBy }
 *   A count: how many answers a run would analyse. No model call, no write.
 * POST /api/internal/sentiment-repair/run    { from, to, maxCalls, startedBy }
 *   A run, in the background.
 *   Both: `from` and `to` are UTC days (YYYY-MM-DD), `to` included;
 *   `startedBy` is the staff member's e-mail, logged with the summary.
 *   → 202 { job }: started; the status follows it.
 *   → 409 { reason: 'running', job }: a job is running; none started.
 *   → 400: a bad body.
 *
 * Mounted in server.js before the authenticated /api routes.
 */

import { Router } from 'express';
import { z } from 'zod';
import { sentimentTally } from '../lib/sentiment-failures.js';
import { sentimentRepair } from '../lib/sentiment-repair-job.js';
import { DEFAULT_MAX_CALLS, addDays, isUtcDay } from '../lib/sentiment-repair.js';
import { webhookSecretsMatch } from '../lib/webhook-secret.js';

/** The most answers one run may analyse, and the longest range, in days. */
export const MAX_CALLS = 100_000;
export const MAX_DAYS = 366;

const day = z.string().refine(isUtcDay, 'a UTC day, YYYY-MM-DD');
const range = {
  from: day,
  to: day,
  startedBy: z.string().trim().min(1).max(320),
};
const inRange = (b) => b.from <= b.to && addDays(b.from, MAX_DAYS - 1) >= b.to;
const RANGE_MESSAGE = `from must be on or before to, at most ${MAX_DAYS} days`;

const countBody = z.strictObject(range).refine(inRange, RANGE_MESSAGE);
const runBody = z
  .strictObject({ ...range, maxCalls: z.number().int().min(1).max(MAX_CALLS) })
  .refine(inRange, RANGE_MESSAGE);

const router = Router();

router.use((req, res, next) => {
  const auth = req.headers.authorization;
  const secret = typeof auth === 'string' && auth.startsWith('Bearer ') ? auth.slice(7) : '';
  if (!webhookSecretsMatch(process.env.CRON_SECRET, secret)) {
    return res.status(401).json({ success: false, message: 'Unauthorized' });
  }
  return next();
});

router.get('/status', (_req, res) => {
  const serverStartedAt = new Date(Date.now() - process.uptime() * 1000).toISOString();
  return res.json({
    success: true,
    serverStartedAt,
    tally: sentimentTally(),
    jobs: sentimentRepair().jobs(),
  });
});

/** Starts a job of `kind` from the parsed body: 202, or 409 with the job running. */
function start(kind, schema) {
  return (req, res) => {
    const parsed = schema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        message: parsed.error.issues.map((i) => i.message).join('; '),
      });
    }
    const { maxCalls = DEFAULT_MAX_CALLS, ...rest } = parsed.data;
    const { started, job } = sentimentRepair().start(kind, { ...rest, maxCalls });
    if (!started) return res.status(409).json({ success: false, reason: 'running', job });
    return res.status(202).json({ success: true, job });
  };
}

router.post('/count', start('count', countBody));
router.post('/run', start('run', runBody));

export default router;
