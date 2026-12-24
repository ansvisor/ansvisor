/**
 * Asking the web app to pre-warm a brand's Visibility result cache after its
 * tracking run stamps, so the first open of the Overview, Mentions and
 * Citations after the run is served from the cache too. The cache lives in
 * the web app's data cache, which only the web app can write: this server
 * only tells it when (POST /api/internal/visibility-prewarm, the web's
 * lib/visibility-cache/prewarm.ts).
 *
 * Called from the stamp (run-settlement.js) once refreshForCompletedRun has
 * refreshed the run's rollups, with the stamp it wrote: the web stores
 * results inside its settling window only on that word, and only while that
 * stamp is still the brand's latest with no answer after it. The Perception
 * snapshots refresh after the rollups, unawaited by the stamp: the call
 * waits for them here (up to PERCEPTION_WAIT_MS) and says whether they were
 * written, so Perception is warmed only from fresh snapshots. A run whose
 * rollups didn't all refresh is not pre-warmed; the pages store once the
 * window passes, as without this.
 *
 * Off unless VISIBILITY_PREWARM_ENABLED is "true", PUBLIC_APP_URL is set and
 * CRON_SECRET (the same on both sides, as the report card's PDF uses) is set.
 * Fire-and-forget: it never waits on the web in the stamp's path, never
 * throws, and only logs. One call per brand at a time: a stamp while one is
 * running replaces any waiting one (the latest stamp is the one the web can
 * use), and the same stamp asked again within DEDUPE_MS is dropped.
 */

import { logger } from './logger.js';

/** How long the web may take: over its own budget (45 s) and under its function limit. */
export const PREWARM_CALL_TIMEOUT_MS = 70_000;
/** How long the call waits for the Perception snapshots before going without them. */
export const PERCEPTION_WAIT_MS = 60_000;
/** The same brand and stamp asked again within this is dropped. */
export const DEDUPE_MS = 10 * 60_000;

/** Whether pre-warming is on and can reach the web app. */
export function visibilityPrewarmEnabled(env = process.env) {
  return env.VISIBILITY_PREWARM_ENABLED === 'true' && !!env.PUBLIC_APP_URL && !!env.CRON_SECRET;
}

function webOrigin(raw) {
  try {
    return new URL(raw).origin;
  } catch {
    return null;
  }
}

/** Per brand: whether a call is running, and the one waiting behind it. */
const brands = new Map();
/** `${brandId}|${completedAt}` → when it was asked. */
const recent = new Map();

/** For tests: forget every call in flight, waiting or asked. */
export function resetVisibilityPrewarm() {
  brands.clear();
  recent.clear();
}

function settleWithin(promise, ms) {
  let timer;
  return Promise.race([
    Promise.resolve(promise).then(
      (v) => v === true,
      () => false,
    ),
    new Promise((resolve) => {
      timer = setTimeout(() => resolve(false), ms);
      timer.unref?.();
    }),
  ]).finally(() => clearTimeout(timer));
}

async function callWeb(request, { env, fetchImpl, perceptionWaitMs, timeoutMs }) {
  const { brandId, runId, completedAt } = request;
  const started = Date.now();
  const perception = await settleWithin(request.perception, perceptionWaitMs);
  const origin = webOrigin(env.PUBLIC_APP_URL);
  if (!origin) {
    logger.warn('[visibility/prewarm] PUBLIC_APP_URL is not a URL: not asked');
    return;
  }
  try {
    const res = await fetchImpl(`${origin}/api/internal/visibility-prewarm`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${env.CRON_SECRET}` },
      body: JSON.stringify({ brandId, runId, completedAt, perception }),
      signal: AbortSignal.timeout(timeoutMs),
    });
    const body = await res.json().catch(() => null);
    const views = body?.views ?? {};
    const stored = Object.values(views).filter((v) => v?.result === 'stored').length;
    const log = res.ok ? logger.info.bind(logger) : logger.warn.bind(logger);
    log(
      {
        brandId,
        runId,
        status: res.status,
        skipped: body?.skipped,
        stored,
        views: Object.keys(views).length,
        ms: Date.now() - started,
      },
      '[visibility/prewarm] the web answered',
    );
  } catch (err) {
    logger.warn(
      { err: err?.name ?? String(err), brandId, runId, ms: Date.now() - started },
      '[visibility/prewarm] the web did not answer',
    );
  }
}

/**
 * Ask the web app to pre-warm the brand's Visibility cache, as the module
 * comment says. Returns at once; the promise it returns (for tests) settles
 * when this request's call is done, dropped or replaced, and never rejects.
 *
 * @param {{ brandId: string, runId?: string | null, completedAt: string, rollups: boolean, perception?: Promise<boolean> | boolean }} request
 * @param {{ env?: NodeJS.ProcessEnv, fetchImpl?: typeof fetch, now?: () => number, perceptionWaitMs?: number, timeoutMs?: number }} [options]
 * @returns {Promise<void>}
 */
export function requestVisibilityPrewarm(request, options = {}) {
  try {
    const {
      env = process.env,
      fetchImpl = fetch,
      now = Date.now,
      perceptionWaitMs = PERCEPTION_WAIT_MS,
      timeoutMs = PREWARM_CALL_TIMEOUT_MS,
    } = options;
    if (!visibilityPrewarmEnabled(env)) return Promise.resolve();
    const { brandId, completedAt } = request ?? {};
    if (!brandId || !completedAt) return Promise.resolve();
    if (!request.rollups) {
      logger.warn(
        { brandId, runId: request.runId ?? null },
        '[visibility/prewarm] the run’s rollups did not all refresh: not asked',
      );
      return Promise.resolve();
    }

    const at = now();
    for (const [key, asked] of recent) if (at - asked > DEDUPE_MS) recent.delete(key);
    const key = `${brandId}|${completedAt}`;
    if (recent.has(key)) return Promise.resolve();
    recent.set(key, at);

    const call = {
      brandId,
      runId: request.runId ?? null,
      completedAt,
      perception: request.perception,
    };
    const deps = { env, fetchImpl, perceptionWaitMs, timeoutMs };
    const state = brands.get(brandId);
    if (state) {
      // One at a time: this one waits, replacing (and settling) any already waiting.
      state.waiting?.resolve();
      return new Promise((resolve) => {
        state.waiting = { call, resolve };
      });
    }
    return new Promise((resolve) => {
      const running = { waiting: null };
      brands.set(brandId, running);
      (async () => {
        let next = { call, resolve };
        while (next) {
          await callWeb(next.call, deps).catch(() => {});
          next.resolve();
          next = running.waiting;
          running.waiting = null;
        }
        brands.delete(brandId);
      })().catch(() => {
        brands.delete(brandId);
        resolve();
      });
    });
  } catch (err) {
    logger.warn({ err }, '[visibility/prewarm] could not be asked');
    return Promise.resolve();
  }
}

/** How long the web may take to drop a brand's cached results. */
export const CACHE_DROP_TIMEOUT_MS = 15_000;

/**
 * Ask the web app to drop a brand's cached Visibility results at once (POST
 * /api/internal/visibility-invalidate, the web's
 * lib/visibility-cache/invalidate.ts), after a change the cache's data
 * version doesn't see: a recount (brand-recount.js) rewrites the counts of
 * answers already stored, not the answers, and a demo rebuild
 * (demo/index.js) writes its answers again with the same ids and times.
 * Asked whenever the web can be reached (PUBLIC_APP_URL and CRON_SECRET),
 * the pre-warm flag aside: a web app with its cache off has nothing to drop
 * and says so. Fire-and-forget: the promise it returns (for tests) settles
 * once the web answered or didn't, and never rejects.
 *
 * @param {string} brandId
 * @param {{ env?: NodeJS.ProcessEnv, fetchImpl?: typeof fetch, timeoutMs?: number }} [options]
 * @returns {Promise<void>}
 */
export function requestVisibilityCacheDrop(brandId, options = {}) {
  const { env = process.env, fetchImpl = fetch, timeoutMs = CACHE_DROP_TIMEOUT_MS } = options;
  const origin = env.CRON_SECRET && webOrigin(env.PUBLIC_APP_URL ?? '');
  if (!brandId || !origin) return Promise.resolve();
  return (async () => {
    try {
      const res = await fetchImpl(`${origin}/api/internal/visibility-invalidate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${env.CRON_SECRET}` },
        body: JSON.stringify({ brandId }),
        signal: AbortSignal.timeout(timeoutMs),
      });
      const log = res.ok ? logger.info.bind(logger) : logger.warn.bind(logger);
      log({ brandId, status: res.status }, '[visibility/cache] the web was asked to drop a brand');
    } catch (err) {
      logger.warn(
        { err: err?.name ?? String(err), brandId },
        '[visibility/cache] the web did not answer a drop',
      );
    }
  })();
}
