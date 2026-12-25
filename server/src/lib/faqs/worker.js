import supabaseAdmin from '../../config/supabase.js';
import { logger } from '../logger.js';
import { answersFailed, runAnswers } from './answer-run.js';
import { runSends, sendFailed } from './send-run.js';
import { MAX_ATTEMPTS, moveSet, runSuggestions } from './suggest-run.js';

/**
 * Content › FAQs' worker (#3867, 00709): it takes a brand's waiting sets
 * (claim_faq_sets, SKIP LOCKED) and runs them, one brand at a time in this
 * process. The API wakes it as soon as someone asks for something, and the
 * server's cron every minute, which also takes up what a stopped server left.
 */

/** The jobs in turn: the statuses each takes, what runs them, and what ends a set that never ends. */
const JOBS = [
  {
    statuses: ['queued', 'measuring'],
    run: runSuggestions,
    stuck: (set, { db }) => moveSet(set, set.status, { status: 'failed', error: 'failed' }, db),
  },
  {
    statuses: ['approved'],
    run: runAnswers,
    stuck: (set, { db }) => answersFailed(set, 'failed', { db }),
  },
  {
    statuses: ['sending'],
    run: runSends,
    stuck: (set, { db }) => sendFailed(set, 'failed', { db }),
  },
];
/** Rounds one wake runs at most; the next minute goes on. */
const MAX_ROUNDS = 20;
/** A claim is renewed while its job runs, so a stopped server's is taken over soon. */
const RENEW_MS = 60_000;
const STALE = '5 minutes';

let busy = false;
let again = false;

/** The sets still claimed, claimed again; the finished ones aren't. */
async function renewClaims(sets, db) {
  const { error } = await db
    .from('faq_sets')
    .update({ claimed_at: new Date().toISOString() })
    .in(
      'id',
      sets.map((s) => s.id),
    )
    .not('claimed_at', 'is', null);
  if (error) logger.warn({ err: error }, '[faqs] claims not renewed');
}

async function runJob(job, db) {
  const { data, error } = await db.rpc('claim_faq_sets', {
    p_statuses: job.statuses,
    p_stale: STALE,
  });
  if (error) throw new Error(`claim_faq_sets: ${error.message}`);
  const sets = data ?? [];
  if (!sets.length) return false;
  // Taken too many times without an end: the server died on it, so it stops here.
  const stuck = sets.filter((s) => s.attempts > MAX_ATTEMPTS);
  for (const set of stuck) await job.stuck(set, { db });
  const rest = sets.filter((s) => s.attempts <= MAX_ATTEMPTS);
  if (!rest.length) return true;
  const renew = setInterval(() => renewClaims(rest, db), RENEW_MS);
  try {
    await job.run(rest, { db });
  } finally {
    clearInterval(renew);
  }
  return true;
}

/** Runs what waits until nothing does; a second call while one runs makes it look once more. */
export async function runFaqWorker({ db = supabaseAdmin, jobs = JOBS } = {}) {
  if (busy) {
    again = true;
    return;
  }
  busy = true;
  try {
    for (let round = 0; round < MAX_ROUNDS; round += 1) {
      again = false;
      let worked = false;
      for (const job of jobs) worked = (await runJob(job, db)) || worked;
      if (!worked && !again) return;
    }
  } finally {
    busy = false;
  }
}

/** Wakes the worker without waiting for it. */
export function wakeFaqWorker() {
  runFaqWorker().catch((err) =>
    logger.error({ err: { name: err?.name, message: err?.message } }, '[faqs] worker crashed'),
  );
}
