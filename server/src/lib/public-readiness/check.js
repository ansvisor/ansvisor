import { createHmac } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { anonymousIpKey } from '../../middleware/rate-limiter.js';
import { RUN_MS, runRead } from './run.js';
import { siteOf } from './site.js';
import { readinessStore } from './store.js';

/**
 * One check on the free agent readiness page (#3833), answered with a code
 * the page words:
 *
 *   - ready (200): the site's level and its first fixes;
 *   - unreadable (200): why the site couldn't be read (`reason`);
 *   - invalid (422): not a public domain;
 *   - visitor_limit (429): the visitor's hour is used up (`retryAfter`, seconds);
 *   - daily_limit, busy (503): the page's day, or its places, are taken.
 *
 * The limits are counted in the database (00707), so they hold across every
 * instance of the API.
 */

export const LIMITS = Object.freeze({
  /** Checks one visitor asks for in an hour. */
  hourly: 5,
  /** Sites read in 24 hours, by everyone. */
  daily: 300,
  /** Sites read at the same time. */
  atOnce: 3,
  /** A read not finished by then belonged to an instance that stopped. */
  leaseSeconds: RUN_MS / 1000 + 15,
});

const POLL_MS = 1_500;

/**
 * The visitor, for the hourly limit: a code made from the address with a key
 * only the server has. The address itself is never stored, and the code is
 * removed after an hour.
 */
export function visitorCode(ip, secret = process.env.SUPABASE_SERVICE_ROLE_KEY) {
  if (!secret) throw new Error('readiness: no key to code visitors with');
  return createHmac('sha256', secret)
    .update(`agent-readiness-visitor:${anonymousIpKey(ip)}`)
    .digest('hex');
}

const answer = (status, code, extra = {}) => ({ status, body: { code, ...extra } });

const stored = (domain, { status, result }) =>
  status === 'done'
    ? answer(200, 'ready', { domain, result })
    : answer(200, 'unreadable', { domain, ...result });

/** Another visitor's read of the same site: its answer once it is there. */
async function waitFor(domain, store, { waitMs, pollMs }) {
  const until = Date.now() + waitMs;
  while (Date.now() < until) {
    await sleep(pollMs);
    const found = await store.answer(domain);
    if (found) return stored(domain, found);
  }
  return answer(503, 'busy');
}

/**
 * @param {unknown} input - what the visitor typed
 * @param {{ ip?: string }} visitor
 */
export async function checkSite(
  input,
  { ip },
  {
    store = readinessStore(),
    run = runRead,
    limits = LIMITS,
    waitMs = RUN_MS + 2_000,
    pollMs = POLL_MS,
  } = {},
) {
  let domain;
  try {
    domain = siteOf(input);
  } catch {
    return answer(422, 'invalid');
  }
  const claim = await store.claim(domain, visitorCode(ip), limits);
  switch (claim?.code) {
    case 'ready':
      return stored(domain, claim);
    case 'reading':
      return waitFor(domain, store, { waitMs, pollMs });
    case 'visitor_limit':
      return answer(429, 'visitor_limit', { retryAfter: claim.retry_after });
    case 'daily_limit':
    case 'busy':
      return answer(503, claim.code);
    case 'claimed': {
      const read = await run(domain);
      await store.finish(domain, claim.claim, read);
      return stored(domain, read);
    }
    default:
      throw new Error('readiness: unknown claim');
  }
}
