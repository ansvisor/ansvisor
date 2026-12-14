/**
 * The sentiment repair (sentiment-repair.js) as a job in this server, started
 * by Ansvisor staff from the web's Sentiment page (/dashboard/admin/sentiment,
 * through routes/internal-sentiment-repair.js): it runs with this server's
 * own database and model keys, so no one needs a shell on the server.
 *
 * Two kinds: a count (a dry run: how many answers a run would analyse, no
 * model call, no write) and a run. One job at a time, of either kind.
 *
 * Everything is kept in this process's memory, as the failure tally is
 * (sentiment-failures.js): the job running, the last JOBS_KEPT jobs with
 * their totals and last lines, and the runs' progress, which the next run
 * carries on from (the brand-days finished are skipped, and the answers that
 * stayed neutral aren't sent again). A restart (a release) forgets them; a
 * run after it still skips every answer already written, which has left the
 * neutral filter. Who started each job is logged with its summary.
 *
 * A run keeps what its analyses cost (`usage`, per model: analyses, input and
 * output tokens, estimated USD; sentiment-failures.js addSentimentUsage).
 */

import { randomUUID } from 'node:crypto';
import supabaseAdmin from '../config/supabase.js';
import { readBrandAliases } from './brand-aliases-read.js';
import { refreshBrandDays } from './insights-rollups.js';
import { logger } from './logger.js';
import { analyzeSentimentStrict, failureReason } from './sentiment.js';
import { addSentimentUsage } from './sentiment-failures.js';
import { run, supabaseStore } from './sentiment-repair.js';

/** The jobs kept, latest first, the running one included. */
export const JOBS_KEPT = 10;
/** The last lines a job keeps. */
export const KEPT_LINES = 60;

const clone = (value) => JSON.parse(JSON.stringify(value));

/**
 * The jobs, over `deps`: `runRepair` (run, in sentiment-repair.js), `store`
 * (its database), `analyze(text, brand, { onUsage })`, `now` and `log` (a
 * pino logger). The server's one instance is below; tests make their own.
 */
export function sentimentRepairJobs({ runRepair, store, analyze, now = Date.now, log = logger }) {
  /** The jobs, latest first. */
  const jobs = [];
  /** The runs' progress (sentiment-repair.js), carried from one run to the next. */
  const progress = { brands: {} };
  let running = null;

  const iso = () => new Date(now()).toISOString();

  /**
   * Starts a job: `kind` 'count' or 'run', `{ from, to, maxCalls, startedBy }`,
   * the days as 'YYYY-MM-DD' (UTC), `startedBy` the staff member's e-mail.
   * Returns `{ started: true, job }`, the job going on in the background, or
   * `{ started: false, job }` with the job already running.
   */
  function start(kind, { from, to, maxCalls, startedBy }) {
    if (running) return { started: false, job: clone(running.job) };
    const job = {
      id: randomUUID(),
      kind,
      status: 'running',
      startedBy,
      from,
      to,
      maxCalls,
      startedAt: iso(),
      updatedAt: iso(),
      finishedAt: null,
      totals: {},
      usage: {},
      lines: [],
      error: null,
    };
    jobs.unshift(job);
    jobs.splice(JOBS_KEPT);
    log.info({ jobId: job.id, kind, startedBy, from, to, maxCalls }, '[sentiment-repair] started');
    running = { job, promise: null };
    running.promise = work(job).finally(() => {
      running = null;
    });
    return { started: true, job: clone(job) };
  }

  /** Runs the job; never throws. */
  async function work(job) {
    const dryRun = job.kind === 'count';
    // A count reads the progress, to count what a run would do, and keeps none.
    const state = dryRun ? clone(progress) : progress;
    try {
      const totals = await runRepair(
        { from: job.from, to: job.to, brandId: null, dryRun, maxCalls: job.maxCalls },
        {
          store,
          analyze: (text, brand) =>
            analyze(text, brand, { onUsage: (usage) => addSentimentUsage(job.usage, usage) }),
          now,
          progress: {
            load: async () => state,
            save: async (_state, runTotals) => {
              job.totals = { ...runTotals };
              job.updatedAt = iso();
            },
          },
          log: (line) => {
            job.lines.push(line);
            job.lines.splice(0, Math.max(0, job.lines.length - KEPT_LINES));
            job.updatedAt = iso();
            log.info({ jobId: job.id }, `[sentiment-repair] ${line}`);
          },
        },
      );
      Object.assign(job, { totals: { ...totals }, status: 'done' });
      log.info(
        { jobId: job.id, kind: job.kind, startedBy: job.startedBy, ...totals, usage: job.usage },
        '[sentiment-repair] finished',
      );
    } catch (err) {
      const error = failureReason(err);
      job.lines.push(`Failed: ${error}`);
      Object.assign(job, { status: 'failed', error });
      log.error(
        { err, jobId: job.id, kind: job.kind, startedBy: job.startedBy },
        '[sentiment-repair] failed',
      );
    }
    job.finishedAt = iso();
    job.updatedAt = job.finishedAt;
  }

  return {
    start,
    /** The jobs, latest first, as copies. */
    jobs: () => clone(jobs),
    /** The running job's promise, or null: for tests. */
    running: () => running?.promise ?? null,
  };
}

let instance = null;

/** The server's one instance, with its own database and models. */
export function sentimentRepair() {
  instance ??= sentimentRepairJobs({
    runRepair: run,
    store: supabaseStore(supabaseAdmin, { readBrandAliases, refreshBrandDays }),
    analyze: (text, brand, options) =>
      analyzeSentimentStrict(text, brand.brandName, brand.domains, brand.aliases, options),
  });
  return instance;
}
