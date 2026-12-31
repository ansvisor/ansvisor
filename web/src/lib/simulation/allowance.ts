/**
 * The prompts a workspace may simulate a month (00823), as the API counts
 * them (server/src/lib/simulation/allowance.js). A prompt simulated once is
 * one, on however many platforms, and its brands share the number.
 */

/** A copy of the server's config/simulation-allowance.js, for the staff's page. */
export const MONTHLY_SIMULATED_PROMPTS = {
  starter: 10,
  growth: 50,
  enterprise: 0,
  agency_10: 250,
  agency_25: 500,
} as const;

export interface SimulationAllowance {
  limit: number;
  used: number;
  left: number;
  /** When the count starts again; null for a number that is given once. */
  resetsAt: string | null;
  /** A free account's or a trial's: for all of its days, not for a month. */
  once?: boolean;
  /** When a free account's days end. */
  endsAt?: string | null;
  /** A few prompts to try it, before a paid plan. */
  trying?: boolean;
}

/** The prompts to try it are used: nothing starts or is saved any more, the results stay. */
export const isUsedUp = (allowance: SimulationAllowance | null | undefined): boolean =>
  Boolean(allowance?.trying && !allowance.left);

/**
 * What keeps a start of `count` prompts back: the workspace has none,
 * they are used, or fewer are left. Null when they fit, or there is
 * no allowance.
 */
export function shortOf(
  allowance: SimulationAllowance | null | undefined,
  count: number,
): 'none' | 'used' | 'over' | null {
  if (!allowance || count <= allowance.left) return null;
  if (!allowance.limit) return 'none';
  return allowance.left ? 'over' : 'used';
}
