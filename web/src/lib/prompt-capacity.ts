import { supabaseAdmin } from '@/lib/supabase/admin';
import { getOrgLocationUsage, promptLocationCount, promptsThatFit } from '@/lib/prompt-locations';
import {
  freeSlots,
  platformsToWait,
  settlePrompt,
  slotUsage,
  type SlottedPrompt,
} from '@/lib/prompt-slots';
import { getPlan, isCloud, isSubscriptionActive } from '@/config/plans';
import { ORG_PLAN_COLUMNS, planFromOrgRow, type OrgPlanRow } from '@/lib/guards/plan-row';
import { weeklyTrackingAllowed } from '@/lib/weekly-tracking';

/**
 * When a plan's prompt locations shrink (extra tracking removed or
 * refunded, a move to a smaller plan), the prompts past the new limit stop
 * being tracked: the newest ones wait for a spot (00535), as a prompt added
 * past the limit does. Owner decision 5 (2026-11-18). Nothing is deleted,
 * and a waiting prompt doesn't start by itself: the person picks which to
 * track again. Server only (service role): it runs from the Stripe webhook
 * and the billing routes.
 */

/** A tracked prompt as the trim reads it, newest first. */
export interface TrackedPrompt {
  id: string;
  regions: readonly unknown[] | null;
  /** Its runs a day (00638). */
  daily_runs?: number | null;
  /** 'weekly' (00659): a fifth of its locations. */
  tracking_frequency?: string | null;
}

/**
 * The prompts that wait so the rest fit `maxLocations`: the newest first,
 * until what stays is within the limit. Pure.
 */
export function promptsToWait(
  newestFirst: readonly TrackedPrompt[],
  maxLocations: number,
): string[] {
  if (maxLocations < 0) return [];
  const cost = (p: TrackedPrompt) =>
    promptLocationCount(p.regions, p.daily_runs, p.tracking_frequency);
  let total = newestFirst.reduce((sum, p) => sum + cost(p), 0);
  const waiting: string[] = [];
  for (const prompt of newestFirst) {
    if (total <= maxLocations) break;
    waiting.push(prompt.id);
    total -= cost(prompt);
  }
  return waiting;
}

const PAGE = 1000;
const CHUNK = 200;
const TRACKED_COLUMNS = 'id, regions, daily_runs, tracking_frequency';
const SLOTTED_COLUMNS =
  'id, platforms, waiting_platforms, models, regions, daily_runs, tracking_frequency';

function unwrap<T>({ data, error }: { data: T | null; error: { message: string } | null }): T {
  if (error) throw new Error(error.message);
  return (data ?? []) as T;
}

/**
 * Makes the organization's newest tracked prompts wait until its tracked
 * locations fit `maxLocations` (-1: no limit, nothing waits). Only
 * the brands the plan counts are read (countedBrandIds). Returns how
 * many now wait. Throws on a failed read or write.
 */
export async function waitOverCapacity(
  organizationId: string,
  maxLocations: number,
  now: Date = new Date(),
): Promise<number> {
  if (maxLocations < 0) return 0;
  const tracked = await trackedPrompts<TrackedPrompt>(
    await countedBrandIds(organizationId),
    TRACKED_COLUMNS,
  );
  const waiting = promptsToWait(await asCounted(organizationId, tracked), maxLocations);
  await makeWait(waiting, now);
  return waiting.length;
}

/** These tracked prompts wait for a spot (00535) from now on. */
async function makeWait(waiting: readonly string[], now: Date): Promise<void> {
  for (let i = 0; i < waiting.length; i += CHUNK) {
    unwrap(
      await supabaseAdmin
        .from('prompts')
        .update({ is_active: false, waiting_since: now.toISOString() })
        .in('id', waiting.slice(i, i + CHUNK))
        .eq('is_active', true)
        .select('id'),
    );
  }
}

/**
 * The prompts as the plan counts them: a weekly prompt (00659) counts as a
 * daily one where the workspace may not have weekly tracking (a move to a
 * plan without it, or staff turned it off), as weekly_tracking_allowed does.
 */
async function asCounted<T extends { tracking_frequency?: string | null }>(
  organizationId: string,
  prompts: T[],
): Promise<T[]> {
  if (!prompts.some((p) => p.tracking_frequency === 'weekly')) return prompts;
  const { data, error } = await supabaseAdmin
    .from('organizations')
    .select('plan, weekly_tracking')
    .eq('id', organizationId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (data && weeklyTrackingAllowed(getPlan(data.plan), data.weekly_tracking)) return prompts;
  return prompts.map((p) =>
    p.tracking_frequency === 'weekly' ? { ...p, tracking_frequency: 'daily' } : p,
  );
}

/**
 * The organization's brands whose prompts the plan counts, as
 * org_prompt_location_usage picks them: not the demo brand (00390), a pitch
 * project (00677) or a paused brand (00810).
 */
async function countedBrandIds(organizationId: string): Promise<string[]> {
  const brands = unwrap(
    await supabaseAdmin
      .from('brands')
      .select('id')
      .eq('organization_id', organizationId)
      .eq('is_demo', false)
      .eq('is_active', true)
      .is('pitch_expires_at', null),
  ) as { id: string }[];
  return brands.map((brand) => brand.id);
}

/** These brands' tracked prompts, newest first, as `columns` reads them; or their paused ones. */
async function trackedPrompts<T>(
  brandIds: readonly string[],
  columns: string,
  paused = false,
): Promise<T[]> {
  if (!brandIds.length) return [];
  const sets = unwrap(
    await supabaseAdmin.from('prompt_sets').select('id').in('brand_id', brandIds),
  ) as { id: string }[];
  if (!sets.length) return [];
  const rows: T[] = [];
  for (let from = 0; ; from += PAGE) {
    const page = unwrap(
      await supabaseAdmin
        .from('prompts')
        .select(columns)
        .in(
          'prompt_set_id',
          sets.map((s) => s.id),
        )
        .eq('is_active', !paused)
        .order('created_at', { ascending: false })
        .order('id', { ascending: false })
        .range(from, from + PAGE - 1),
    ) as T[];
    rows.push(...page);
    if (page.length < PAGE) break;
  }
  return rows;
}

/**
 * Makes the platforms over their tracking slots wait (00564): on each
 * platform past its slots, the newest prompts' locations move to
 * waiting_platforms until the rest fit. Nothing is deleted. A prompt left
 * with nothing to run waits as a whole (00535). `slots` absent: no
 * per-platform limit, nothing waits. Returns how many prompts changed.
 * Server only (service role). Throws on a failed read or write.
 */
export async function waitOverSlots(
  organizationId: string,
  slots: Readonly<Record<string, number>> | undefined,
  now: Date = new Date(),
): Promise<number> {
  if (!slots) return 0;
  const tracked = await trackedPrompts<SlottedPrompt>(
    await countedBrandIds(organizationId),
    SLOTTED_COLUMNS,
  );
  const moves = platformsToWait(await asCounted(organizationId, tracked), slots);
  await makePlatformsWait(tracked, moves, now);
  return moves.size;
}

/** These platforms of these prompts wait from now on (00564); a prompt left with nothing to run waits whole. */
async function makePlatformsWait(
  tracked: readonly SlottedPrompt[],
  moves: ReadonlyMap<string, string[]>,
  now: Date,
): Promise<void> {
  // Prompts that end the same way are written together.
  const groups = new Map<string, { ids: string[]; patch: Record<string, unknown> }>();
  for (const prompt of tracked) {
    const waiting = moves.get(prompt.id);
    if (!waiting) continue;
    const settled = settlePrompt(prompt, waiting);
    const patch: Record<string, unknown> = {
      platforms: settled.platforms,
      waiting_platforms: settled.waiting_platforms,
      ...(settled.idle ? { is_active: false, waiting_since: now.toISOString() } : {}),
    };
    const key = JSON.stringify(patch);
    const group = groups.get(key) ?? { ids: [], patch };
    group.ids.push(prompt.id);
    groups.set(key, group);
  }
  for (const { ids, patch } of groups.values()) {
    for (let i = 0; i < ids.length; i += CHUNK) {
      unwrap(
        await supabaseAdmin
          .from('prompts')
          .update(patch)
          .in('id', ids.slice(i, i + CHUNK))
          .eq('is_active', true)
          .select('id'),
      );
    }
  }
}

/**
 * Fits a brand that tracks again into the plan: a paused brand's prompts
 * don't count (00810), so others may have taken their room since. The
 * brand's own newest prompts past the plan's locations wait (00535), and its
 * platforms past their slots (00564); no other brand's prompt changes. Call
 * it once the brand is active. A pitch project or the demo brand has no part
 * in the plan's count: nothing waits. Returns how many prompts wait, whole
 * or on some platform. Server only (service role). Throws on a failed read
 * or write.
 */
export async function fitResumedBrand(
  organizationId: string,
  brandId: string,
  now: Date = new Date(),
): Promise<number> {
  // Read here, not through getOrgPlan: that takes a plan it can't read for
  // Starter's, and prompts of a bigger plan would wait.
  const { data: org, error } = await supabaseAdmin
    .from('organizations')
    .select(ORG_PLAN_COLUMNS)
    .eq('id', organizationId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!org) throw new Error('Workspace not found');
  // An ended plan tracks nothing and keeps its prompts as they are; the next
  // subscription fits them to its plan (add-on-sync).
  if (isCloud() && !isSubscriptionActive((org as OrgPlanRow).subscription_status as string)) {
    return 0;
  }
  const plan = planFromOrgRow(org as OrgPlanRow);
  const max = plan.limits.maxPrompts;
  if (max < 0 && !plan.slots) return 0;
  const counted = await countedBrandIds(organizationId);
  if (!counted.includes(brandId)) return 0;
  const changed = new Set<string>();

  if (max >= 0) {
    // The other brands as the plan's own count has them.
    const usage = await getOrgLocationUsage(supabaseAdmin, organizationId);
    const others = usage.total - (usage.byBrand.get(brandId) ?? 0);
    const own = await trackedPrompts<TrackedPrompt>([brandId], TRACKED_COLUMNS);
    const waiting = promptsToWait(await asCounted(organizationId, own), Math.max(0, max - others));
    await makeWait(waiting, now);
    for (const id of waiting) changed.add(id);
  }

  if (plan.slots) {
    const others = await trackedPrompts<SlottedPrompt>(
      counted.filter((id) => id !== brandId),
      SLOTTED_COLUMNS,
    );
    const used = slotUsage(await asCounted(organizationId, others));
    const own = await trackedPrompts<SlottedPrompt>([brandId], SLOTTED_COLUMNS);
    const ownCounted = await asCounted(organizationId, own);
    const room: Record<string, number> = {};
    for (const platform of slotUsage(ownCounted).keys()) {
      const free = freeSlots(plan.slots, used, platform);
      room[platform] = free === Infinity ? -1 : Math.floor(free);
    }
    const moves = platformsToWait(ownCounted, room);
    await makePlatformsWait(own, moves, now);
    for (const id of moves.keys()) changed.add(id);
  }
  return changed.size;
}

/**
 * Tracks an account again once it has a plan (a handed-over account that
 * paid, lib/billing/offer-purchase.ts): its paused brands start, oldest
 * first, as many as the plan has; then their paused prompts, oldest first, as
 * far as the plan's locations go. What is tracked already stays, prompts past
 * the plan stay paused, and a brand staff stopped stays stopped. Returns how
 * many prompts started. Server only (service role). Throws on a failed read
 * or write.
 */
export async function resumeTracking(organizationId: string): Promise<number> {
  const { data: org, error } = await supabaseAdmin
    .from('organizations')
    .select(ORG_PLAN_COLUMNS)
    .eq('id', organizationId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!org) throw new Error('Workspace not found');
  if (isCloud() && !isSubscriptionActive((org as OrgPlanRow).subscription_status as string)) {
    return 0;
  }
  const plan = planFromOrgRow(org as OrgPlanRow);
  const { maxBrands } = plan.limits;
  const counted = await countedBrandIds(organizationId);
  const paused = unwrap(
    await supabaseAdmin
      .from('brands')
      .select('id')
      .eq('organization_id', organizationId)
      .eq('is_demo', false)
      .eq('is_active', false)
      .is('pitch_expires_at', null)
      .is('staff_stopped_at', null)
      .order('created_at', { ascending: true }),
  ) as { id: string }[];
  const starting = paused
    .slice(0, maxBrands < 0 ? undefined : Math.max(0, maxBrands - counted.length))
    .map((brand) => brand.id);
  if (starting.length) {
    unwrap(
      await supabaseAdmin
        .from('brands')
        .update({ is_active: true })
        .eq('organization_id', organizationId)
        .in('id', starting)
        .select('id'),
    );
  }

  const prompts = (
    await asCounted(
      organizationId,
      await trackedPrompts<TrackedPrompt>([...counted, ...starting], TRACKED_COLUMNS, true),
    )
  ).reverse();
  const usage = await getOrgLocationUsage(supabaseAdmin, organizationId);
  const fits = promptsThatFit(
    plan,
    usage.total,
    prompts.map((p) => promptLocationCount(p.regions, p.daily_runs, p.tracking_frequency)),
  );
  const ids = prompts.slice(0, fits).map((prompt) => prompt.id);
  for (let i = 0; i < ids.length; i += CHUNK) {
    unwrap(
      await supabaseAdmin
        .from('prompts')
        .update({ is_active: true, waiting_since: null })
        .in('id', ids.slice(i, i + CHUNK))
        .select('id'),
    );
  }
  await settleSlots(organizationId, plan.slots);
  return ids.length;
}

/**
 * waitOverSlots after a change that adds tracking (a new or resumed prompt,
 * more locations), logged rather than thrown: the change itself is saved,
 * and the next one settles what this one couldn't.
 */
export async function settleSlots(
  organizationId: string,
  slots: Readonly<Record<string, number>> | undefined,
): Promise<void> {
  if (!slots) return;
  try {
    const waiting = await waitOverSlots(organizationId, slots);
    if (waiting) console.log(`[slots] ${waiting} prompt(s) now wait on a platform past its slots`);
  } catch (err) {
    console.error('[slots] Platforms past their slots not set waiting:', err);
  }
}
