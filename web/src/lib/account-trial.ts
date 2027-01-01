/**
 * A trial Ansvisor gives an account set up by hand, as one a brand was handed
 * over to (00830): the whole product, with rights counted over the whole
 * trial, never renewed. Kept in organizations.plan_overrides, so every limit
 * already read there holds: `trial` keeps when it started and the rights no
 * plan has. The server reads the same (server/src/lib/account-trial.js).
 * Plain module: the browser, the actions and the guards all read it.
 */

export interface AccountTrial {
  /** When the trial started: every count is from here. */
  since: string;
  /** Prompts added in all, tracked or not. */
  addedPrompts: number;
  /** Contents AI works on in all. */
  contents: number;
  /** Questions asked in Chat in all. */
  chatQuestions: number;
  /** Prompts simulated in all; none kept where the trial is older, or the simulation is off. */
  simulatedPrompts?: number;
  /** Set where it saves no files and makes no reports. */
  filesClosed?: true;
}

const isRight = (value: unknown): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= 0;

/** The trial from plan_overrides or a plan's limits; null for anything not of its shape. */
export function accountTrialOf(raw: unknown): AccountTrial | null {
  const trial = (raw as { trial?: unknown } | null | undefined)?.trial as
    | Partial<Record<keyof AccountTrial, unknown>>
    | null
    | undefined;
  if (!trial || typeof trial !== 'object') return null;
  const { since, addedPrompts, contents, chatQuestions, simulatedPrompts, filesClosed } = trial;
  if (typeof since !== 'string' || !Number.isFinite(Date.parse(since))) return null;
  if (!isRight(addedPrompts) || !isRight(contents) || !isRight(chatQuestions)) return null;
  return {
    since,
    addedPrompts,
    contents,
    chatQuestions,
    ...(isRight(simulatedPrompts) && { simulatedPrompts }),
    ...(filesClosed === true && { filesClosed }),
  };
}
