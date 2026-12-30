/**
 * How a brand's free prompt slots are split over where prompts come from
 * (owner, 2026-12-29). A store's prompts lean on its catalog, another
 * brand's on what people search for. A source with less to give than its
 * share leaves the rest to keywords, which always have more. ChatGPT's
 * searches and follow-ups come from the brand's own answers, so a new
 * brand's are written after its next daily run. Pure: prompt-fill.js reads
 * and writes.
 */

/** The sources, in the order they are written: keywords last, as they take what is left. */
export const FILL_SOURCES = ['own', 'catalog', 'gsc', 'fanout', 'follow_up', 'keywords'];
/** The ones a brand has only once ChatGPT has answered its prompts. */
export const LATER_SOURCES = ['fanout', 'follow_up'];

/** Prompts one fill writes at most: the largest list Find New Prompts offers. */
export const FILL_MAX = 250;

/** Each source's share, in percent. */
const SHARES = {
  store: { catalog: 36, keywords: 20, own: 16, fanout: 12, gsc: 10, follow_up: 6 },
  brand: { keywords: 30, fanout: 20, own: 20, follow_up: 16, gsc: 14 },
};

/** Catalog prompts for each category at most, so a small shop's don't repeat. */
export const CATALOG_PER_CATEGORY = 8;

/** The stages prompts are written for: a store's lean to buying. */
const STAGES = {
  store: { choose: 0.55, compare: 0.3, learn: 0.15 },
  brand: { choose: 0.4, compare: 0.35, learn: 0.25 },
};

/** From this many slots on, shares are whole fives. */
const ROUND_FROM = 100;

/**
 * The split a person starts from: `total` and `sources`, largest first, each
 * { source, count, state, most }. `most`: what the source has, null when it
 * isn't known or has no end. `state`: 'ready', 'tomorrow' or 'closed'
 * (nothing to give now).
 *
 * @param {{ free: number, store: boolean, categories?: number, has?: Record<string, number | null>, young?: boolean }} input
 *   `has`: what gsc, fanout and follow_up have; null when not counted.
 *   `young`: the brand's first answers are still coming in.
 */
export function planFill({ free, store, categories = 0, has = {}, young = false }) {
  const total = Math.max(0, Math.min(FILL_MAX, Math.floor(free)));
  const step = total >= ROUND_FROM ? 5 : 1;
  const sources = [];
  let given = 0;
  for (const [source, percent] of Object.entries(SHARES[store ? 'store' : 'brand'])) {
    if (source === 'keywords') continue;
    const share = Math.floor((total * percent) / 100 / step) * step;
    const later = LATER_SOURCES.includes(source) && young && (has[source] ?? 0) < share;
    const most =
      source === 'catalog'
        ? categories * CATALOG_PER_CATEGORY
        : source === 'own' || later
          ? null
          : (has[source] ?? null);
    const count = most === null ? share : Math.min(share, most);
    given += count;
    sources.push({
      source,
      count,
      state: later ? 'tomorrow' : most === 0 ? 'closed' : 'ready',
      most,
    });
  }
  sources.push({ source: 'keywords', count: total - given, state: 'ready', most: null });
  return { total, sources: sources.sort((a, b) => b.count - a.count) };
}

/** `want` prompts as the calls that write them: [{ stage, count }], the largest first. */
export function stageCalls(want, store) {
  const shares = Object.entries(STAGES[store ? 'store' : 'brand']);
  const counts = shares.map(([stage, share]) => ({ stage, count: Math.floor(want * share) }));
  counts[0].count += want - counts.reduce((sum, c) => sum + c.count, 0);
  return counts.filter((c) => c.count > 0);
}
