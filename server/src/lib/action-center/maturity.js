/**
 * Data maturity (AC maturity plan, PR 4): how much evidence a kind of action
 * waits for before the nightly run publishes it. Until then its finding is
 * watched ("İzleniyor" on Today), with how far it has come, and its
 * candidate keeps waiting in the queue.
 *
 *  - AI-answer kinds (they need `tracking`) wait for `answerRuns` tracking
 *    runs: seven answers for each prompt × platform;
 *  - trend kinds wait for `trendDays` days of each trend source they need
 *    (Search Console, Analytics, AI traffic);
 *  - Site Audit, technical and setup kinds wait for nothing: their evidence
 *    is the site itself;
 *  - urgent kinds wait for nothing either, except a brand-wide drop, which
 *    is urgent once it has held `dropNights` nights;
 *  - every kind that waits for runs, days or nights also waits for its
 *    finding to last `lastingRuns` nightly passes (Plan v3, item 8): a
 *    signal still open that the pass has found on 3 nights, tonight's
 *    included. A single day's swing in AI answers is normal, so a one-night
 *    drop is watched, never acted on; a signal that closes sooner never
 *    opens an action.
 *
 * A kind that needs several waits for all of them. Pure: the facts are read
 * by maturity-read.js.
 */

import { resolve } from '../../config/action-engine.js';

const DAY_MS = 86_400_000;

/** Certain and costly when late: published the night they are found. */
export const URGENT_KINDS = Object.freeze([
  // An AI crawler blocked from the site, or from a page AI answers cite.
  'fix_crawler_access',
  // A page AI answers send people to that is down or gone.
  'fix_broken_citation_targets',
]);

/** A brand-wide drop: urgent once it has held its nights. */
export const DROP_KINDS = Object.freeze(['recover_visibility']);

/** Sources whose data builds up over days: trend kinds wait for them. */
export const TREND_SOURCES = Object.freeze(['search_console', 'analytics', 'ai_traffic']);

/**
 * What a kind of action waits for, from what it needs.
 *
 * @param {{ id: string, requires?: string[] }} definition
 * @returns {{ unit: 'runs' | 'days' | 'nights' | 'lasting', source?: string, need: number }[]}
 */
export function maturityWaits(definition, thresholds = resolve().maturity) {
  if (URGENT_KINDS.includes(definition.id)) return [];
  if (DROP_KINDS.includes(definition.id)) {
    return [{ unit: 'nights', need: thresholds.dropNights }, lastingWait(thresholds)];
  }
  const requires = definition.requires ?? [];
  const waits = [];
  if (requires.includes('tracking')) waits.push({ unit: 'runs', need: thresholds.answerRuns });
  for (const source of TREND_SOURCES) {
    if (requires.includes(source)) waits.push({ unit: 'days', source, need: thresholds.trendDays });
  }
  return waits.length > 0 ? [...waits, lastingWait(thresholds)] : waits;
}

/** A finding's wait to last: nightly passes its oldest open signal was found in. */
function lastingWait(thresholds) {
  return { unit: 'lasting', need: thresholds.lastingRuns };
}

/**
 * Nightly passes the oldest of these signals has lasted, tonight's included:
 * 1 the night it was found. `passes` are the recorded passes' times (signal
 * runs, tonight's not yet recorded); a pass recorded after a signal was
 * detected found it, as an open signal a pass no longer finds is closed
 * (signals/record.js).
 */
function passesLasted(signals, passes) {
  const first = signals
    .map((signal) => Date.parse(signal.detected_at ?? ''))
    .filter(Number.isFinite)
    .sort((a, b) => a - b)[0];
  if (first === undefined) return 1;
  return 1 + passes.map((at) => Date.parse(at)).filter((at) => at >= first).length;
}

/**
 * Nights the oldest of these signals has been open: 1 the night it was
 * found. Rounded, not floored: a pass runs at about the same time each night,
 * a little earlier or later.
 */
function nightsOpen(signals, now) {
  const first = signals
    .map((signal) => Date.parse(signal.detected_at ?? ''))
    .filter(Number.isFinite)
    .sort((a, b) => a - b)[0];
  if (first === undefined) return 1;
  return Math.max(1, Math.round((now.getTime() - first) / DAY_MS) + 1);
}

/**
 * Whether a kind's evidence is mature tonight, and if not, what it is
 * waiting for: the wait with the most still to come.
 *
 * @param {{ id: string, requires?: string[] }} definition
 * @param {{ runs: number, days?: Record<string, number>, signals?: object[], passes?: string[], now: Date }} facts
 *   `runs`: the brand's tracking runs, tonight's included; `days`: days of
 *   data per trend source; `signals`: the finding's signals; `passes`: the
 *   latest recorded nightly passes' times
 * @returns {{ mature: boolean, wait: { unit: string, source?: string, have: number, need: number } | null }}
 */
export function maturityOf(definition, facts, thresholds = resolve().maturity) {
  const waiting = maturityWaits(definition, thresholds)
    .map((wait) => ({
      ...wait,
      have:
        wait.unit === 'runs'
          ? facts.runs
          : wait.unit === 'nights'
            ? nightsOpen(facts.signals ?? [], facts.now)
            : wait.unit === 'lasting'
              ? // Without the passes read (an older caller), the wait isn't judged.
                facts.passes
                ? passesLasted(facts.signals ?? [], facts.passes)
                : wait.need
              : (facts.days?.[wait.source] ?? 0),
    }))
    .filter((wait) => wait.have < wait.need)
    .sort((a, b) => b.need - b.have - (a.need - a.have));
  if (waiting.length === 0) return { mature: true, wait: null };
  const [{ unit, source, have, need }] = waiting;
  return { mature: false, wait: { unit, ...(source ? { source } : {}), have, need } };
}
