import type { createClient } from '@/lib/supabase/server';
import type { Plan } from '@/config/plans';
import { isDailyRuns } from '@/lib/daily-runs';
import { WEEKLY_PROMPT_DIVISOR } from '@/lib/weekly-tracking';

/**
 * Location-based prompt quota (#691).
 *
 * The billable unit of a plan's `maxPrompts` limit is the tracked LOCATION,
 * not the prompt row: one prompt tracked in three locations produces three
 * times the scraper and model calls of a single-location prompt (the worker
 * expands `prompt × (models + scrapers) × regions`), so it counts three
 * against the cap.
 *
 * This module is the single definition of that count. Enforcement on every
 * write path, the capacity endpoint the setup wizards read, and the Tracked
 * Prompts KPI sub-line all call into here — the number a user sees and the
 * number that rejects a save can never drift apart.
 */

type ServerSupabase = Awaited<ReturnType<typeof createClient>>;

/**
 * Locations one prompt tracks: one per region entry. A prompt with an empty
 * or missing region list still runs once (the worker falls back to a single
 * untargeted pass), so it costs one.
 *
 * A prompt asked more than once a day (00638, prompts.daily_runs) counts its
 * locations once for each run: three runs in two locations count 6.
 *
 * A weekly prompt (00659, prompts.tracking_frequency) runs once and counts
 * a fifth of its locations: a fraction here, which the plan's count rounds
 * up per brand (weightedLocations). A check made with it against that whole
 * count (used + adding <= max, both whole) never lets the database's count
 * past the limit. Its runs a day don't apply.
 *
 * Mirrored in SQL by `org_prompt_location_usage` (00070, active prompts only
 * since 00128, runs since 00638, weekly since 00659, paused brands left out
 * since 00810) as
 * `greatest(coalesce(array_length(regions,1),0),1) * daily_runs`, plus the
 * weekly ones' locations over weekly_prompt_divisor() — the two definitions
 * must not drift.
 */
export function promptLocationCount(
  regions: readonly unknown[] | null | undefined,
  dailyRuns?: unknown,
  frequency?: unknown,
): number {
  const locations = Array.isArray(regions) && regions.length > 0 ? regions.length : 1;
  if (frequency === 'weekly') return locations / WEEKLY_PROMPT_DIVISOR;
  return locations * (isDailyRuns(dailyRuns) ? dailyRuns : 1);
}

export interface OrgLocationUsage {
  /**
   * Active locations across every prompt in the org, whatever brands the
   * caller can see; paused prompts (00128) and paused brands (00810) don't
   * count.
   */
  total: number;
  /**
   * Tracked locations per brand the caller can access — for replace-style
   * saves (savePromptSet swaps a brand's whole set, so that brand's current
   * locations don't count against its own re-save) and for the wizards'
   * capacity display.
   */
  byBrand: Map<string, number>;
}

/** Pure aggregation half of {@link getOrgLocationUsage}, split out for tests. */
export function summarizeLocationRows(
  rows: { brand_id: string | null; locations: number }[],
): OrgLocationUsage {
  const byBrand = new Map<string, number>();
  let total = 0;
  for (const row of rows) {
    total += row.locations;
    // The brands the caller can't access come as one row with no brand (00390).
    if (row.brand_id) byBrand.set(row.brand_id, row.locations);
  }
  return { total, byBrand };
}

/**
 * The count comes from the `org_prompt_location_usage` RPC — one aggregate
 * per call, no rows travel. Selecting the org's prompt rows and summing here
 * would look equivalent but isn't: PostgREST silently caps an un-paginated
 * select at 1000 rows (the #427/#450/#464 trap), and a truncated sum
 * UNDER-counts — the guard would wave an over-limit org through with no
 * error anywhere. The RPC is security definer (00390): it counts the whole
 * organization for its members (and the server), so a person who sees only
 * some of its brands can't get past the plan's limit, and nothing for anyone
 * else.
 */
export async function getOrgLocationUsage(
  supabase: ServerSupabase,
  organizationId: string,
): Promise<OrgLocationUsage> {
  const { data, error } = await supabase.rpc('org_prompt_location_usage', {
    p_organization_id: organizationId,
  });
  if (error) throw new Error(error.message);
  return summarizeLocationRows(data ?? []);
}

/**
 * Tracking slots used per platform across the organization (00564): each
 * active prompt's locations on each platform it runs on. The demo brand
 * doesn't count. Members and the server only, like the location count.
 */
export async function getOrgSlotUsage(
  supabase: ServerSupabase,
  organizationId: string,
): Promise<Map<string, number>> {
  const { data, error } = await supabase.rpc('org_platform_slot_usage', {
    p_organization_id: organizationId,
  });
  if (error) throw new Error(error.message);
  return new Map((data ?? []).map((row) => [row.platform, Number(row.slots)]));
}

/**
 * Locations that making these prompts active adds to the plan's count: each
 * one that is paused now brings all its locations back. Resuming is metered
 * like adding, so pausing prompts, filling their room with new ones and
 * resuming the old ones can't get past the limit.
 */
export function activationDelta(
  prompts: readonly {
    isActive: boolean;
    regions?: readonly unknown[] | null;
    /** Its runs a day (00638): each counts its locations once. */
    dailyRuns?: number | null;
    /** 'weekly' (00659): a fifth of its locations. */
    trackingFrequency?: string | null;
  }[],
): number {
  return prompts.reduce(
    (sum, p) =>
      p.isActive ? sum : sum + promptLocationCount(p.regions, p.dailyRuns, p.trackingFrequency),
    0,
  );
}

/**
 * The one quota decision: may a change that adds `adding` active locations
 * proceed when `used` are already active? Returns null to allow, or the
 * user-facing rejection message.
 *
 * The rules every caller relies on:
 *  - `maxPrompts === -1` (self-host, enterprise) is unlimited — always null.
 *  - The cap is inclusive: landing exactly on the limit is allowed.
 *  - Only growth is metered: a change that adds no locations (re-saving
 *    unchanged, removing locations) always passes, even when the org is
 *    already over its limit — e.g. after a plan downgrade.
 */
export function locationLimitMessage(plan: Plan, used: number, adding: number): string | null {
  const max = plan.limits.maxPrompts;
  if (max === -1 || adding <= 0) return null;
  if (used + adding <= max) return null;
  // Weekly prompts (00659) add fractions; the plan counts whole locations.
  const total = Math.ceil(used + adding);
  const over = total - max;
  return (
    `Your ${plan.name} plan allows up to ${max} active prompt locations — each prompt ` +
    `counts once per location it targets, and paused prompts don't count. This change ` +
    `would use ${total} (${used} in place + ${Math.ceil(adding)} added). Remove or pause ${over} ` +
    `location${over === 1 ? '' : 's'} to continue, or upgrade your plan.`
  );
}

// ─── Waiting for a spot (00535) ──────────────────────────────────────────────

/**
 * How many of these new prompts, taken in order, the plan has room to track,
 * each costing its locations (`costs`, promptLocationCount). The rest are
 * saved waiting for a spot instead of being refused (Simplify PR 15). As import_prompts does with p_over_limit 'wait' (00535): once
 * one doesn't fit, it and every one after it wait, so a smaller prompt
 * further down never jumps the order the person gave. Same rules as
 * locationLimitMessage: unlimited plans fit everything, landing exactly on
 * the cap fits, and `used` counts the whole organization's active
 * locations, across its brands (getOrgLocationUsage).
 */
export function promptsThatFit(plan: Plan, used: number, costs: readonly number[]): number {
  let total = used;
  for (let i = 0; i < costs.length; i++) {
    total += costs[i];
    if (locationLimitMessage(plan, used, total - used) !== null) return i;
  }
  return costs.length;
}

/**
 * Where one new prompt goes: tracked when the plan has room for its
 * locations, otherwise kept waiting for a spot.
 */
export function placeNewPrompt(plan: Plan, used: number, locations: number): 'track' | 'wait' {
  return promptsThatFit(plan, used, [locations]) === 1 ? 'track' : 'wait';
}

/**
 * The columns a prompt saved waiting for a spot gets: not active (so not
 * tracked and not counted), with the time it started waiting. The database
 * refuses a waiting prompt that is active (prompts_waiting_not_active_check),
 * so whatever makes one active clears waiting_since in the same write.
 */
export function waitingPromptColumns(now: Date = new Date()): {
  is_active: false;
  waiting_since: string;
} {
  return { is_active: false, waiting_since: now.toISOString() };
}

// ─── Bulk retargeting ────────────────────────────────────────────────────────

export interface PromptLocations {
  id: string;
  regions: string[];
  /** Paused prompts take no room on the plan, so their changes cost nothing. */
  isActive?: boolean;
  /** Its runs a day (00638): a location added counts once for each. */
  dailyRuns?: number | null;
  /** 'weekly' (00659): a location added counts a fifth. */
  trackingFrequency?: string | null;
}

export interface BulkLocationChange {
  promptId: string;
  /** The prompt's locations after the change. Never empty. */
  regions: string[];
  /** Locations this prompt gains (negative when it loses some). */
  delta: number;
}

export interface BulkLocationPlan {
  /** Only the prompts whose locations actually move. */
  changes: BulkLocationChange[];
  /** Already had every added location, or had none of the removed ones. */
  unchanged: number;
  /** Would have been left with no location at all, so they were left alone. */
  blocked: number;
  /** Active locations the whole batch adds — what the plan cap is measured against. */
  delta: number;
}

/**
 * Work out what a bulk add/remove does, before anything is written (#691).
 *
 * Add and remove rather than "set the list to X": prompts in a selection can
 * target different places, and assigning one list to all of them would wipe
 * that targeting silently. Adding a location a prompt already has, or
 * removing one it doesn't, costs nothing and changes nothing.
 *
 * A prompt is never left with zero locations — one with no location cannot
 * be tracked at all — so a remove that would empty a prompt skips it and is
 * reported instead. The batch still applies to everything else: refusing the
 * whole operation because one prompt of forty is single-location would be
 * worse than telling the user which ones stayed put.
 *
 * The same function runs in the dialog (to price the change before the click)
 * and in the server action (to enforce it), so the preview and the guard can
 * never disagree.
 */
export function planBulkLocationChange(
  prompts: readonly PromptLocations[],
  action: 'add' | 'remove',
  locations: readonly string[],
): BulkLocationPlan {
  const wanted = [...new Set(locations.map((code) => code.trim().toUpperCase()))].filter(Boolean);
  const plan: BulkLocationPlan = { changes: [], unchanged: 0, blocked: 0, delta: 0 };
  if (wanted.length === 0) return plan;
  // A removal's codes aren't checked against the known locations, so the
  // list can be long: look each one up rather than scan it per prompt.
  const removing = new Set(wanted);

  for (const prompt of prompts) {
    const current = prompt.regions ?? [];
    const next =
      action === 'add'
        ? [...current, ...wanted.filter((code) => !current.includes(code))]
        : current.filter((code) => !removing.has(code));

    if (next.length === current.length) {
      plan.unchanged++;
      continue;
    }
    // Removing every location would make the prompt untrackable.
    if (next.length === 0) {
      plan.blocked++;
      continue;
    }

    const delta =
      promptLocationCount(next, prompt.dailyRuns, prompt.trackingFrequency) -
      promptLocationCount(current, prompt.dailyRuns, prompt.trackingFrequency);
    plan.changes.push({ promptId: prompt.id, regions: next, delta });
    // A paused prompt's locations count only once it is resumed.
    if (prompt.isActive !== false) plan.delta += delta;
  }

  return plan;
}
