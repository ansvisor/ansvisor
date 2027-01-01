import type { PlanLimits } from '@/config/plans';
import { SLOT_PLATFORMS } from '@/config/tracking-slots';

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

/** ChatGPT Shopping runs beside ChatGPT and is never picked by itself. */
const SHOPPING = 'chatgpt-shopping';

/** The platforms staff may pick for an account, in the order they're offered. */
export const PICKABLE_PLATFORMS: readonly string[] = SLOT_PLATFORMS.map((p) => p.id);

/**
 * The platforms staff picked for the account, in the order they're offered:
 * plan_overrides.allowedScrapers, the list the pickers, the saves and the
 * nightly run all keep to. Null when the plan's own apply.
 */
export function ownPlatformsOf(raw: unknown): string[] | null {
  const own = overridesOf(raw).allowedScrapers;
  return Array.isArray(own) ? PICKABLE_PLATFORMS.filter((id) => own.includes(id)) : null;
}

/** The platforms sent, checked: at least one, each offered; null for anything else. */
export function parsePlatforms(input: unknown): string[] | null {
  if (!Array.isArray(input) || input.length === 0) return null;
  if (!input.every((id) => PICKABLE_PLATFORMS.includes(id))) return null;
  return PICKABLE_PLATFORMS.filter((id) => input.includes(id));
}

/**
 * plan_overrides with the account's platforms set, or given back to the
 * plan's (null), every other key kept. `maxPlatforms`, the number the app
 * shows, follows them and the contract's API models. An agency contract plan
 * stores its own `maxPlatforms`: pass it as `planMax`, to be given back.
 */
export function withPlatforms(
  raw: unknown,
  platforms: readonly string[] | null,
  planMax?: number,
): Record<string, unknown> | null {
  const next = overridesOf(raw);
  if (platforms === null) {
    delete next.allowedScrapers;
    if (planMax === undefined) delete next.maxPlatforms;
    else next.maxPlatforms = planMax;
  } else {
    const models = Array.isArray(next.allowedModels) ? next.allowedModels.length : 0;
    next.allowedScrapers = platforms.includes('chatgpt-web')
      ? [...platforms, SHOPPING]
      : [...platforms];
    next.maxPlatforms = platforms.length + models;
  }
  return Object.keys(next).length > 0 ? next : null;
}
