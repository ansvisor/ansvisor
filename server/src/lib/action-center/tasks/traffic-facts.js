/**
 * What an AI traffic action's signals say about its pages (AC queue 2,
 * 12-10): the first page's AI visits now and before, the platforms sending
 * them, what those visitors do there in Google Analytics against the whole
 * site, the prompts naming its pages as their target URL, and a bridge
 * links action's suggested pairs.
 *
 * Read from what the nightly pass already stored: the detector's targets
 * (signals/library/detect.js), the traffic evidence attached to them
 * (signals/record.js attachTrafficEvidence) and the action's payload. No
 * fetch and no model.
 */

import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
/** AI referrers by the name their platform goes by (the weekly digest's list). */
const PLATFORM_NAMES = require('../../traffic-digest/platform-names.json');

/** The signals about AI visits to pages (signals/record.js, detect.js). */
export const TRAFFIC_KINDS = Object.freeze(
  new Set([
    'ai_traffic_slipping',
    'ai_traffic_drop',
    'ai_landing_page_winner',
    'ai_landing_underperforming',
    'converting_page_slipping',
    'ai_visits_weekly_drop',
    'page_opportunity',
    'bridge_link_gap',
  ]),
);

/**
 * A platform the list names: the snippet's beacon is public, so a source key
 * can be anything a caller sent, "constructor" included. Not "unknown".
 */
const listedPlatform = (platform) =>
  typeof platform === 'string' && platform !== 'unknown' && Object.hasOwn(PLATFORM_NAMES, platform);

/** Platforms a step names as sending the visits. */
const LISTED_PLATFORMS = 3;

const str = (value) => (typeof value === 'string' ? value.trim() : '');
const list = (value) => (Array.isArray(value) ? value : []);
const num = (value) =>
  value === null || value === undefined || value === '' || !Number.isFinite(Number(value))
    ? null
    : Number(value);
const isAddress = (value) => /^https?:\/\//i.test(value) || value.startsWith('/');

/** A page's path, as the detector's pages and the evidence's may differ in host. */
function pathKey(value) {
  let path = str(value);
  try {
    path = new URL(path).pathname;
  } catch {
    // A path already.
  }
  return (path.replace(/\/+$/, '') || '/').toLowerCase();
}

/**
 * `{ visits, platforms, engaged, siteEngaged, keyRate, siteKeyRate,
 * keyEvents, keyEventsBefore, citable, citableTotal, links }`, or null for
 * an action with no AI traffic signal or not about pages. `visits` is the
 * first page's `{ now, before }`; rates are shares of its AI visits (null
 * where Analytics doesn't measure them); `citable` the prompts naming its
 * pages as their target URL, `{ id, text }`.
 */
export function trafficFacts(payload = {}, signals = []) {
  const found = list(signals).filter((signal) => signal && TRAFFIC_KINDS.has(signal.kind));
  if (str(payload.targetEntity) !== 'pages' || found.length === 0) return null;

  const named = list(payload.targets)
    .flatMap((target) => [str(target?.id), str(target?.label)])
    .find(isAddress);
  const first = named || str(found[0].payload?.landingPage) || null;
  const key = first ? pathKey(first) : null;
  const same = (value) => key !== null && str(value) !== '' && pathKey(value) === key;

  const targets = found.flatMap((signal) => list(signal.payload?.targets));
  const target = targets.find((t) => t && (same(t.id) || same(t.label))) ?? null;
  const referrals = found.flatMap((signal) => list(signal.payload?.referrals));
  const referral = referrals.find((r) => r && same(r.page)) ?? null;

  // The evidence's two windows are its own; else the detector's.
  const visits = referral
    ? { now: num(referral.sessions), before: num(referral.before) }
    : target && num(target.now) !== null
      ? { now: num(target.now), before: num(target.before) }
      : null;
  const platforms = list(referral?.platforms)
    .filter((visit) => listedPlatform(visit?.platform) && (num(visit.sessions) ?? 0) > 0)
    .map((visit) => PLATFORM_NAMES[str(visit.platform)])
    .slice(0, LISTED_PLATFORMS);
  const site = (field) =>
    num(payload[field]) ??
    found.map((signal) => num(signal.payload?.[field])).find((value) => value !== null) ??
    null;

  const citable = [
    ...new Map(
      found
        .flatMap((signal) => list(signal.payload?.citablePrompts))
        .filter((p) => str(p?.id) && str(p?.text))
        .map((p) => [str(p.id), { id: str(p.id), text: str(p.text) }]),
    ).values(),
  ];
  const citableTotal = Math.max(
    citable.length,
    ...found.map((signal) => num(signal.payload?.citablePromptsTotal) ?? 0),
  );

  const links = list(payload.linkPairs)
    .filter((pair) => isAddress(str(pair?.from)) && isAddress(str(pair?.to)))
    .map((pair) => ({
      from: str(pair.from),
      to: str(pair.to),
      anchor: str(pair.anchor) || null,
      reason: str(pair.reason) || null,
    }));

  return {
    visits,
    platforms: [...new Set(platforms)],
    engaged: num(target?.engagedRate),
    siteEngaged: site('siteEngagedRate'),
    keyRate: num(target?.keyRate),
    siteKeyRate: site('siteKeyRate'),
    keyEvents: num(target?.keyEvents),
    keyEventsBefore: num(target?.keyEventsBefore),
    citable,
    citableTotal,
    links,
  };
}
