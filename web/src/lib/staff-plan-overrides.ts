import type { PlanLimits } from '@/config/plans';

/**
 * The limits Ansvisor staff set per customer on an Enterprise contract set
 * up by hand, from the staff Accounts page (scale PR 8): what
 * organizations.plan_overrides holds over the Enterprise plan's limits
 * (getOrgPlan, the server's applyPlanOverrides). Until now they were set
 * with SQL. Each is a whole number from 1 up to a sane ceiling, so a typo
 * can't give a customer a million brands; removing one gives back the
 * plan's. Other keys plan_overrides holds (allowedModels, budgets, the
 * contract's value) are kept as they are. Plain module: the action
 * (lib/actions/staff-accounts.ts) and the page both read it.
 */
export const OVERRIDE_LIMITS = [
  { key: 'maxBrands', max: 1_000 },
  { key: 'maxPrompts', max: 100_000 },
  { key: 'maxPlatforms', max: 20 },
  { key: 'maxTeamMembers', max: 10_000 },
  { key: 'maxDomainsPerBrand', max: 1_000 },
] as const satisfies readonly { key: keyof PlanLimits; max: number }[];

export type OverrideKey = (typeof OVERRIDE_LIMITS)[number]['key'];

/** Whether a value is one of the limits staff may set. */
export function isOverrideKey(value: unknown): value is OverrideKey {
  return OVERRIDE_LIMITS.some((limit) => limit.key === value);
}

/** The highest value staff may set for a limit. */
export function overrideMax(key: OverrideKey): number {
  return OVERRIDE_LIMITS.find((limit) => limit.key === key)?.max ?? 0;
}

/** Whether a value may be set for the limit: a whole number from 1 to its ceiling. */
export function isValidOverride(key: OverrideKey, value: unknown): value is number {
  return (
    typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= overrideMax(key)
  );
}

/** plan_overrides as an object; anything else (null, an array, text) as none. */
export function overridesOf(raw: unknown): Record<string, unknown> {
  return raw && typeof raw === 'object' && !Array.isArray(raw)
    ? { ...(raw as Record<string, unknown>) }
    : {};
}

/**
 * plan_overrides with one limit set, or removed (null), every other key
 * kept; null when nothing is left, as an account without overrides has.
 */
export function withOverride(
  raw: unknown,
  key: OverrideKey,
  value: number | null,
): Record<string, unknown> | null {
  const next = overridesOf(raw);
  if (value === null) delete next[key];
  else next[key] = value;
  return Object.keys(next).length > 0 ? next : null;
}

/**
 * A limit's override as the page shows it: a number (-1 for unlimited, as
 * Enterprise accounts from before 00548 keep), or null when the plan's
 * applies. A value that isn't a number is shown as none: getOrgPlan would
 * merge it, but it can't be read as a limit.
 */
export function overrideValueOf(raw: unknown, key: OverrideKey): number | null {
  const value = overridesOf(raw)[key];
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}
