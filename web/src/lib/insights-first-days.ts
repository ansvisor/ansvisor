/**
 * A brand's first days on the Overview (the owner's mockup, 17 Dec 2026):
 * until its answers cover three days, a trend line has one or two points and
 * every "vs previous period" compares next to nothing. The Overview then
 * shows its first measurement next to its competitors as bars, with no
 * change anywhere, and puts that comparison first.
 */

/** The day the trend line takes over from the first measurement's bars. */
export const TREND_FROM_DAY = 3;

const DAY_MS = 86_400_000;

/** A timestamp's UTC day, as a count of days (the rollups' days are UTC). */
function utcDay(ms: number): number {
  return Math.floor(ms / DAY_MS);
}

/**
 * Whether the brand is in its first days: its answers can't yet cover
 * `TREND_FROM_DAY` distinct UTC days. A brand's answers never come before
 * the brand was created, so a brand created today or yesterday (UTC) is in
 * its first days on any range; that holds on the default 24h view too, whose
 * trend has a point or two whatever the brand's age.
 *
 * Never when the trend read already has three or more days (a range with
 * data on 3+ days), nor for the demo brand (sample data from days before it
 * was created), nor without a creation date to go by.
 */
export function isFirstDays({
  createdAt,
  isDemo = false,
  trendDays,
  now = Date.now(),
}: {
  /** The brand's created_at (ISO). */
  createdAt: string | null | undefined;
  isDemo?: boolean;
  /** The days ('YYYY-MM-DD') the trend read has points on; null when it wasn't read. */
  trendDays: readonly string[] | null;
  now?: number;
}): boolean {
  if (isDemo || !createdAt) return false;
  if (trendDays && new Set(trendDays).size >= TREND_FROM_DAY) return false;
  const created = Date.parse(createdAt);
  if (Number.isNaN(created)) return false;
  // Days the brand has existed on, today included.
  const days = utcDay(now) - utcDay(created) + 1;
  return days < TREND_FROM_DAY;
}

/** A brand on the leaderboard, as the first measurement reads it. */
export interface FirstMeasurementBrand {
  name: string;
  score: number | null;
  isOwnBrand: boolean;
}

/** Competitors shown as bars, besides the brand. */
export const FIRST_MEASUREMENT_COMPETITORS = 6;

/**
 * The first measurement's bars, in the leaderboard's order: the strongest
 * `limit` competitors and the brand, wherever it ranks.
 */
export function firstMeasurementBars<B extends FirstMeasurementBrand>(
  brands: readonly B[],
  limit = FIRST_MEASUREMENT_COMPETITORS,
): B[] {
  let competitors = 0;
  return brands.filter((b) => b.isOwnBrand || competitors++ < limit);
}

const round1 = (n: number) => Math.round(n * 10) / 10;

/**
 * The brand's rank and its gap to the leader: behind the brand at #1, or,
 * at #1 itself, ahead of #2 (tied at a gap of 0). Null without the brand or
 * another brand to compare with.
 */
export function firstMeasurementStanding(brands: readonly FirstMeasurementBrand[]): {
  rank: number;
  count: number;
  other: { name: string; gap: number; side: 'behind' | 'ahead' | 'tied' };
} | null {
  const i = brands.findIndex((b) => b.isOwnBrand);
  if (i < 0 || brands.length < 2) return null;
  const own = brands[i].score ?? 0;
  const other = i === 0 ? brands[1] : brands[0];
  const gap = round1(Math.abs((other.score ?? 0) - own));
  return {
    rank: i + 1,
    count: brands.length,
    other: { name: other.name, gap, side: gap === 0 ? 'tied' : i === 0 ? 'ahead' : 'behind' },
  };
}
