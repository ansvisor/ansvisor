import { isCloud } from '@/config/plans';

/**
 * Setup in two steps (owner, 2026-12-27): the brand, then its competitors.
 * Its topics are suggested and saved while the competitors are picked, and
 * setup ends on Prompt Suggestions, where the first list of questions is
 * written and tracking starts with the first one picked, in place of the
 * Topics and Prompts steps.
 *
 * On the cloud it opens for half of the new workspaces, so the two ways can
 * be compared (the events' `setup_flow`), and only with a plan active
 * already: without one, setup ends on the plan step, which tracks prompts
 * saved before it. A self-hosted install has no plan step, so always there.
 */

/** Whether this person is in the half that gets it: told by their id, so it never changes. */
export function inTwoStepHalf(userId: string): boolean {
  return Number.parseInt(userId.slice(-1), 16) % 2 === 0;
}

/**
 * Whether setup is the two steps for this person: not for someone bringing
 * topics and prompts from another tool, who meets them on their own steps,
 * nor for a setup that has prompts saved already.
 */
export function setsUpInTwoSteps({
  userId,
  planActive,
  bringsPrompts,
  hasPrompts,
}: {
  userId: string;
  /** Cloud: the organization's plan is active or trialing (setup after purchase). */
  planActive: boolean;
  /** Came to bring their prompts from another tool (#3842). */
  bringsPrompts: boolean;
  hasPrompts: boolean;
}): boolean {
  if (bringsPrompts || hasPrompts) return false;
  return isCloud() ? planActive && inTwoStepHalf(userId) : true;
}

/** The address's mark that setup just ended: Prompt Suggestions welcomes the person once. */
export const WELCOME_PARAM = 'welcome';

/** Where the two steps land. */
export const TWO_STEP_LANDING = `/dashboard/prompts/suggestions?${WELCOME_PARAM}=1`;
