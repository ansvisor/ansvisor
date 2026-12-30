'use server';

import { z } from 'zod';
import { EDITORS, editableBrand, signedIn } from '@/lib/brand-marks';
import {
  addDays,
  GOAL_METRICS,
  GOAL_MIN_DAYS,
  isValidGoalTarget,
  type GoalMetric,
} from '@/lib/visibility-goal';
import { readBrandGoal, type BrandGoal } from '@/lib/visibility-goal-read';
import { assertWritable } from '@/lib/subscription-guard';
import { invalidateVisibilityCache } from '@/lib/visibility-cache/invalidate';

/**
 * A brand's goal with a date (#4235, 00801), written as the signed-in person
 * onto the KPI's own row. It is read with the trend's markers
 * (getInsightsData) and in reports (lib/visibility-goal-read.ts).
 */

const goalInput = z.object({
  // guid, not uuid: the demo brand's id is made by hand.
  brandId: z.guid(),
  metric: z.enum(GOAL_METRICS),
  target: z.number(),
  endsOn: z.iso.date(),
  /** A new goal, counted from today, in place of one that is over. */
  restart: z.boolean().default(false),
});

/** The brand's goal as it stands today, and the Visibility score's target to start one from. */
export async function getVisibilityGoal(brandId: string): Promise<BrandGoal> {
  return readBrandGoal(z.guid().parse(brandId), new Date().toISOString().slice(0, 10));
}

/** Sets the brand's one goal, or changes it. Admins and Managers only. */
export async function saveVisibilityGoal(input: {
  brandId: string;
  metric: GoalMetric;
  target: number;
  endsOn: string;
  restart?: boolean;
}): Promise<void> {
  await assertWritable({ brandId: input.brandId });
  const { brandId, metric, target, endsOn, restart } = goalInput.parse(input);
  if (!isValidGoalTarget(metric, target)) throw new Error('Invalid goal target');
  const { supabase, role, organizationId } = await signedIn();
  if (!EDITORS.has(String(role))) throw new Error('Only Admins and Managers set goals');
  const brand = await editableBrand(supabase, brandId, organizationId);
  const { data: current } = await supabase
    .from('kpi_definitions')
    .select('goal_starts_on')
    .eq('brand_id', brand)
    .eq('kpi_key', metric)
    .maybeSingle();
  const today = new Date().toISOString().slice(0, 10);
  const startsOn = restart ? today : (current?.goal_starts_on ?? today);
  // Two 7-day averages have to fit, or it could never be judged.
  if (endsOn < today || endsOn < addDays(startsOn, GOAL_MIN_DAYS - 1)) {
    throw new Error('The goal needs at least two weeks');
  }
  const { error } = await supabase.rpc('save_visibility_goal', {
    p_brand_id: brand,
    p_kpi_key: metric,
    p_target: target,
    p_ends_on: endsOn,
    p_restart: restart,
  });
  if (error) throw new Error(error.message);
  // The trend's goal line is the KPI's target, kept with the insights.
  await invalidateVisibilityCache(brand);
}

/**
 * Removes the goal's dates; the KPI and its target stay in the Action Center.
 * The rank has no KPI there, so its row goes. Admins and Managers only.
 */
export async function removeVisibilityGoal(brandId: string): Promise<void> {
  await assertWritable({ brandId });
  const { supabase, role, organizationId } = await signedIn();
  if (!EDITORS.has(String(role))) throw new Error('Only Admins and Managers remove goals');
  const brand = await editableBrand(supabase, z.guid().parse(brandId), organizationId);
  const rank = await supabase
    .from('kpi_definitions')
    .delete()
    .eq('brand_id', brand)
    .eq('kpi_key', 'leaderboard_rank');
  if (rank.error) throw new Error(rank.error.message);
  const { error } = await supabase
    .from('kpi_definitions')
    .update({ goal_starts_on: null, goal_ends_on: null })
    .eq('brand_id', brand)
    .not('goal_ends_on', 'is', null);
  if (error) throw new Error(error.message);
  await invalidateVisibilityCache(brand);
}
