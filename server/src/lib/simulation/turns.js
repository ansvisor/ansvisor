import { AsyncLocalStorage } from 'node:async_hooks';
import { randomUUID } from 'node:crypto';
import supabaseAdmin from '../../config/supabase.js';
import { logger } from '../logger.js';
import { ReaderStop } from './reader-stop.js';

/**
 * Turns at the reading model. Every model call a simulation makes on our keys
 * waits for its turn here, whichever brand, side or API process it is of: so
 * many are under way at once (00841), and the brands take turns. A call the
 * provider puts off (Busy) goes back in the line and is asked again after the
 * time the provider gave: it is no failure of the run's.
 *
 * A workspace's own AI key has a line of its own (ownTurn), in this process
 * alone: it never waits for the others, nor they for it.
 *
 * A call waits LONGEST_MS at most without any of its brand's calls coming
 * back; then it is a ReaderStop `busy`, which ends the run with nothing counted.
 */

/** Calls under way at once on our keys, unless SIMULATION_CALLS_AT_ONCE says. */
export const DEFAULT_AT_ONCE = 8;
/** On one workspace's own key. */
const OWN_AT_ONCE = 6;
export const LONGEST_MS = 60 * 60_000;
/** How often a line that waits is looked at again, and one that doesn't is kept alive. */
const LOOK_MS = 1_000;
const KEEP_MS = 15_000;
/** A look that takes longer failed. */
const LOOK_TIMEOUT_MS = 15_000;
/** Looks that fail in a row before the line is taken to be broken. */
const GIVE_UP_AFTER = 60;
/** Waits where the provider didn't say how long, and the longest one of any. */
const BACK_OFF_S = [5, 10, 20, 40, 60];
const LONGEST_HOLD_S = 300;
/** A run that has waited for less isn't shown as waiting. */
const SHOWN_AFTER_MS = 3_000;

export function callsAtOnce(env = process.env) {
  const value = Number(env.SIMULATION_CALLS_AT_ONCE);
  return Number.isInteger(value) && value > 0 ? value : DEFAULT_AT_ONCE;
}

/** The provider can't take the call now: ask again in `seconds`, or null when it didn't say. */
export class Busy extends Error {
  constructor(seconds, cause) {
    super('The model is busy', { cause });
    this.name = 'Busy';
    this.seconds = seconds;
  }
}

/**
 * Whether a failed call only has to wait: too many at once (429), the provider
 * overloaded (529), or credit held by the calls under way (a 402 that says
 * when to come back; one that doesn't is a lack of credit). Null for any other.
 */
export function busyOf(error) {
  const cause = error?.lastError ?? error;
  const status = cause?.status ?? cause?.statusCode;
  const headers = cause?.headers ?? cause?.responseHeaders;
  const after = headers?.get?.('retry-after') ?? headers?.['retry-after'];
  const given = Number(after) >= 0 ? Number(after) : (Date.parse(after) - Date.now()) / 1000;
  const seconds = after && Number.isFinite(given) ? Math.max(1, Math.ceil(given)) : null;
  if (status === 429 || status === 529 || (status === 402 && seconds !== null))
    return new Busy(seconds, cause);
  return null;
}

/** Its result, or a failure once it takes too long: a line never hangs on one look. */
function inTime(work) {
  let timer;
  const late = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error('turns: no answer in time')), LOOK_TIMEOUT_MS);
    timer.unref?.();
  });
  return Promise.race([work, late]).finally(() => clearTimeout(timer));
}

/**
 * A line. `give` is asked what this process may do: it gets the calls under
 * way and waiting, by brand, and gives back how many more each may make.
 *
 * @param {(calls: { of: string, running: number, waiting: number }[], holdSeconds: number) =>
 *   Promise<{ turn_of: string, given: number }[]>} give
 */
export function makeLine(
  give,
  { lookMs = LOOK_MS, longestMs = LONGEST_MS, now = () => Date.now() } = {},
) {
  /** @type {Map<string, { running: number, waiting: object[], heardAt: number }>} */
  const brands = new Map();
  let [timer, looking, again, misses] = [null, false, false, 0];
  /** Seconds to wait that weren't told yet, until when it was told, and waits of unknown length in a row. */
  let [hold, heldUntil, putOff] = [0, 0, 0];

  const brandOf = (of) => {
    if (!brands.has(of)) brands.set(of, { running: 0, waiting: [], heardAt: 0 });
    return brands.get(of);
  };
  const drop = (brand, waiter, error) => {
    brand.waiting.splice(brand.waiting.indexOf(waiter), 1);
    waiter.reject(error);
  };

  async function look() {
    if (looking) {
      again = true;
      return;
    }
    looking = true;
    clearTimeout(timer);
    for (const brand of brands.values())
      for (const waiter of [...brand.waiting])
        if (now() - Math.max(waiter.since, brand.heardAt) >= Math.min(longestMs, waiter.longestMs))
          drop(brand, waiter, new ReaderStop('busy'));
    for (const [of, brand] of brands)
      if (!brand.running && !brand.waiting.length) brands.delete(of);
    const asked = hold;
    hold = 0;
    try {
      const calls = [...brands].map(([of, b]) => ({
        of,
        running: b.running,
        waiting: b.waiting.length,
      }));
      for (const { turn_of: of, given } of await inTime(give(calls, asked))) {
        const brand = brandOf(of);
        for (const waiter of brand.waiting.splice(0, given)) {
          brand.running += 1;
          waiter.resolve();
        }
      }
      misses = 0;
    } catch (err) {
      hold = Math.max(hold, asked);
      misses += 1;
      logger.warn({ err, misses }, 'simulation: turns not taken');
      if (misses >= GIVE_UP_AFTER)
        for (const brand of brands.values())
          for (const waiter of [...brand.waiting]) drop(brand, waiter, err);
    }
    looking = false;
    const waits = [...brands.values()].some((b) => b.waiting.length);
    if (again && !misses) {
      again = false;
      return look();
    }
    again = false;
    if (brands.size) {
      timer = setTimeout(look, waits ? lookMs : KEEP_MS);
      timer.unref?.();
    }
  }

  const turn = (of, since, longest) =>
    new Promise((resolve, reject) => {
      brandOf(of).waiting.push({ resolve, reject, since, longestMs: longest });
      look();
    });

  /** Makes one call in its turn, as often as the provider puts it off. */
  return async function inLine(of, ask, { longest = Infinity, watch, putOffBy = busyOf } = {}) {
    const since = now();
    // Put off once, it waits until it is answered, through each further try.
    let putBack = false;
    watch?.waits(1);
    try {
      for (;;) {
        await turn(of, since, longest);
        const brand = brandOf(of);
        const counts = !putBack;
        if (counts) watch?.goes(1);
        let busy = null;
        try {
          const answer = await ask();
          putOff = 0;
          return answer;
        } catch (err) {
          busy = putOffBy(err);
          if (!busy) throw err;
          putBack = true;
          // Several put off together are one.
          if (busy.seconds === null && now() >= heldUntil) putOff += 1;
          const back = BACK_OFF_S[Math.min(Math.max(putOff, 1), BACK_OFF_S.length) - 1];
          const seconds = Math.min(LONGEST_HOLD_S, busy.seconds ?? back);
          hold = Math.max(hold, seconds);
          heldUntil = Math.max(heldUntil, now() + seconds * 1000);
        } finally {
          brand.running -= 1;
          if (counts) watch?.goes(-1);
          // Put off, it is in the line again at once, and the look comes with that.
          if (!busy) {
            brand.heardAt = now();
            look();
          }
        }
      }
    } finally {
      watch?.waits(-1);
    }
  };
}

/**
 * The turns among the brands of one process, as take_simulation_turns (00841)
 * gives them among all: a free place goes to the brand with the fewest calls
 * under way, and among equals to the one whose last turn is longest ago.
 */
export function giveHere(most, now = () => Date.now()) {
  const last = new Map();
  let [until, count] = [0, 0];
  return async (calls, holdSeconds) => {
    if (holdSeconds) until = Math.max(until, now() + holdSeconds * 1000);
    if (until > now()) return [];
    const rows = calls.map((c) => ({ ...c, given: 0 }));
    let free = most - rows.reduce((sum, r) => sum + r.running, 0);
    for (; free > 0; free -= 1) {
      const [next] = rows
        .filter((r) => r.waiting > r.given)
        .sort(
          (a, b) =>
            a.running + a.given - b.running - b.given ||
            (last.get(a.of) ?? 0) - (last.get(b.of) ?? 0),
        );
      if (!next) break;
      next.given += 1;
      last.set(next.of, (count += 1));
    }
    return rows.filter((r) => r.given).map((r) => ({ turn_of: r.of, given: r.given }));
  };
}

const PROCESS = randomUUID();
/** Ours, shared by every process through the database. */
const ours = makeLine(async (calls, holdSeconds) => {
  const { data, error } = await supabaseAdmin.rpc('take_simulation_turns', {
    p_process: PROCESS,
    p_calls: calls,
    p_most: callsAtOnce(),
    p_hold_seconds: holdSeconds,
  });
  if (error) throw new Error(`simulation turns not taken: ${error.message}`);
  return data ?? [];
});

/** Whose calls these are, for what is called inside `forBrand`. */
const scope = new AsyncLocalStorage();

/**
 * Tells `onLine` when a run starts only to wait, and when its calls come back
 * again. `goes` is how many are under way, `waits` how many aren't done. The
 * wait goes on through a try that is put off: only an answer ends it.
 */
function watchOf(onLine) {
  let [under, open, since, timer, shown] = [0, 0, null, null, false];
  const look = () => {
    clearTimeout(timer);
    if (!open || under || shown) return;
    since ??= Date.now();
    const left = Math.max(0, since + SHOWN_AFTER_MS - Date.now());
    timer = setTimeout(() => onLine((shown = true)), left);
    timer.unref?.();
  };
  return {
    goes(n) {
      under += n;
      look();
    },
    waits(n) {
      open += n;
      if (n < 0) {
        // One came back: one put off still waits.
        since = null;
        if (shown) onLine((shown = false));
      }
      look();
    },
  };
}

/**
 * Runs `work` with its model calls in the brand's turn.
 *
 * @template T
 * @param {{ brandId: string, longestMs?: number, onLine?: (inLine: boolean) => void }} who -
 *   `longestMs` for what a person waits for on the screen
 * @param {() => Promise<T>} work
 * @returns {Promise<T>}
 */
export const forBrand = ({ brandId, longestMs, onLine }, work) =>
  scope.run({ brandId, longest: longestMs, watch: onLine && watchOf(onLine) }, work);

/** One call on our keys, in its turn. */
export function ourTurn(ask) {
  const { brandId = PROCESS, longest, watch } = scope.getStore() ?? {};
  return ours(brandId, ask, { longest, watch });
}

const own = new Map();
/** One call on a workspace's own key, in that key's own line. `putOffBy` as busyOf. */
export function ownTurn(orgId, ask, putOffBy = busyOf) {
  if (!own.has(orgId)) own.set(orgId, makeLine(giveHere(OWN_AT_ONCE)));
  const { brandId = orgId, longest, watch } = scope.getStore() ?? {};
  return own.get(orgId)(brandId, ask, { longest, watch, putOffBy });
}
