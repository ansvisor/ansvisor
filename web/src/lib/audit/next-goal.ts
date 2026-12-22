/**
 * Audit's next goal (owner's mockup, idea 8): "Fix 3 E-E-A-T issues to reach
 * 60". The scorer (server/src/lib/audit/scorer.js) takes a category's score as
 * the mean of its evaluated signals, and the total as the weighted mean of the
 * categories that have one. A failing or warning signal fixed scores 1, so it
 * lifts its category by (1 − its score) / evaluated. The goal is the category
 * where fixing up to three of its issues, the biggest first, lifts the total
 * most. Informational signals aren't scored and never count.
 */
export interface NextGoalSignal {
  category: string | null;
  status: string;
  score: number | null;
  evidenceLevel?: string | null;
}

export interface NextGoalCategory {
  key: string;
  weight: number;
}

export interface AuditNextGoal {
  category: string;
  /** How many issues to fix, at most three. */
  count: number;
  /** The total, out of 100, once they're fixed. */
  reach: number;
}

const MAX_FIXES = 3;

export function auditNextGoal(
  signals: NextGoalSignal[],
  categoryScores: Record<string, { score: number | null; evaluated: number } | undefined>,
  categories: NextGoalCategory[],
  totalScore: number | null,
): AuditNextGoal | null {
  if (totalScore === null) return null;
  const scored = categories.filter((c) => typeof categoryScores[c.key]?.score === 'number');
  const weightSum = scored.reduce((sum, c) => sum + c.weight, 0);
  if (weightSum <= 0) return null;

  let best: { category: string; count: number; lift: number } | null = null;
  for (const cat of scored) {
    const evaluated = categoryScores[cat.key]!.evaluated;
    if (evaluated <= 0) continue;
    const gaps = signals
      .filter(
        (s) =>
          s.category === cat.key &&
          (s.status === 'fail' || s.status === 'warn') &&
          typeof s.score === 'number' &&
          s.evidenceLevel !== 'informational',
      )
      .map((s) => 1 - (s.score as number))
      .filter((gap) => gap > 0)
      .sort((a, b) => b - a)
      .slice(0, MAX_FIXES);
    if (gaps.length === 0) continue;
    const lift = ((cat.weight / weightSum) * gaps.reduce((a, b) => a + b, 0)) / evaluated;
    if (!best || lift > best.lift) best = { category: cat.key, count: gaps.length, lift };
  }
  if (!best) return null;

  const now = Math.round(totalScore * 100);
  const reach = Math.min(100, Math.round((totalScore + best.lift) * 100));
  // A goal that doesn't move the number shown isn't one.
  return reach > now ? { category: best.category, count: best.count, reach } : null;
}
