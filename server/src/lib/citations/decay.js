/**
 * Citation decay (#3648): whether a cited page stopped being cited.
 *
 * The same rule as Citations › Decay (web/src/lib/citations/decay.ts), with
 * its thresholds in config/action-engine.js (library.decay*), so the page and
 * the Action Center agree on which pages decayed:
 *
 *   - A tracking day is a day with at least one answer; a day without one is
 *     a gap, counted neither as a zero nor towards a window.
 *   - Rates are compared, citations ÷ answers, in windows of `windowDays`
 *     tracking days. The peak is the best window ending before the latest
 *     one starts, with `minPeakCitations` on `minPeakDays` days.
 *   - The page decayed when it lost `minDecline` of the peak, both of its rate
 *     and of its count, so prompts added since can't fake a fall. A page
 *     first cited in the last `newPageDays` tracking days isn't judged.
 *   - "stopped": no citation in the latest window; otherwise "fading".
 */

const DAY_MS = 86_400_000;

/** The rule's thresholds from the engine's library group. */
export function decayRule(t) {
  return {
    windowDays: t.decayWindowDays,
    minPeakCitations: t.decayMinPeakCitations,
    minPeakDays: t.decayMinPeakDays,
    minDecline: t.decayMinDecline,
    newPageDays: t.decayNewPageDays,
  };
}

function daysBetween(from, to) {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS);
}

/**
 * Every calendar day from `from` to `to` (inclusive), with the answers the
 * read returned for it (0 where it returned none).
 *
 * @param {string} from 'YYYY-MM-DD'
 * @param {string} to 'YYYY-MM-DD'
 * @param {Array<{ day: string, answers: number }>} answers
 */
export function fillDays(from, to, answers) {
  const byDay = new Map((answers ?? []).map((d) => [d.day, Number(d.answers) || 0]));
  const out = [];
  for (let t = Date.parse(`${from}T00:00:00Z`); t <= Date.parse(`${to}T00:00:00Z`); t += DAY_MS) {
    const day = new Date(t).toISOString().slice(0, 10);
    out.push({ day, answers: byDay.get(day) ?? 0 });
  }
  return out;
}

/**
 * How one page decayed, or null when it didn't or can't be judged.
 *
 * @param {Array<{ day: string, answers: number }>} days the period's days
 * @param {Map<string, number>} cited the page's citations by day
 * @param {ReturnType<typeof decayRule>} rule
 * @returns {{ status: 'stopped'|'fading', peakDay: string, peakCitations: number,
 *   nowCitations: number, lastCited: string, decline: number, days: number } | null}
 */
export function pageDecay(days, cited, rule, levels = cited) {
  const w = rule.windowDays;
  const tracked = days.filter((d) => d.answers > 0).sort((a, b) => a.day.localeCompare(b.day));
  const n = tracked.length;
  if (n < 2 * w) return null;

  const cites = tracked.map((d) => Math.max(0, cited.get(d.day) ?? 0));
  const level = tracked.map((d) => Math.max(0, levels.get(d.day) ?? 0));
  const answers = tracked.map((d) => d.answers);
  const firstCited = cites.findIndex((x) => x > 0);
  if (firstCited < 0 || firstCited >= n - rule.newPageDays) return null;

  const windowAt = (start) => {
    let citations = 0;
    let atLevel = 0;
    let total = 0;
    let citedDays = 0;
    for (let i = start; i < start + w; i += 1) {
      citations += cites[i];
      atLevel += level[i];
      total += answers[i];
      if (cites[i] > 0) citedDays += 1;
    }
    return { start, citations, level: atLevel, answers: total, citedDays };
  };
  const rate = (citations, x) => (x.answers > 0 ? citations / x.answers : 0);

  const now = windowAt(n - w);
  let peak = null;
  for (let start = 0; start + w <= n - w; start += 1) {
    const x = windowAt(start);
    if (x.level < rule.minPeakCitations || x.citedDays < rule.minPeakDays) continue;
    if (!peak || rate(x.level, x) >= rate(peak.level, peak)) peak = x;
  }
  if (!peak) return null;

  // The smaller fall of the two: added prompts lower the rate alone.
  const fall = (from) =>
    from > 0
      ? Math.min(1 - rate(now.citations, now) / rate(from, peak), 1 - now.citations / from)
      : 0;
  // Judged at the platforms' level of the latest window; shown as counted.
  if (fall(peak.level) < rule.minDecline) return null;
  const decline = fall(peak.citations);

  let peakIndex = peak.start;
  for (let i = peak.start; i < peak.start + w; i += 1) {
    if (cites[i] >= cites[peakIndex]) peakIndex = i;
  }
  let lastIndex = n - 1;
  while (lastIndex > 0 && cites[lastIndex] === 0) lastIndex -= 1;

  const status = now.citations === 0 ? 'stopped' : 'fading';
  const peakDay = tracked[peakIndex].day;
  const lastCited = tracked[lastIndex].day;
  return {
    status,
    peakDay,
    peakCitations: peak.citations,
    nowCitations: now.citations,
    lastCited,
    decline: Math.min(1, Math.max(0, decline)),
    days: daysBetween(peakDay, status === 'stopped' ? lastCited : tracked[n - 1].day),
  };
}
