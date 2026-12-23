/**
 * A keyword import's own refusal (#3645): the brand's rounds of writing for
 * today are used. A plain module, so the `'use server'` actions file
 * (lib/actions/keyword-imports.ts) exports only its async functions.
 */
export const ROUNDS_PER_DAY_USED = 'rounds_per_day';

/** Rounds of writing a brand starts a day, as the API holds it (keyword-groups.js). */
export const ROUNDS_PER_DAY = 3;
