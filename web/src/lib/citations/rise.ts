import { DECAY_MIN_PEAK_CITATIONS, DECAY_MIN_PEAK_DAYS, DECAY_WINDOW_DAYS } from './decay';

/**
 * Citation rise: which cited pages AI cites more than the week before, the
 * other half of decay.ts.
 *
 *   - The latest DECAY_WINDOW_DAYS tracking days are compared with the same
 *     number before them. (Against the page's weakest week, pages that were
 *     falling again still looked like rising.)
 *   - Only prompts asked in both weeks count, which the read sees to
 *     (citation_url_rise): prompts added in between bring citations of their own.
 *   - A platform may start citing more pages in every answer (ChatGPT went from
 *     about 3 to 12 in a day). The read (00783) also counts the page's citations
 *     now at each platform's level of the week before: the page's `level`.
 *   - A page rose when its level is RISE_MIN_GROWTH times its citations of the
 *     week before or more, and at least 5, on 3 days now.
 *
 * It is 'new' when nothing cited it earlier in the period, 'recovering' when
 * it was cited clearly more in an earlier week of the period, else 'rising'.
 */

/** How many times its citations of the week before a page needs. */
export const RISE_MIN_GROWTH = 2;
/** Below this share of its best earlier week, a rising page is recovering. */
const RECOVERING_BELOW = 0.9;

export type RiseStatus = 'new' | 'rising' | 'recovering';

export interface RiseResult {
  status: RiseStatus;
  /** Citations in the latest week. */
  now: number;
  /** Citations in the week before it. */
  prev: number;
}

export interface RiseWeeks {
  /** The first days of the two weeks, 'YYYY-MM-DD'. */
  prevFrom: string;
  nowFrom: string;
}

/**
 * How one page rose, or null when it didn't.
 *
 * @param trackedDays the period's days with answers, oldest first
 * @param cited the page's citations by day
 * @param level its citations now, at the platforms' level of the week before
 */
export function pageRise(
  trackedDays: string[],
  cited: Map<string, number>,
  weeks: RiseWeeks,
  level: number,
): RiseResult | null {
  let now = 0;
  let nowDays = 0;
  let prev = 0;
  let before = 0;
  for (const [day, count] of cited) {
    if (day >= weeks.nowFrom) {
      now += count;
      if (count > 0) nowDays += 1;
    } else {
      before += count;
      if (day >= weeks.prevFrom) prev += count;
    }
  }
  if (level < DECAY_MIN_PEAK_CITATIONS || nowDays < DECAY_MIN_PEAK_DAYS) return null;
  if (level < RISE_MIN_GROWTH * prev) return null;
  if (before === 0) return { status: 'new', now, prev };

  const earlier = trackedDays.filter((day) => day < weeks.nowFrom);
  let best = 0;
  for (let start = 0; start + DECAY_WINDOW_DAYS <= earlier.length; start += 1) {
    let sum = 0;
    for (let i = start; i < start + DECAY_WINDOW_DAYS; i += 1) sum += cited.get(earlier[i]) ?? 0;
    best = Math.max(best, sum);
  }
  return { status: now < RECOVERING_BELOW * best ? 'recovering' : 'rising', now, prev };
}
