/**
 * Who passed you and whom you passed last week (value-prop plan item 9).
 *
 * A weekly pulse (metrics.js, windowDays 7) already compares each tracked
 * competitor's 7-day visibility score with the brand's, against the 7 days
 * before: one below you then and above you now is a `competitor_crossed`
 * warning, one the other way a `competitor_overtaken` highlight. Both are
 * week-over-week, so never a one-day swing. This puts them side by side for
 * the e-mails, the widest gap first.
 */

/** A competitor's id from a pulse item's key (`competitor_crossed:<id>`). */
const idOf = (key) => String(key ?? '').slice(String(key ?? '').indexOf(':') + 1) || null;

const named = (item) => typeof item.competitorName === 'string' && item.competitorName.trim();

/**
 * @param {{ highlights?: object[], warnings?: object[] } | null | undefined} metrics
 * @returns {{ passedYou: Array<{ id: string, name: string, theirs: number, yours: number }>,
 *   youPassed: Array<{ id: string, name: string, theirs: number, yours: number }> }}
 */
export function weekRivals(metrics) {
  const rival = (item) => ({
    id: idOf(item.key),
    name: item.competitorName.trim(),
    theirs: Number(item.competitorRate ?? 0),
    yours: Number(item.brandRate ?? 0),
  });
  const passedYou = (metrics?.warnings ?? [])
    .filter((w) => w.type === 'competitor_crossed' && named(w))
    .map(rival)
    .sort((a, b) => b.theirs - b.yours - (a.theirs - a.yours));
  const youPassed = (metrics?.highlights ?? [])
    .filter((h) => h.type === 'competitor_overtaken' && named(h))
    .map(rival)
    .sort((a, b) => b.yours - b.theirs - (a.yours - a.theirs));
  return { passedYou, youPassed };
}

/** The two pulse items the Rivals part words, left out of Highlights and Needs attention. */
export const RIVAL_ITEM_TYPES = new Set(['competitor_crossed', 'competitor_overtaken']);

const round1 = (n) => Math.round(n * 10) / 10;

/** The brand's place among its named competitors by 7-day score, ties to the brand. */
function placeIn(comp) {
  const rows = [...(comp?.competitors?.values() ?? [])].filter((c) => c.name);
  const above = rows.filter((c) => c.rate > comp.brandRate);
  return { rows, above, rank: above.length + 1, of: rows.length + 1 };
}

/**
 * The brand's place on the leaderboard over the last 7 days and the 7 before
 * (metrics.js competitorRates: the brand and every competitor by 7-day
 * visibility score), with the competitor just above it and how far ahead,
 * or, at #1, the one just below and how far behind. Null with no named
 * competitor.
 */
export function standing(week, weekBefore) {
  const now = placeIn(week);
  if (now.rows.length === 0) return null;
  const before = placeIn(weekBefore);
  const next = now.above.sort((a, b) => a.rate - b.rate)[0] ?? null;
  const behind = next === null ? [...now.rows].sort((a, b) => b.rate - a.rate)[0] : null;
  return {
    rank: now.rank,
    of: now.of,
    prevRank: before.rows.length ? before.rank : null,
    next: next && {
      id: next.id,
      name: next.name,
      rank: now.rank - 1,
      gap: round1(next.rate - week.brandRate),
    },
    behind: behind && {
      id: behind.id,
      name: behind.name,
      gap: round1(week.brandRate - behind.rate),
    },
  };
}

/**
 * The Rivals part's one link: Recover for the widest pass (its action, else
 * the competitor), else See for the competitor the brand passed, or the one
 * it chases (or leads). `insightsUrl` gives the app's origin.
 */
export function rivalLink(insightsUrl, rivals, board) {
  const origin = new URL(insightsUrl).origin;
  const competitorUrl = (id) =>
    `${origin}/dashboard/competitors?competitor=${encodeURIComponent(id)}`;
  const [lost] = rivals?.passedYou ?? [];
  if (lost) {
    return {
      kind: 'recover',
      name: lost.name,
      url: rivals.recoverActionId
        ? `${origin}/dashboard/action-center/actions?action=${encodeURIComponent(rivals.recoverActionId)}`
        : competitorUrl(lost.id),
    };
  }
  const target = rivals?.youPassed?.[0] ?? board?.next ?? board?.behind ?? null;
  return target ? { kind: 'see', name: target.name, url: competitorUrl(target.id) } : null;
}
