/**
 * How a round's prompts are shared among a keyword list's groups (00758): the
 * person picks the way and how many, sees each group's share beside it, and
 * the API writes what is sent. A plain module, so the `'use server'` actions
 * file exports only its async functions.
 */

/** The way: Ansvisor's own choice, the same for every group, or some of every keyword. */
export const SPREADS = ['auto', 'mix', 'each'] as const;
export type Spread = (typeof SPREADS)[number];

/** How long the prompts are, as the API takes it (keyword-groups.js PROMPT_LENGTHS). */
export const PROMPT_LENGTHS = ['mix', 'short', 'medium', 'detailed'] as const;
export type PromptLength = (typeof PROMPT_LENGTHS)[number];

/** Prompts for each keyword (keyword-groups.js PROMPTS_PER_KEYWORD). */
export const PER_KEYWORD = [1, 2, 3] as const;
export type PerKeyword = (typeof PER_KEYWORD)[number];

/** Prompts a round may start with, before the plan's own limit. */
const ROUND_SIZES = [25, 50, 100, 250, 500];
/** Prompts a round starts at. */
const USUAL_ROUND = 100;
/** Prompts a group gets at most, and the least it may always get, however few its keywords. */
const MOST_PER_GROUP = 30;
const LEAST_ROOM = 5;

export interface SpreadGroup {
  /** Its unused keywords. */
  size: number;
  /** The same, those that say the same thing counted once. */
  distinct?: number;
  volume: number | null;
}

/** The sizes offered for a round of at most `cap` prompts: up to four, the cap among them. */
export function roundSizes(cap: number): number[] {
  const sizes = ROUND_SIZES.filter((n) => n < cap);
  return [...sizes, cap].slice(-4);
}

/** The size a round starts at: the usual one, or the largest under it. */
export function usualRound(cap: number): number {
  return Math.max(...roundSizes(cap).filter((n) => n <= USUAL_ROUND), Math.min(cap, USUAL_ROUND));
}

const keywordsOf = (group: SpreadGroup) => group.distinct ?? group.size;
const roomOf = (group: SpreadGroup) =>
  Math.min(MOST_PER_GROUP, Math.max(LEAST_ROOM, keywordsOf(group)));

/**
 * Each group's prompts, in the groups' order (the best first).
 *   - `mix`: one each in turn, until `total` or every group is full;
 *   - `auto`: more to the groups searched more, or with more keywords when the
 *     list has no volumes; a small one may get none this round;
 *   - `each`: `perKeyword` for every keyword, group after group, up to `total`.
 */
export function spreadPrompts(
  groups: SpreadGroup[],
  { spread, total, perKeyword = 1 }: { spread: Spread; total: number; perKeyword?: number },
): number[] {
  const counts = groups.map(() => 0);
  let rest = total;
  if (spread === 'each') {
    return groups.map((group) => {
      const keywords = Math.min(keywordsOf(group), Math.floor(rest / perKeyword));
      rest -= keywords * perKeyword;
      return keywords * perKeyword;
    });
  }
  if (spread === 'mix') {
    for (let given = true; rest > 0 && given; ) {
      given = false;
      for (let i = 0; i < groups.length && rest > 0; i++) {
        if (counts[i] >= roomOf(groups[i])) continue;
        counts[i]++;
        rest--;
        given = true;
      }
    }
    return counts;
  }
  // The square root keeps one very searched group from taking the round.
  const volumes = groups.some((g) => (g.volume ?? 0) > 0);
  const weights = groups.map((g) => (volumes ? Math.sqrt(g.volume ?? 0) : g.size) || 0.01);
  for (; rest > 0; rest--) {
    let best = -1;
    for (let i = 0; i < groups.length; i++) {
      if (counts[i] >= roomOf(groups[i])) continue;
      if (best < 0 || weights[i] / (counts[i] + 1) > weights[best] / (counts[best] + 1)) best = i;
    }
    if (best < 0) break;
    counts[best]++;
  }
  return counts;
}

/** Prompts for each keyword a person picks from their list (keyword-picks.js). */
export const PER_PICK = [1, 5, 10, 25, 50, 100] as const;
export type PerPick = (typeof PER_PICK)[number];
/** Keywords picked at once, at most (keyword-picks.js MAX_PICKS). */
export const MAX_PICKS = 100;
/** Keywords a page of the list shows (keyword-list.js PAGE). */
export const KEYWORDS_PAGE = 100;

/** `per` prompts for each of `picked` keywords, in the order picked, up to `cap` together. */
export function sharePicks(picked: number, per: number, cap: number): number[] {
  return Array.from({ length: picked }, (_, i) => Math.max(0, Math.min(per, cap - i * per)));
}

/** Prompts one model call writes, and groups it writes for at most (keyword-groups.js partBatches). */
const PROMPTS_PER_CALL = 25;
const GROUPS_PER_CALL = 10;

/**
 * What a round takes of the month's AI usage, in percent: `full` is a round
 * of `cap` prompts, five a group, and a round's cost follows its calls.
 */
export function roundEstimate(full: number, counts: number[], cap: number): number {
  const prompts = counts.reduce((sum, n) => sum + n, 0);
  const groups = counts.filter((n) => n > 0).length;
  const calls = Math.max(
    Math.ceil(prompts / PROMPTS_PER_CALL),
    Math.ceil(groups / GROUPS_PER_CALL),
  );
  return cap > 0 ? (full * calls) / Math.ceil(cap / PROMPTS_PER_CALL) : full;
}
