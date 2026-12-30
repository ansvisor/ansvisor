import type { Signal } from '@/lib/signals/map';
import type { StoryFamily } from './story';

/**
 * How far an action's goal ("Done when") reaches: the one place that says so.
 * A goal is a target to measure the action against, never a forecast.
 *
 *  - What the brand holds now, or can simply fix: all of it.
 *  - What was lost: LOSS_SHARE of it back. Winning back every lost prompt by
 *    the goal's date isn't realistic.
 *  - A gap, where the brand isn't yet: the next step from where it is now,
 *    GAP_STEP_SHARE of the items, GAP_STEP_MAX at most, never fewer than one.
 *  - A topic: a rate, not a prompt count. Its prompts are added, paused and
 *    deleted while the action is open, so a count saved with the finding goes
 *    stale. A fall aims at the rate it fell from, a gap GAP_STEP_POINTS up.
 */

/** Share of the lost items the goal asks back: 5 of 7. */
export const LOSS_SHARE = 0.7;
/** Share of a gap's items the goal asks for: 1 in 5. */
export const GAP_STEP_SHARE = 0.2;
/** The most items a gap's goal asks for, however big the gap. */
export const GAP_STEP_MAX = 10;
/** Percentage points a topic's gap asks for above its rate now. */
export const GAP_STEP_POINTS = 10;
/** Days to the goal, from the day work starts, when the action has no due date. */
export const GOAL_DAYS = 30;

/** A line of an action's History, as far as the goal's clock reads it. */
export interface GoalEvent {
  event: string;
  data: Record<string, unknown>;
  createdAt: string;
}

/**
 * The day the goal's GOAL_DAYS run from, without a due date. An action still
 * New hasn't been started, so its clock hasn't either: today. A started one
 * keeps the day it first left New, oldest line first (History, status_changed),
 * so a missed goal stays visible (D9). The day it was raised when neither says.
 */
export function goalStart(
  action: { status?: string; createdAt: string },
  events: readonly GoalEvent[] = [],
  now: Date = new Date(),
): Date {
  if (action.status === 'new') return now;
  let started: string | null = null;
  for (const { event, data, createdAt } of events) {
    if (event !== 'status_changed') continue;
    // Set back to New: it starts again.
    if (data.to === 'new') started = null;
    else if (data.to === 'in_progress' || data.to === 'on_hold') started ??= createdAt;
  }
  return new Date(started ?? action.createdAt);
}

/** Families about something the brand had and lost. */
const LOSS_FAMILIES: readonly StoryFamily[] = [
  'citationLoss',
  'visibilityLoss',
  'mentionLoss',
  'trafficLoss',
  'searchLoss',
];

/** Families about something the brand doesn't have yet. */
const GAP_FAMILIES: readonly StoryFamily[] = [
  'citationGap',
  'visibilityGap',
  'mentionGap',
  'competitorBehind',
  'trafficGap',
  'searchGap',
  'sourcePresence',
  'sourceLinks',
];

/** How many of the action's `count` items its goal asks for. */
export function goalTarget(family: StoryFamily, count: number): number {
  if (count <= 0) return 0;
  if (LOSS_FAMILIES.includes(family)) return Math.ceil(count * LOSS_SHARE);
  if (!GAP_FAMILIES.includes(family)) return count;
  return Math.min(GAP_STEP_MAX, Math.max(1, Math.ceil(count * GAP_STEP_SHARE)));
}

/** Findings about a topic whose two values are the share of its prompts the brand appears on. */
const TOPIC_FALLS: readonly string[] = ['topic_drop', 'topic_slipping'];
const TOPIC_GAPS: readonly string[] = ['topic_gap', 'topic_uncovered'];

export const isTopicRate = (signal: Pick<Signal, 'kind'>): boolean =>
  TOPIC_FALLS.includes(signal.kind) || TOPIC_GAPS.includes(signal.kind);

/**
 * A topic's rate now, the one it fell from (null for a gap) and the one its
 * goal asks for, in percent. Null when the finding recorded no rate.
 */
export function topicGoal(
  signal: Pick<Signal, 'kind' | 'previousValue' | 'currentValue'>,
): { now: number; before: number | null; target: number } | null {
  const { previousValue: before, currentValue: now } = signal;
  if (now === null) return null;
  if (TOPIC_FALLS.includes(signal.kind)) {
    return before === null ? null : { now, before, target: before };
  }
  if (!TOPIC_GAPS.includes(signal.kind)) return null;
  return { now, before: null, target: Math.min(100, now + GAP_STEP_POINTS) };
}
