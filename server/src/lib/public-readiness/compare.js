import { LIMITS, visitorCode, waitFor } from './check.js';
import { runRead } from './run.js';
import { siteOf } from './site.js';
import { readinessStore } from './store.js';

/**
 * Two sites' agent readiness side by side (#3848): the free page's own check
 * (check.js) of each, with its reads, its day of answers and its limits. A
 * comparison is at most two reads, both allowed before either begins (00712
 * readiness_compare_claim).
 *
 *   - ready (200): both sides, each a site's checks or why it couldn't be read
 *     (`reason`), with the `id` its link opens it by, and until when;
 *   - invalid (422): `field` isn't a public domain; same (422): one site twice;
 *   - hidden (200): the owner of `domain` asked us not to show its result;
 *   - visitor_limit, daily_limit, busy: as check.js.
 *
 * What was shown is kept 30 days for its link, which reads nothing.
 */

export const COMPARISON = Object.freeze({
  keptDays: 30,
  /** Comparisons kept in 24 hours; past it one is shown, with no link. */
  daily: 500,
});

const DAY_MS = 24 * 60 * 60 * 1000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

const answer = (status, code, extra = {}) => ({ status, body: { code, ...extra } });

function siteOrNull(input) {
  try {
    return siteOf(input);
  } catch {
    return null;
  }
}

/** A site's half of the comparison, as it is shown and kept. */
function sideOf(domain, { status, result, checkedAt }) {
  if (status !== 'done') return { domain, checkedAt, ...result };
  const { level, of, levels, checks } = result;
  return { domain, checkedAt, level, of, levels, checks };
}

const shown = ({ id, created_at }, { site, rival }) =>
  answer(200, 'ready', {
    id,
    keptUntil: new Date(Date.parse(created_at) + COMPARISON.keptDays * DAY_MS).toISOString(),
    site,
    rival,
  });

/**
 * @param {{ site: unknown, rival: unknown }} input - what the visitor typed
 * @param {{ ip?: string }} visitor
 */
export async function compareSites(
  input,
  { ip },
  { store = readinessStore(), run = runRead, limits = LIMITS, waitMs, pollMs } = {},
) {
  const site = siteOrNull(input.site);
  if (!site) return answer(422, 'invalid', { field: 'site' });
  const rival = siteOrNull(input.rival);
  if (!rival) return answer(422, 'invalid', { field: 'rival' });
  if (site === rival) return answer(422, 'same');

  const domains = [site, rival];
  const claim = await store.claimPair(domains, visitorCode(ip), limits);
  switch (claim?.code) {
    case 'claims':
      break;
    case 'hidden':
      return answer(200, 'hidden', { domain: domains[claim.site] });
    case 'visitor_limit':
      return answer(429, 'visitor_limit', { retryAfter: claim.retry_after });
    case 'daily_limit':
    case 'busy':
      return answer(503, claim.code);
    default:
      throw new Error('readiness: unknown claim');
  }

  /** One site's answer: kept, being read for someone else, or read now. */
  const answered = async (domain, one) => {
    if (one.code === 'ready') return { ...one, checkedAt: one.checked_at };
    if (one.code === 'reading') {
      const found = await waitFor(domain, store, { waitMs, pollMs });
      return found && { ...found, checkedAt: found.created_at };
    }
    const read = await run(domain);
    await store.finish(domain, one.claim, read);
    return { ...read, claim: one.claim, checkedAt: new Date().toISOString() };
  };
  // Both to their end, so a read begun is always stored.
  const settled = await Promise.allSettled(domains.map((d, i) => answered(d, claim.claims[i])));
  const failed = settled.find((s) => s.status === 'rejected');
  if (failed) throw failed.reason;
  const [a, b] = settled.map((s) => s.value);
  // An answer without its checks was kept by the version before this one.
  if ([a, b].some((x) => !x || (x.status === 'done' && !x.result.checks))) {
    return answer(503, 'busy');
  }

  const result = { site: sideOf(site, a), rival: sideOf(rival, b) };
  const kept = await store.keepComparison(
    { site, rival, siteClaim: a.claim, rivalClaim: b.claim, result },
    COMPARISON.daily,
  );
  return kept ? shown(kept, result) : answer(200, 'ready', { ...result });
}

/** A comparison by its link's id: what was shown, never read again. */
export async function openComparison(id, { store = readinessStore() } = {}) {
  const kept = typeof id === 'string' && UUID.test(id) ? await store.comparison(id) : null;
  return kept ? shown(kept, kept.result) : answer(404, 'gone');
}
