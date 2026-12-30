import supabaseAdmin from '../config/supabase.js';
import { computeAiVisibilityScore } from '../config/visibility-score.js';

/**
 * A brand's goal with a date (#4235, 00790) for the Monday summary: the same
 * figures and the same On track or Behind as Visibility › Overview shows.
 *
 * Mirrors web/src/lib/visibility-goal.ts, where the rules are explained:
 * change both, their tests share visibility-goal.cases.json.
 */

const METRICS = new Set(['ai_visibility', 'leaderboard_rank', 'share_of_voice']);
export const GOAL_WINDOW_DAYS = 7;
export const GOAL_MIN_DAYS = 2 * GOAL_WINDOW_DAYS;
export const GOAL_MIN_PROMPTS = 5;
const SLACK = 0.1;

const DAY_MS = 86_400_000;
const addDays = (day, n) =>
  new Date(Date.parse(`${day}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);
const daysBetween = (from, to) =>
  Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS);
const round1 = (n) => Math.round(n * 10) / 10;

/** The two averages' days: the goal's first 7, and the latest 7 up to its last day. Null too early. */
export function goalWindows(goal, today) {
  const last = today < goal.endsOn ? today : goal.endsOn;
  if (daysBetween(goal.startsOn, last) + 1 < GOAL_MIN_DAYS) return null;
  return {
    start: { dayFrom: goal.startsOn, dayTo: addDays(goal.startsOn, GOAL_WINDOW_DAYS - 1) },
    now: { dayFrom: addDays(last, -(GOAL_WINDOW_DAYS - 1)), dayTo: last },
  };
}

const score = (answers, t) =>
  computeAiVisibilityScore({
    answers: Number(answers ?? 0),
    mentionAnswers: Number(t.mention_answers ?? 0),
    citationAnswers: Number(t.citation_answers ?? 0),
    positionFactor:
      t.position_factor === null || t.position_factor === undefined
        ? null
        : Number(t.position_factor),
  });

function measure(metric, t, other) {
  if (metric === 'share_of_voice') {
    const own = Number(t.total_mentions ?? 0);
    const all = own + Number(t.competitor_mentions ?? 0);
    return all > 0 ? round1((own / all) * 100) : null;
  }
  const own = score(t.answers, t);
  if (metric === 'ai_visibility' || own === null) return own;
  const both = new Set((other.by_competitor ?? []).map((c) => c.competitor_id));
  return (
    (t.by_competitor ?? []).filter(
      (c) => both.has(c.competitor_id) && (score(t.answers, c) ?? 0) > own,
    ).length + 1
  );
}

/**
 * The goal as shown. `same` is insights_same_prompt_compare_daily's answer
 * over its two windows, or null when they weren't read.
 */
export function goalView(goal, same, { today, paused = false }) {
  const windows = goalWindows(goal, today);
  const over = today > goal.endsOn;
  const prompts = Number(same?.same_prompts ?? 0);
  const enough = same?.complete === true && prompts >= GOAL_MIN_PROMPTS;
  const first = enough ? measure(goal.metric, same.prev ?? {}, same.cur ?? {}) : null;
  const latest = enough ? measure(goal.metric, same.cur ?? {}, same.prev ?? {}) : null;
  const measured = first !== null && latest !== null;
  const start = measured ? first : null;
  const now = measured ? latest : null;
  const status = () => {
    if (paused && !over) return 'hold';
    if (!windows) return 'early';
    if (!measured) return over ? 'ended' : 'few';
    const lower = goal.metric === 'leaderboard_rank';
    if (lower ? now <= goal.target : now >= goal.target) return 'reached';
    if (over) return 'ended';
    const way = lower ? start - goal.target : goal.target - start;
    const done = lower ? start - now : now - start;
    if (way <= 0) return 'behind';
    const pace =
      daysBetween(windows.start.dayTo, windows.now.dayTo) /
      daysBetween(windows.start.dayTo, goal.endsOn);
    const due = Math.max(0, pace - SLACK) * way;
    return done >= (lower ? Math.floor(due) : due) ? 'on_track' : 'behind';
  };
  return {
    ...goal,
    start,
    now,
    prompts,
    daysLeft: Math.max(0, daysBetween(today, goal.endsOn)),
    over,
    status: status(),
  };
}

/**
 * The brand's goal on `today`; null without one, on a database without the
 * dates yet, or once it was over for a week: its result was told then.
 */
export async function readGoal(brandId, today) {
  const { data, error } = await supabaseAdmin
    .from('kpi_definitions')
    .select('kpi_key, target, goal_starts_on, goal_ends_on')
    .eq('brand_id', brandId)
    .not('goal_ends_on', 'is', null)
    .maybeSingle();
  if (error?.code === '42703') return null;
  if (error) throw new Error(`goal: ${error.message}`);
  if (!data || !METRICS.has(data.kpi_key)) return null;
  const goal = {
    metric: data.kpi_key,
    target: Number(data.target),
    startsOn: data.goal_starts_on,
    endsOn: data.goal_ends_on,
  };
  if (goal.startsOn > today || daysBetween(goal.endsOn, today) > 7) return null;
  const windows = goalWindows(goal, today);
  if (!windows) return goalView(goal, null, { today });
  const { data: same, error: compareError } = await supabaseAdmin.rpc(
    'insights_same_prompt_compare_daily',
    {
      p_brand_id: brandId,
      p_cur_from: windows.now.dayFrom,
      p_cur_to: windows.now.dayTo,
      p_prev_from: windows.start.dayFrom,
      p_prev_to: windows.start.dayTo,
    },
  );
  if (compareError) throw new Error(`goal figures: ${compareError.message}`);
  return goalView(goal, same, { today });
}
