/**
 * A trial Ansvisor gives an account set up by hand: its rights are counted
 * over the whole trial, never renewed. Kept in organizations.plan_overrides
 * as `trial`; the web writes and reads the same (web/src/lib/account-trial.ts).
 */

const isRight = (value) => Number.isInteger(value) && value >= 0;

/**
 * The trial from plan_overrides or a plan's limits; null for anything not of
 * its shape.
 *
 * @param {unknown} raw
 * @returns {{ since: string, addedPrompts: number, contents: number, chatQuestions: number } | null}
 */
export function accountTrialOf(raw) {
  const trial = raw?.trial;
  if (!trial || typeof trial !== 'object') return null;
  const { since, addedPrompts, contents, chatQuestions } = trial;
  if (typeof since !== 'string' || !Number.isFinite(Date.parse(since))) return null;
  if (!isRight(addedPrompts) || !isRight(contents) || !isRight(chatQuestions)) return null;
  return { since, addedPrompts, contents, chatQuestions };
}
