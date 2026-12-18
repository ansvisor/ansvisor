import type { ActionItem } from '@/lib/actions/action-center';
import type { ActionCategory, ActionStatus } from '@/lib/action-center/registry';
import type { TodayWho } from '@/lib/action-center/today';
import { isInReview } from '@/lib/action-center/board';
import { affectedOf } from '@/lib/action-center/affected';
import { platformName } from '@/lib/signals/names';
import { startOfDayIn, dayIn } from '@/lib/time-zone';

/**
 * Action Center › Today's Board (Plan v3, item 8): today's work in three
 * columns, To do, In progress and Done. Nothing here ranks or picks: the
 * open cards are the person's focus as Today's focus reads it (in its
 * order), and Done is what was completed today on the brand, as the Actions
 * list reads it. A column is a status the action already has: To do is New,
 * In progress is In progress or On hold, Done is Completed.
 */

/** List, the default, or Board: `?view=board`, as the Actions tab keeps it. */
export const TODAY_VIEWS = ['list', 'board'] as const;
export type TodayView = (typeof TODAY_VIEWS)[number];
export const DEFAULT_TODAY_VIEW: TodayView = 'list';

/** The Board's columns, left to right. */
export const TODAY_BOARD_COLUMNS = ['todo', 'in_progress', 'done'] as const;
export type TodayBoardColumn = (typeof TODAY_BOARD_COLUMNS)[number];

/** One card: its action, and from the focus, who does its first step and that step's time. */
export interface TodayBoardCard {
  action: ActionItem;
  who: TodayWho | null;
  /** The first step's estimate, e.g. "~15m"; null when it has none. */
  effort: string | null;
}

/** The column an action's status puts it in; null for a dismissed one. */
export function todayColumnOf(status: ActionStatus): TodayBoardColumn | null {
  switch (status) {
    case 'new':
      return 'todo';
    case 'in_progress':
    case 'on_hold':
      return 'in_progress';
    case 'completed':
      return 'done';
    default:
      return null;
  }
}

/** The status a card dropped on a column takes. */
export const COLUMN_STATUS: Record<TodayBoardColumn, ActionStatus> = {
  todo: 'new',
  in_progress: 'in_progress',
  done: 'completed',
};

/** Completed (not replaced by the nightly pass) on `day` (YYYY-MM-DD) on `zone`'s clock. */
function completedOn(action: ActionItem, day: string, zone: string): boolean {
  if (action.status !== 'completed' || action.replaced) return false;
  const at = Date.parse(action.updatedAt);
  return !Number.isNaN(at) && dayIn(at, zone) === day;
}

/** The day before `now` on `zone`'s clock, YYYY-MM-DD. */
function yesterdayIn(now: Date, zone: string): string {
  const start = Date.parse(startOfDayIn(dayIn(now.getTime(), zone), zone));
  return dayIn(start - 1, zone);
}

/**
 * The Board's cards in each column. The focus's open cards keep their
 * order; each takes the freshest copy of its action from the list when it
 * has one (a move shows there first). Done is today's completed actions,
 * the latest first. `actions` is null while the list reads: Done then waits.
 */
export function todayBoardColumns(
  focus: readonly TodayBoardCard[],
  actions: readonly ActionItem[] | null,
  now: Date,
  zone: string,
): Record<TodayBoardColumn, TodayBoardCard[]> {
  const columns: Record<TodayBoardColumn, TodayBoardCard[]> = {
    todo: [],
    in_progress: [],
    done: [],
  };
  const byId = new Map((actions ?? []).map((action) => [action.id, action]));
  const placed = new Set<string>();
  for (const card of focus) {
    const action = byId.get(card.action.id) ?? card.action;
    const column = todayColumnOf(action.status);
    if (!column || column === 'done') continue;
    columns[column].push({ ...card, action });
    placed.add(action.id);
  }
  const today = dayIn(now.getTime(), zone);
  columns.done = (actions ?? [])
    .filter((action) => !placed.has(action.id) && completedOn(action, today, zone))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    .map((action) => {
      const fromFocus = focus.find((card) => card.action.id === action.id);
      return { action, who: fromFocus?.who ?? null, effort: fromFocus?.effort ?? null };
    });
  return columns;
}

/** How many actions were completed yesterday on `zone`'s clock (the Done column's foot). */
export function doneYesterday(actions: readonly ActionItem[], now: Date, zone: string): number {
  const day = yesterdayIn(now, zone);
  return actions.filter((action) => completedOn(action, day, zone)).length;
}

/**
 * A step's estimate in minutes: "~15m", "~2h", "1.5h" or "30 min". Null for
 * one that names no time (such as "low").
 */
export function effortMinutes(effort: string | null | undefined): number | null {
  const match = effort
    ?.trim()
    .match(/^~?\s*(\d+(?:[.,]\d+)?)\s*(m|min|mins|minutes|h|hr|hrs|hours?)$/i);
  if (!match) return null;
  const value = Number(match[1].replace(',', '.'));
  if (!Number.isFinite(value) || value <= 0) return null;
  return Math.round(match[2].toLowerCase().startsWith('h') ? value * 60 : value);
}

/** The cards' estimates added up; null when none of them names a time. */
export function totalMinutes(cards: readonly Pick<TodayBoardCard, 'effort'>[]): number | null {
  const minutes = cards.map((card) => effortMinutes(card.effort)).filter((m) => m !== null);
  return minutes.length > 0 ? minutes.reduce((sum, m) => sum + m, 0) : null;
}

/** A time as the Board writes it: minutes under an hour, else hours to the half. */
export function shownTime(minutes: number): { unit: 'minutes' | 'hours'; count: number } {
  if (minutes < 60) return { unit: 'minutes', count: Math.max(1, Math.round(minutes)) };
  return { unit: 'hours', count: Math.round((minutes / 60) * 2) / 2 };
}

/**
 * The Board's chips: All, what an agent can do, high impact, each category
 * on the board (the Actions list's Category filter), and what is assigned to
 * the person (its Assignee filter).
 */
export type TodayChip = 'all' | 'agent' | 'high' | 'mine' | `category:${ActionCategory}`;

/** Whether a card shows under a chip. */
export function inTodayChip(card: TodayBoardCard, chip: TodayChip, userId: string | null): boolean {
  if (chip === 'all') return true;
  if (chip === 'agent') return card.who === 'agent';
  if (chip === 'high')
    return card.action.priorityLevel === 'critical' || card.action.priorityLevel === 'high';
  if (chip === 'mine')
    return card.who === 'me' || (userId !== null && card.action.assignee?.id === userId);
  return card.action.category === chip.slice('category:'.length);
}

/** The chips to show: All, then each with a card under it, in a fixed order. */
export function todayChips(cards: readonly TodayBoardCard[], userId: string | null): TodayChip[] {
  const categories = [...new Set(cards.map((card) => card.action.category))].sort();
  const candidates: TodayChip[] = [
    'agent',
    'high',
    ...categories.map((category) => `category:${category}` as TodayChip),
    'mine',
  ];
  return [
    'all',
    ...candidates.filter((chip) => cards.some((card) => inTodayChip(card, chip, userId))),
  ];
}

/**
 * A card's one main button: review what waits for approval, let the agent
 * do an agent's step, continue what has steps done, else start. None on a
 * done card.
 */
export type TodayPrimary = 'review' | 'agent' | 'continue' | 'start';

export function todayPrimary(card: TodayBoardCard): TodayPrimary | null {
  const { action } = card;
  if (action.status === 'completed' || action.status === 'dismissed') return null;
  if (isInReview(action)) return 'review';
  if (card.who === 'agent') return 'agent';
  return action.taskCompleted > 0 ? 'continue' : 'start';
}

/**
 * What a card says it reaches: the first platform its payload names (and how
 * many more), and its prompts, as the Affected tab counts them from the
 * payload. Nothing is read beyond the action itself; a count it doesn't hold
 * is left out, never guessed.
 */
export function cardReach(action: Pick<ActionItem, 'payload'>): {
  platform: string | null;
  morePlatforms: number;
  prompts: number;
} {
  const affected = affectedOf([], action.payload);
  const platforms = [...new Set(affected.platforms.map(platformName))];
  return {
    platform: platforms[0] ?? null,
    morePlatforms: Math.max(0, platforms.length - 1),
    prompts: affected.promptTotal,
  };
}
