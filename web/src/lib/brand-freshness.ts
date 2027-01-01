import type { TrackingWindow } from '@/lib/actions/tracking';

/**
 * Whether a brand's figures are current, one rule for every page (the
 * owner's mockup of 11 Dec 2026, paused and unpaid brands): a brand is
 * stale while its tracking is paused, or once its last completed run is
 * more than 36 hours old (a nightly run missed, with room for one that comes
 * in late). A stale brand's figures stay on screen, dated: the 24h range
 * names the day of its last data ("Last data: Oct 8"), and no change against
 * the period before, no "since yesterday" and no next goal is shown, since
 * nothing new came in to move them. A brand with no run yet isn't stale: its
 * first run's notes say what is going on.
 */

/** How old a brand's last completed run may be before its figures count as stale. */
export const STALE_AFTER_MS = 36 * 3600_000;

export interface BrandFreshness {
  /** The brand's figures are old: shown dated, without changes or a next goal. */
  stale: boolean;
  /** Tracking is paused for the brand (its Tracking card in Settings). */
  paused: boolean;
  /**
   * When the brand's newest figures came in: its last completed run, or an
   * answer that came after it (Track now). Null when it has none, or before
   * it is read.
   */
  lastDataAt: string | null;
}

/** A brand whose figures are current, or not known yet: everything shows as it is. */
export const FRESH: BrandFreshness = { stale: false, paused: false, lastDataAt: null };

/** What the rule reads of a tracking window (getTrackingWindow). */
export type FreshnessWindow = Pick<TrackingWindow, 'anchored' | 'lastRunAt'>;

function timeOf(value: string | null | undefined): number | null {
  if (!value) return null;
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? ms : null;
}

/**
 * The brand's freshness from whether it is paused and its tracking window
 * (null before it is read): stale when paused, or when its last completed
 * run is over STALE_AFTER_MS old at `now`.
 */
export function brandFreshness(
  paused: boolean,
  runWindow: FreshnessWindow | null,
  now: number = Date.now(),
): BrandFreshness {
  const lastRun = timeOf(runWindow?.lastRunAt);
  // The 24h window ends at the newest answer, a Track now's after the run too.
  const newest = timeOf(runWindow?.anchored?.dateTo);
  const lastDataAt =
    newest !== null && (lastRun === null || newest >= lastRun)
      ? runWindow!.anchored!.dateTo
      : lastRun !== null
        ? runWindow!.lastRunAt
        : null;
  const old = lastRun !== null && now - lastRun > STALE_AFTER_MS;
  return { stale: paused || old, paused, lastDataAt };
}

/**
 * The window a paused brand's Prompts page opens on: the shortest that
 * reaches its last answers, a week at least, where the last 24 hours would
 * show none. Null while the brand is tracked.
 */
export function pausedRangePreset(
  { paused, lastDataAt }: BrandFreshness,
  now: number,
): '7d' | '30d' | '90d' | null {
  if (!paused) return null;
  const last = timeOf(lastDataAt);
  const days = last === null ? 0 : (now - last) / 86_400_000;
  // Under the window's own length, so the last run's answers are all inside.
  if (days < 6) return '7d';
  return days < 29 ? '30d' : '90d';
}
