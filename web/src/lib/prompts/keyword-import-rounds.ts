import { WRITING_LIMIT, WRITING_OFF, type WritingRefusal } from '@/lib/prompts/writing-limits';

/**
 * A keyword list's own refusals (#3645, 00731), as the API's codes name
 * them. A plain module, so the `'use server'` actions file
 * (lib/actions/keyword-imports.ts) exports only its async functions.
 */

/** The brand's rounds of writing for today are used. */
export const ROUNDS_PER_DAY_USED = 'rounds_per_day';
/** The brand's lists to group for today are used. */
export const IMPORTS_PER_DAY_USED = 'imports_per_day';
/** The groups shown are no longer the ones waiting: written or replaced meanwhile. */
export const GROUPS_CHANGED = 'groups_changed';
export type KeywordRefusal =
  | typeof ROUNDS_PER_DAY_USED
  | typeof IMPORTS_PER_DAY_USED
  | typeof GROUPS_CHANGED
  | WritingRefusal;

/** Rounds of writing a brand starts a day, as the API holds it (keyword-groups.js). */
export const ROUNDS_PER_DAY = 10;
/** Lists a brand has grouped a day, as the API holds it (keyword-groups.js). */
export const IMPORTS_PER_DAY = 10;

const REFUSALS: Record<string, KeywordRefusal> = {
  rounds_per_day: ROUNDS_PER_DAY_USED,
  imports_per_day: IMPORTS_PER_DAY_USED,
  groups_changed: GROUPS_CHANGED,
  no_groups: GROUPS_CHANGED,
  not_ready: GROUPS_CHANGED,
  running: GROUPS_CHANGED,
  writing_limit: WRITING_LIMIT,
  writing_off: WRITING_OFF,
};

/** The refusal an answer's code names; null for any other failure. */
export function keywordRefusal(code: unknown): KeywordRefusal | null {
  return typeof code === 'string' && Object.hasOwn(REFUSALS, code) ? REFUSALS[code] : null;
}
