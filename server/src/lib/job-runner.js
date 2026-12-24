/**
 * Job runner — orchestrates async job execution with concurrency
 * control, retry logic, and Socket.IO notifications.
 * Replaces Bull's queue.process() mechanism.
 */

import {
  getJob,
  cancelClaimedJob,
  cancelWaitingJob,
  claimWaitingJob,
  listWaitingJobs,
  completeJob,
  failJob,
  updateJobProgress,
  registerActiveJob,
  unregisterActiveJob,
} from './job-manager.js';
import { PAUSED_BRAND_REASON, brandStopReason, brandStopReasons } from './active-subscriptions.js';
import { processTrackingJob } from '../workers/tracking-worker.js';
import { processContentJob } from '../workers/content-worker.js';
import { generatePulseForBrand } from './pulse/engine.js';
import { runSlackDrops } from './slack/drops.js';
import { runFirstSignalPass, runSignalPass } from './signals/pass.js';
import { sendFirstResultsEmail } from './first-results-email.js';
import { captureWorkspaceEvent } from './core-loop-events.js';
import { emitToBrand } from './socket-rooms.js';
import logger from './logger.js';
import { metricsRegistry } from './metrics.js';

// Concurrency counters (the default of 2 per queue is inherited from the Bull
// setup this replaced). Tracking jobs spend almost all of their time waiting on
// scraper callbacks rather than burning CPU, so the ceiling mostly decides how
// many brands sit in the nightly queue behind each other — raise it to shorten
// the cycle, watching memory on small instances.
let activeTrackingCount = 0;
const MAX_CONCURRENT_TRACKING = Number(process.env.TRACKING_CONCURRENCY) || 2;

// A run in webhook mode gives its slot back once it has sent every task and
// asked the API models (2026-12-15): what is left is waiting for the
// providers' callbacks, a DB poll every 15 s, which held a slot for 30–50
// minutes while the next brand could not start sending. It then waits outside
// the slots, as one of at most this many draining runs, which bounds the
// memory and the polls they take. With every place taken, a run keeps its
// slot until one frees. 0 turns it off: every run keeps its slot to the end.
let drainingTrackingCount = 0;
const MAX_DRAINING_TRACKING = /^\d+$/.test(process.env.TRACKING_DRAINING_MAX ?? '')
  ? Number(process.env.TRACKING_DRAINING_MAX)
  : 50;
// Runs ready to give their slot back while every draining place is taken,
// oldest first.
const drainQueue = [];

// The first run after a payment is the person's first look at the product, and
// they are watching it. It goes ahead of the queue: it may take this many
// slots beyond the limit, so it never waits behind the nightly runs, each of
// which holds its slot through its sends (and, polling or with every draining
// place taken, through a drain that can last an hour); and while one still
// waits for a slot, the others step aside. 0 turns the extra slot off,
// leaving only the place in the queue.
const PRIORITY_EXTRA_SLOTS = /^\d+$/.test(process.env.TRACKING_PRIORITY_SLOTS ?? '')
  ? Number(process.env.TRACKING_PRIORITY_SLOTS)
  : 1;
const PRIORITY_RETRY_MS = 1000;
const REGULAR_RETRY_MS = 5000;
// Priority jobs waiting for a slot right now.
const priorityWaiting = new Set();
let activeContentCount = 0;
const MAX_CONCURRENT_CONTENT = 2;

// Jobs with a live run chain in this process: waiting for a slot, waiting to
// retry, or running. The queue lives only in memory, so a job whose chain is
// lost — a restart, an error before it got a slot — would sit in 'waiting'
// forever; the recovery sweep restarts those, and this set keeps it from
// starting a second chain for a job this process is still handling.
const queuedJobs = new Set();

// The sweep leaves a job alone for its first minutes (the call that created
// it starts it) and gives up on it after 20h, when the next night's run has
// either started or is about to.
const RECOVERY_IDLE_MS = 2 * 60_000;
const RECOVERY_MAX_AGE_MS = 20 * 60 * 60_000;
const RECOVERABLE_TYPES = new Set(['tracking', 'content']);

/**
 * Create a mock job object that mirrors the Bull job interface
 * used by processTrackingJob / processContentJob. A tracking job's also
 * carries `releaseSlot` (takeTrackingSlot).
 */
function createJobProxy(jobId, signal, { releaseSlot } = {}) {
  return {
    progress: (data) => updateJobProgress(jobId, data),
    signal,
    ...(releaseSlot ? { releaseSlot } : {}),
  };
}

/**
 * Take one of the MAX_CONCURRENT_TRACKING slots for a run. The handle hands
 * it back exactly once, however the run ends:
 *
 * - `release()`: the run has only its answers left to wait for. It leaves the
 *   slot for a draining place, or, with every place taken, keeps the slot
 *   and moves to one as soon as one frees.
 * - `end()`: the run is over (done, failed, retrying or cancelled). It gives
 *   back whatever it holds, the slot or the draining place, and a draining
 *   place it frees goes to the run that waited longest for one.
 *
 * Both may be called again, in any order: only the first call that changes
 * something counts. A restart loses all of this with the process, and every
 * run it cut off takes a new slot when it runs again (cleanupStaleJobs).
 */
function takeTrackingSlot(jobId) {
  activeTrackingCount++;
  // 'held' → ('queued' →) 'draining' → 'ended'; 'held' → 'ended'.
  let state = 'held';

  function startDraining() {
    state = 'draining';
    activeTrackingCount--;
    drainingTrackingCount++;
    logger.info(
      { jobId, active: activeTrackingCount, draining: drainingTrackingCount },
      'tracking run gave its slot back; waiting for its answers outside it',
    );
  }

  const handle = {
    release() {
      if (state !== 'held' || MAX_DRAINING_TRACKING === 0) return;
      if (drainingTrackingCount < MAX_DRAINING_TRACKING) {
        startDraining();
        return;
      }
      state = 'queued';
      drainQueue.push(handle);
      logger.info(
        { jobId, draining: drainingTrackingCount, max: MAX_DRAINING_TRACKING },
        'every draining place is taken; the run keeps its slot until one frees',
      );
    },
    end() {
      if (state === 'ended') return;
      const was = state;
      state = 'ended';
      if (was === 'draining') {
        drainingTrackingCount--;
        while (drainingTrackingCount < MAX_DRAINING_TRACKING && drainQueue.length > 0) {
          drainQueue.shift().startDraining();
        }
        return;
      }
      activeTrackingCount--;
      if (was === 'queued') drainQueue.splice(drainQueue.indexOf(handle), 1);
    },
    startDraining,
  };
  return handle;
}

/**
 * The tracking runs holding a slot, waiting for their answers outside one,
 * and ready to but waiting for a draining place. Read by the tests.
 */
export function trackingSlotCounts() {
  return {
    active: activeTrackingCount,
    draining: drainingTrackingCount,
    waitingToDrain: drainQueue.length,
  };
}

/**
 * Whether a claimed job may not run, cancelling it if so: its organization
 * has no active plan (2026-10-27), or its brand is a demo brand (00380),
 * whose data is sample data; or, with `paused` (a tracking job), its brand
 * was paused (2026-12-12), as after the night's run was queued: "Run now"
 * already refuses a paused brand. Every way a job starts (the nightly run,
 * "Run now", the internal trigger, a retry, the recovery) ends in a claim,
 * so this is where tracking and content generation stop, with no Cloro, AI
 * or scraping spent and nothing counted: the job's own row is all that is
 * left (failed_reason says why). A read that fails throws, and the job
 * retries as after any failure.
 */
async function skipStopped(jobId, brandId, { paused = false } = {}) {
  const reason = await brandStopReason(brandId, { paused });
  if (!reason) return false;
  if (await cancelClaimedJob(jobId, reason)) {
    logger.info({ jobId, brandId, reason }, 'cancelled a job that may not run');
  } else {
    // Not cancelled (the write failed, or the row moved on): never left
    // 'active', where nothing would end it.
    logger.warn({ jobId, brandId, reason }, 'could not cancel a job that may not run; failing it');
    await failJob(jobId, reason);
  }
  return true;
}

/**
 * Tell the people who may reach the brand that its job finished (lib/
 * socket-rooms.js), never every connected client. Not awaited: the job is
 * already done, and a failed read only costs the live refresh.
 */
function notifyBrand(io, brandId, event, payload) {
  if (!io) return;
  emitToBrand(io, brandId, event, payload).catch((err) => {
    logger.error({ err, brandId, event }, 'could not send a job event to its brand');
  });
}

/**
 * Run a tracking job. Call without await (fire-and-forget).
 * Handles concurrency gating, retry, and Socket.IO emit. `priority` is for
 * the first run after a payment (see PRIORITY_EXTRA_SLOTS).
 */
export function runTrackingJob(jobId, io, { priority = false } = {}) {
  if (queuedJobs.has(jobId)) return;
  queuedJobs.add(jobId);
  void attemptTrackingJob(jobId, io, priority);
}

async function attemptTrackingJob(jobId, io, priority = false) {
  const limit = MAX_CONCURRENT_TRACKING + (priority ? PRIORITY_EXTRA_SLOTS : 0);
  if (activeTrackingCount >= limit || (!priority && priorityWaiting.size > 0)) {
    if (priority) priorityWaiting.add(jobId);
    setTimeout(
      () => attemptTrackingJob(jobId, io, priority),
      priority ? PRIORITY_RETRY_MS : REGULAR_RETRY_MS,
    );
    return;
  }
  priorityWaiting.delete(jobId);

  // Take the slot before the first await. Otherwise every timer that fires
  // while the claim is in flight sees the same free slot, and a night once
  // ran nine jobs against a limit of three.
  const slot = takeTrackingSlot(jobId);
  const jobRow = await claimWaitingJob(jobId);
  if (!jobRow) {
    slot.end();
    queuedJobs.delete(jobId);
    return;
  }

  const abortController = new AbortController();
  registerActiveJob(jobId, abortController);
  let retrying = false;
  const startedAtNs = process.hrtime.bigint();
  let trackingSource = 'cron';

  try {
    const { brandId, promptId, promptIds, immediate } = jobRow.data;
    // A same-day catch-up of empty cells (tracking-catch-up.js).
    const catchUp = jobRow.data.catchUp ?? null;
    trackingSource = immediate ? 'manual' : 'cron';
    if (await skipStopped(jobId, brandId, { paused: true })) {
      metricsRegistry.recordJobOutcome('tracking', 'cancelled');
      return;
    }
    // The run gives its slot back itself, once only answers are left to wait
    // for (tracking-worker.js); the job stays active until they are in.
    const proxy = createJobProxy(jobId, abortController.signal, { releaseSlot: slot.release });

    const result = await processTrackingJob({
      brandId,
      promptId,
      promptIds,
      source: catchUp ? 'catch_up' : immediate ? 'manual' : 'cron',
      catchUp,
      attempt: jobRow.attempts,
      job: proxy,
      // The run's place in the provider's submit queue: the first run after
      // a sign-up or a payment goes first there too, not only for its slot.
      lane: { priority: jobRow.data.afterPayment === true, key: jobId },
    });

    // The late-stamp promise is not job state; only the counts are stored.
    const { lateStamp, ...stored } = result;
    await completeJob(jobId, stored);
    metricsRegistry.recordJobOutcome('tracking', 'completed');
    metricsRegistry.observeTrackingRunDuration(
      trackingSource,
      'completed',
      Number(process.hrtime.bigint() - startedAtNs) / 1e9,
    );

    notifyBrand(io, brandId, 'tracking:complete', {
      brandId,
      resultCount: result.resultCount,
      immediate: !!immediate,
    });

    const fullRun = !catchUp && !promptId && !promptIds?.length;

    // What a full run's stamp sets off. The run may stamp now, or later once
    // Cloro's late answers arrive (lib/run-settlement) — either way this runs
    // exactly once, after the stamp, so it reads the finished window.
    const afterStamp = () => {
      if (!fullRun) return;
      // The core-loop funnel's third step; every stamped full run sends it,
      // PostHog takes the first. Never throws.
      if (result.resultCount > 0) {
        void captureWorkspaceEvent(brandId, 'tracking_results_ready', {
          result_count: result.resultCount,
          first_run: Boolean(result.firstRun),
          source: immediate ? 'manual' : 'cron',
        });
      }
      // The brand's first run: its results are in, and the people who
      // waited for them may have left the app (once per person).
      if (result.firstRun) {
        sendFirstResultsEmail(brandId).catch((err) => {
          logger.error({ err, brandId }, 'first results e-mail failed');
        });
      }
      if (!immediate) {
        // Daily Pulse (#540): after a full daily run only — never for manual
        // runs or single-prompt refreshes. The engine is self-contained:
        // eligibility checks, dedup and error handling inside.
        generatePulseForBrand(brandId).catch((err) => {
          logger.error({ err, brandId }, 'daily pulse trigger failed');
        });
        // Drop alerts in the brand's Slack channel (#2139): the last 7 days
        // against the 7 before, beyond normal swing. A no-op for a brand
        // that doesn't post them.
        runSlackDrops(brandId).catch((err) => {
          logger.error({ err, brandId }, '[slack] drop check trigger failed');
        });
        // Signal recording (Action Center) rides the same trigger but is
        // deliberately NOT inside the pulse engine: signals are a product
        // surface, so a brand with pulse emails off still gets them.
        //
        // Still fire-and-forget, but no longer forgettable: the pass logs
        // itself against the run it covered, and the nightly catch-up sweep
        // re-runs whatever has no row. A failure here costs the brand a few
        // hours now, not the night.
        runSignalPass(brandId).catch((err) => {
          logger.error({ err, brandId }, '[signals] pass failed — catch-up will retry');
        });
      } else {
        // A new brand's first run is a manual one, and passes otherwise wait
        // for the night. It gets one now so the Action Center is not empty
        // until tomorrow; the function is a no-op for a brand that already
        // had one.
        runFirstSignalPass(brandId).catch((err) => {
          logger.error(
            { err, brandId },
            '[signals] first pass failed — the nightly pass will cover it',
          );
        });
      }
    };

    // Skipped when the run never stamps (#702). An unstamped run left the 24h
    // anchor on the previous run, so the pulse would recompute that same
    // window and mail figures the recipient already received. The catch-up
    // sweep picks the day back up once a run does stamp.
    if (result?.stamped) {
      afterStamp();
    } else if (lateStamp) {
      lateStamp.then((stamped) => {
        if (stamped) afterStamp();
        else if (fullRun && !immediate) {
          logger.warn({ brandId }, 'skipping daily pulse — tracking run never stamped');
        }
      });
    } else if (fullRun && !immediate) {
      logger.warn(
        { brandId, resultCount: result?.resultCount },
        'skipping daily pulse — tracking run was not stamped, window would be stale',
      );
    }
  } catch (err) {
    if (abortController.signal.aborted) {
      logger.info({ jobId }, 'tracking job was cancelled');
      metricsRegistry.recordJobOutcome('tracking', 'cancelled');
      return;
    }

    logger.error({ err, jobId }, 'tracking job failed');
    metricsRegistry.observeTrackingRunDuration(
      trackingSource,
      'failed',
      Number(process.hrtime.bigint() - startedAtNs) / 1e9,
    );

    // Re-fetch to get latest attempts count
    const latest = await getJob(jobId);
    if (latest && latest.attempts < latest.max_attempts) {
      const delay = latest.attempts * 30_000; // exponential-ish backoff
      logger.info(
        { jobId, delayMs: delay, attempt: latest.attempts, attempts: latest.max_attempts },
        'retrying tracking job',
      );

      await failJob(jobId, err.message);
      metricsRegistry.recordJobOutcome('tracking', 'retried');
      // Reset to waiting for retry
      const supabaseAdmin = (await import('../config/supabase.js')).default;
      await supabaseAdmin
        .from('jobs')
        .update({ status: 'waiting', updated_at: new Date().toISOString() })
        .eq('id', jobId);

      retrying = true;
      setTimeout(() => attemptTrackingJob(jobId, io, priority), delay);
    } else {
      await failJob(jobId, err.message);
      metricsRegistry.recordJobOutcome('tracking', 'failed');
    }
  } finally {
    unregisterActiveJob(jobId);
    // The slot, or the draining place the run moved to: whichever it holds.
    slot.end();
    if (!retrying) queuedJobs.delete(jobId);
  }
}

/**
 * Run a content generation job. Call without await (fire-and-forget).
 */
export function runContentJob(jobId, io) {
  if (queuedJobs.has(jobId)) return;
  queuedJobs.add(jobId);
  void attemptContentJob(jobId, io);
}

async function attemptContentJob(jobId, io) {
  if (activeContentCount >= MAX_CONCURRENT_CONTENT) {
    setTimeout(() => attemptContentJob(jobId, io), 5000);
    return;
  }

  // Slot before the first await — see attemptTrackingJob.
  activeContentCount++;
  metricsRegistry.setActiveJobs('content', activeContentCount);
  const jobRow = await claimWaitingJob(jobId);
  if (!jobRow) {
    activeContentCount--;
    metricsRegistry.setActiveJobs('content', activeContentCount);
    queuedJobs.delete(jobId);
    return;
  }

  const abortController = new AbortController();
  registerActiveJob(jobId, abortController);
  let retrying = false;

  try {
    const { brandId, model, request } = jobRow.data;
    if (await skipStopped(jobId, brandId)) {
      metricsRegistry.recordJobOutcome('content', 'cancelled');
      return;
    }
    const proxy = createJobProxy(jobId, abortController.signal);

    const result = await processContentJob({ brandId, model, job: proxy, request });

    await completeJob(jobId, result);
    metricsRegistry.recordJobOutcome('content', 'completed');

    notifyBrand(io, brandId, 'content:generated', {
      brandId,
      generated: result.generated,
    });
  } catch (err) {
    if (abortController.signal.aborted) {
      logger.info({ jobId }, 'content job was cancelled');
      metricsRegistry.recordJobOutcome('content', 'cancelled');
      return;
    }

    logger.error({ err, jobId }, 'content job failed');

    const latest = await getJob(jobId);
    if (latest && latest.attempts < latest.max_attempts) {
      const delay = latest.attempts * 15_000;
      logger.info(
        { jobId, delayMs: delay, attempt: latest.attempts, attempts: latest.max_attempts },
        'retrying content job',
      );

      await failJob(jobId, err.message);
      metricsRegistry.recordJobOutcome('content', 'retried');
      const supabaseAdmin = (await import('../config/supabase.js')).default;
      await supabaseAdmin
        .from('jobs')
        .update({ status: 'waiting', updated_at: new Date().toISOString() })
        .eq('id', jobId);

      retrying = true;
      setTimeout(() => attemptContentJob(jobId, io), delay);
    } else {
      await failJob(jobId, err.message);
      metricsRegistry.recordJobOutcome('content', 'failed');
    }
  } finally {
    unregisterActiveJob(jobId);
    activeContentCount--;
    metricsRegistry.setActiveJobs('content', activeContentCount);
    if (!retrying) queuedJobs.delete(jobId);
  }
}

/**
 * Restart waiting jobs that have no run chain in this process. Runs at
 * startup and every minute (server.js). Returns how many it restarted.
 *
 * A job that may not run is cancelled instead, saying why: its
 * organization's plan has ended (it would track, scrape or write for an
 * organization that no longer pays for it), its brand is a demo brand, or,
 * for a tracking job, its brand was paused. Left waiting, it would only be
 * found again the next minute.
 */
export async function recoverWaitingJobs(io) {
  const jobs = (
    await listWaitingJobs({
      idleMs: RECOVERY_IDLE_MS,
      maxAgeMs: RECOVERY_MAX_AGE_MS,
    })
  ).filter((job) => !queuedJobs.has(job.id) && RECOVERABLE_TYPES.has(job.type));
  if (jobs.length === 0) return 0;
  const reasonFor = await brandStopReasons(
    jobs.map((job) => job.brand_id),
    { paused: true },
  );

  let recovered = 0;
  let cancelled = 0;
  for (const job of jobs) {
    const reason = reasonFor(job.brand_id);
    // A pause stops the brand's tracking, not the writing someone asked for.
    if (reason && (job.type === 'tracking' || reason !== PAUSED_BRAND_REASON)) {
      if (await cancelWaitingJob(job.id, reason)) cancelled++;
      continue;
    }
    if (job.type === 'tracking') {
      runTrackingJob(job.id, io, { priority: job.data?.afterPayment === true });
    } else {
      runContentJob(job.id, io);
    }
    recovered++;
  }

  if (cancelled > 0) logger.info({ cancelled }, 'cancelled waiting jobs that may not run');
  if (recovered > 0) logger.warn({ recovered }, 'restarted waiting jobs that had no run chain');
  return recovered;
}
