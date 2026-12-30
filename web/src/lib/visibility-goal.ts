import { shareOfVoice } from '@/lib/insights-kpis';
import type { SamePromptComparison, SamePromptTotals } from '@/lib/insights-same-prompts';
import { computeAiVisibilityScore } from '@/lib/visibility-score';

/**
 * A brand's goal with a date (#4235): one measure, a target and the day to
 * reach it by, kept on the KPI's own row (kpi_definitions, 00801), so the
 * Action Center's target and the goal are one number.
 *
 * Everything shown is worked out when it is read, from 7-day averages over
 * the same prompts: those answered both in the goal's first 7 days and in its
 * latest 7, so adding or pausing prompts moves neither. On track and Behind
 * say how the pace so far compares with an even pace; they forecast nothing.
 *
 * The Monday summary says the same from server/src/lib/visibility-goal.js:
 * change both, their tests share visibility-goal.cases.json.
 */

export const GOAL_METRICS = ['ai_visibility', 'leaderboard_rank', 'share_of_voice'] as const;
export type GoalMetric = (typeof GOAL_METRICS)[number];
export const isGoalMetric = (value: unknown): value is GoalMetric =>
  GOAL_METRICS.includes(value as GoalMetric);

/** Days in an average. */
export const GOAL_WINDOW_DAYS = 7;
/** Days before a goal can be judged: two averages that share no day. */
export const GOAL_MIN_DAYS = 2 * GOAL_WINDOW_DAYS;
/** Prompts both averages need in common. */
export const GOAL_MIN_PROMPTS = 5;
/** The lowest rank a goal can aim at. */
export const GOAL_MAX_RANK = 100;
/** How far short of an even pace still counts as on track, as a part of the whole way. */
const SLACK = 0.1;

const DAY_MS = 86_400_000;
export const addDays = (day: string, n: number) =>
  new Date(Date.parse(`${day}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);
export const daysBetween = (from: string, to: string) =>
  Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS);

export interface VisibilityGoal {
  metric: GoalMetric;
  target: number;
  /** The first and the last day, 'YYYY-MM-DD'. */
  startsOn: string;
  endsOn: string;
}

/**
 * `early`: under two weeks of it. `few`: too few of the same prompts were
 * answered in both averages. `hold`: the brand is paused. `ended`: its day
 * passed without reaching it; `reached` stays reached after the day too.
 */
export type GoalStatus = 'on_track' | 'behind' | 'reached' | 'ended' | 'early' | 'few' | 'hold';

export interface GoalView extends VisibilityGoal {
  status: GoalStatus;
  /** The averages; null until both can be measured. */
  start: number | null;
  now: number | null;
  /** The prompts both are measured on. */
  prompts: number;
  /** Days to the last one, today left out; 0 once it passed. */
  daysLeft: number;
  /** Its last day passed: the figures are the result, and a new goal can be set. */
  over: boolean;
}

export function isValidGoalTarget(metric: GoalMetric, target: number): boolean {
  if (!Number.isFinite(target)) return false;
  if (metric === 'leaderboard_rank') {
    return Number.isInteger(target) && target >= 1 && target <= GOAL_MAX_RANK;
  }
  return target > 0 && target <= 100;
}

/** The two averages' days: the goal's first 7, and the latest 7 up to its last day. Null too early. */
export function goalWindows(goal: Pick<VisibilityGoal, 'startsOn' | 'endsOn'>, today: string) {
  const last = today < goal.endsOn ? today : goal.endsOn;
  if (daysBetween(goal.startsOn, last) + 1 < GOAL_MIN_DAYS) return null;
  return {
    start: { dayFrom: goal.startsOn, dayTo: addDays(goal.startsOn, GOAL_WINDOW_DAYS - 1) },
    now: { dayFrom: addDays(last, -(GOAL_WINDOW_DAYS - 1)), dayTo: last },
  };
}

const score = (
  answers: number,
  t: { mention_answers: number; citation_answers: number; position_factor: number | null },
) =>
  computeAiVisibilityScore({
    answers,
    mentionAnswers: t.mention_answers,
    citationAnswers: t.citation_answers,
    positionFactor: t.position_factor,
  });

/** A measure over one window; a rank among the competitors tracked in both. */
function measure(metric: GoalMetric, t: SamePromptTotals, other: SamePromptTotals): number | null {
  if (metric === 'share_of_voice') return shareOfVoice(t.total_mentions, t.competitor_mentions);
  const own = score(t.answers, t);
  if (metric === 'ai_visibility' || own === null) return own;
  const both = new Set(other.by_competitor.map((c) => c.competitor_id));
  const ahead = t.by_competitor.filter(
    (c) => both.has(c.competitor_id) && (score(t.answers, c) ?? 0) > own,
  );
  return ahead.length + 1;
}

/** The goal as shown; `same` compares its two windows, null when they weren't read. */
export function goalView(
  goal: VisibilityGoal,
  same: SamePromptComparison | null,
  { today, paused }: { today: string; paused: boolean },
): GoalView {
  const windows = goalWindows(goal, today);
  const over = today > goal.endsOn;
  const enough = same !== null && same.samePrompts >= GOAL_MIN_PROMPTS;
  const start = enough ? measure(goal.metric, same.prev, same.cur) : null;
  const now = enough ? measure(goal.metric, same.cur, same.prev) : null;
  const view = {
    ...goal,
    start: now === null ? null : start,
    now: start === null ? null : now,
    prompts: same?.samePrompts ?? 0,
    daysLeft: Math.max(0, daysBetween(today, goal.endsOn)),
    over,
  };
  const status = (): GoalStatus => {
    if (paused && !over) return 'hold';
    if (!windows) return 'early';
    if (view.start === null || view.now === null) return over ? 'ended' : 'few';
    const lower = goal.metric === 'leaderboard_rank';
    const met = lower ? view.now <= goal.target : view.now >= goal.target;
    if (met) return 'reached';
    if (over) return 'ended';
    const way = lower ? view.start - goal.target : goal.target - view.start;
    const done = lower ? view.start - view.now : view.now - view.start;
    // It started past the target and fell back under it.
    if (way <= 0) return 'behind';
    const pace =
      daysBetween(windows.start.dayTo, windows.now.dayTo) /
      daysBetween(windows.start.dayTo, goal.endsOn);
    const due = Math.max(0, pace - SLACK) * way;
    // A rank moves in whole places: only the whole places due by now count.
    return done >= (lower ? Math.floor(due) : due) ? 'on_track' : 'behind';
  };
  return { ...view, status: status() };
}

/** How far along the way from the start to the target, 0 to 100, for the bar. */
export function goalProgress({ start, now, target, status }: GoalView): number {
  if (status === 'reached') return 100;
  if (start === null || now === null || start === target) return 0;
  return Math.round(Math.min(1, Math.max(0, (now - start) / (target - start))) * 100);
}
