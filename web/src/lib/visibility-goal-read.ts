import { getSamePromptComparison } from '@/lib/actions/tracking';
import { dbClient } from '@/lib/supabase/scoped';
import {
  goalView,
  goalWindows,
  isGoalMetric,
  type GoalView,
  type VisibilityGoal,
} from '@/lib/visibility-goal';

/** The brand's goal, and what the page needs to offer one. */
export interface BrandGoal {
  goal: GoalView | null;
  /** The Visibility score's target in the Action Center, while that KPI is on. */
  scoreTarget: number | null;
}

/**
 * The brand's goal as it stood on `asOf` (a report's last day, or today):
 * whatever the page's filters, over the same prompts at both ends. Null when
 * there is none, or it started later. For the server only.
 */
export async function readBrandGoal(brandId: string, asOf: string): Promise<BrandGoal> {
  const supabase = await dbClient();
  const [rows, brand] = await Promise.all([
    supabase
      .from('kpi_definitions')
      .select('kpi_key, target, is_active, goal_starts_on, goal_ends_on')
      .eq('brand_id', brandId),
    supabase.from('brands').select('is_active').eq('id', brandId).maybeSingle(),
  ]);
  // A database without the goal's days yet has no goal.
  if (rows.error?.code === '42703') return { goal: null, scoreTarget: null };
  if (rows.error) throw new Error(rows.error.message);
  const all = rows.data ?? [];
  const score = all.find((r) => r.kpi_key === 'ai_visibility' && r.is_active);
  const scoreTarget = score ? Number(score.target) : null;
  const row = all.find((r) => r.goal_ends_on !== null);
  if (!row?.goal_starts_on || !row.goal_ends_on || !isGoalMetric(row.kpi_key)) {
    return { goal: null, scoreTarget };
  }
  if (row.goal_starts_on > asOf) return { goal: null, scoreTarget };
  const goal: VisibilityGoal = {
    metric: row.kpi_key,
    target: Number(row.target),
    startsOn: row.goal_starts_on,
    endsOn: row.goal_ends_on,
  };
  const windows = goalWindows(goal, asOf);
  const same = windows
    ? await getSamePromptComparison(brandId, { days: windows.now, previousDays: windows.start })
    : null;
  return {
    goal: goalView(goal, same, { today: asOf, paused: brand.data?.is_active === false }),
    scoreTarget,
  };
}
