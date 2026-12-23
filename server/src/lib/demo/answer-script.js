/**
 * The demo's scripted answers and per-prompt tweaks (#3608). A plain module
 * with no database or network imports, so scripts/open-dataset.mjs reads the
 * same values as the demo writer in core.js.
 */

/**
 * Visibility › Lost's story. With answers every day, random ones seldom
 * leave Brewline out of a prompt's answers for a whole week, so a few
 * prompts on one engine are written to. Weeks count back from the latest
 * day: 0 is the last 7 days, 1 the 7 before, 2 the 7 before those.
 * - gone: first in weeks 1 and 2, without `lead`; in week 0 never named, and
 *   `lead` first. Lost lists it as gone, `lead` in its place.
 * - dropped: the same, but named third in week 0, behind `lead`.
 * - back: first in week 2, never named in week 1, first again in week 0: won back.
 */
export const LOST_SCRIPT = [
  { prompt: 'espresso', platform: 'chatgpt-web', kind: 'gone', lead: 'northbound' },
  { prompt: 'single-origin', platform: 'google-aimode', kind: 'gone', lead: 'northbound' },
  { prompt: 'buy-online', platform: 'gemini-web', kind: 'gone', lead: 'kettle' },
  { prompt: 'decaf', platform: 'chatgpt-web', kind: 'dropped', lead: 'northbound' },
  { prompt: 'gift', platform: 'google-aio', kind: 'back' },
  { prompt: 'worth-it', platform: 'google-aimode', kind: 'back' },
];

/**
 * The Action Center's weak prompts (its prompt_visibility_gap action) stay
 * weak: named on ChatGPT alone in the 7 days before the action was raised
 * and in the 7 after it was closed (days before the latest run), so it
 * measures no meaningful change, as the demo shows one action that didn't
 * move its numbers (action-center.js ACTION_PLAN, weak-prompts).
 */
export const FLAT_SCRIPT = {
  prompts: ['best-subscriptions', 'low-acid'],
  platform: 'chatgpt-web',
  days: [
    [19, 25],
    [8, 14],
  ],
};

/**
 * How LOST_SCRIPT and FLAT_SCRIPT write a prompt's answer on one engine,
 * `daysAgo` days before the latest run: where Brewline is named (`first`,
 * `third` or `absent`), the competitor named first, and the one left out.
 * Null when the answer is left to chance.
 */
export function scriptedAnswer(promptKey, platformId, daysAgo) {
  if (
    FLAT_SCRIPT.prompts.includes(promptKey) &&
    FLAT_SCRIPT.days.some(([from, to]) => daysAgo >= from && daysAgo <= to)
  ) {
    return { brand: platformId === FLAT_SCRIPT.platform ? 'first' : 'absent' };
  }
  const line = LOST_SCRIPT.find((l) => l.prompt === promptKey && l.platform === platformId);
  const week = Math.floor(daysAgo / 7);
  if (!line || week > 2) return null;
  if (line.kind === 'back') return { brand: week === 1 ? 'absent' : 'first' };
  if (week > 0) return { brand: 'first', without: line.lead };
  return { brand: line.kind === 'gone' ? 'absent' : 'third', lead: line.lead };
}

/** How much more (or less) often a prompt's answers name Brewline. */
export const PROMPT_BIAS = {
  freshness: 0.12,
  'buy-online': 0.08,
  gift: -0.05,
  'fair-trade': -0.12,
  'low-acid': -0.18,
};

/** The Brewline page an answer to the prompt cites, and the product it shows. */
export const BRAND_PAGE = {
  espresso: '/coffee/espresso-roast',
  decaf: '/coffee/decaf',
  gift: '/gifts',
  freshness: '/blog/how-fresh-should-coffee-beans-be',
  'worth-it': '/blog/how-fresh-should-coffee-beans-be',
};
