/**
 * The Tracked Prompts table's search, filters and order, as pure functions
 * (Scale PR 5). The browser runs them on a brand's whole roster today; the
 * server runs the same ones for a brand too large to send whole, so both
 * show the same rows in the same order.
 *
 * The steps follow the page: search, Status, Work and Tags first (the
 * Performance counts are out of these), then the funnel stage, then
 * Performance and the order.
 */

import type { PromptVisibilitySummary } from '@/lib/actions/tracking';
import type { PromptWorkStatus } from '@/lib/actions/prompt-workflow';
import { FUNNEL_STAGES, type FunnelStage } from '@/lib/funnel-stages';
import {
  compareLateness,
  type PromptPerformance,
  type PromptPositionCell,
} from '@/lib/prompt-position-summary';
import type { PromptMove, PromptMoveSets } from '@/lib/prompt-moves';
import { matchesStage, type StageFilter } from '@/lib/prompt-stage-filter';
import { matchesStatusFilter, newFirst, type PromptStatusFilter } from '@/lib/prompt-status';
import {
  compareGroups,
  compareNullsLast,
  comparePromptSortRows,
  isAllPromptsSortKey,
  isGroupSortKey,
  type AllPromptsSortKey,
  type SortDir,
} from '@/app/[locale]/(dashboard)/dashboard/prompts/prompt-sort';
import type { UnsteadyPlatform } from '@/lib/unsteady-prompts';
import type { Prompt } from '@/types';

export type PerformanceFilter = 'all' | PromptPerformance | PromptMove | 'unsteady';

/** The rows AI names the brand in only sometimes, with the platforms (00803). */
export type UnsteadyRows = ReadonlyMap<string, readonly UnsteadyPlatform[]>;

/**
 * Lost and Won follow the four places: they compare the range with the one
 * before. Unsteady (named only sometimes) reads the last 30 days.
 */
export const PERFORMANCE_FILTERS: PerformanceFilter[] = [
  'all',
  'best',
  'good',
  'late',
  'missing',
  'lost',
  'won',
  'unsteady',
];

/** A Performance option from a link (`?performance=lost`); All for none or an unknown one. */
export function performanceFilterOf(value: string | null | undefined): PerformanceFilter {
  return PERFORMANCE_FILTERS.includes(value as PerformanceFilter)
    ? (value as PerformanceFilter)
    : 'all';
}

/** Lost or Won: a move over the period, not a place in the range. */
export const isMoveFilter = (filter: PerformanceFilter): filter is PromptMove =>
  filter === 'lost' || filter === 'won';

/**
 * The rows at the Performance picked. Lost and Won keep none until the
 * moves are read (`moves` null), and unsteady when those couldn't be.
 */
export function performancePrompts<T extends Pick<Prompt, 'id'>>(
  rows: readonly T[],
  filter: PerformanceFilter,
  positions: Record<string, PromptPositionCell>,
  moves: PromptMoveSets | null = null,
  unsteady: UnsteadyRows | null = null,
): T[] {
  if (filter === 'all') return [...rows];
  if (filter === 'unsteady') return rows.filter((p) => unsteady?.has(p.id));
  if (isMoveFilter(filter)) {
    const ids = moves?.[filter];
    return ids ? rows.filter((p) => ids.has(p.id)) : [];
  }
  return rows.filter((p) => positions[p.id]?.performance === filter);
}

/** Late and Missing order the table furthest behind first (see compareLateness). */
export const isBehind = (filter: PerformanceFilter) => filter === 'late' || filter === 'missing';

export type WorkFilter = 'all' | 'none' | PromptWorkStatus;

/** The Frequency filter: every day (once or more) or once a week. */
export type FrequencyFilter = 'all' | 'daily' | 'weekly';

/** The column the table is sorted by: the one in the URL, else Visibility. */
export function activeSortOf(rawSort: string | null): AllPromptsSortKey {
  return isAllPromptsSortKey(rawSort) ? rawSort : 'visibility';
}

/**
 * With Late or Missing picked and no column, the furthest behind come first;
 * so too, until a column is picked, in a brand's first days (`firstDays`),
 * so its first look shows where it's missing.
 */
export function isLatenessOrder(
  performance: PerformanceFilter,
  rawSort: string | null,
  firstDays = false,
): boolean {
  return (isBehind(performance) || firstDays) && !isAllPromptsSortKey(rawSort);
}

export interface PromptSearch {
  search: string;
  status: PromptStatusFilter;
  work: WorkFilter;
  /** Absent for All. */
  frequency?: FrequencyFilter;
  tags: string[];
  tagMatch: 'all' | 'any';
  /** The Board has no Work filter: its columns are the work statuses. */
  board: boolean;
}

/** Search, Status, Work, Frequency and Tags. `statusOf` reads a row's work status. */
export function searchPrompts(
  prompts: readonly Prompt[],
  { search, status, work, frequency = 'all', tags, tagMatch, board }: PromptSearch,
  statusOf: (p: Prompt) => PromptWorkStatus | null,
  now: number,
): Prompt[] {
  const q = search.trim().toLowerCase();
  let list = [...prompts];
  if (q) {
    list = list.filter(
      (p) => p.text.toLowerCase().includes(q) || (p.category ?? '').toLowerCase().includes(q),
    );
  }
  list = list.filter((p) => matchesStatusFilter(p, status, now));
  if (work !== 'all' && !board) {
    list = list.filter((p) => (work === 'none' ? statusOf(p) === null : statusOf(p) === work));
  }
  if (frequency !== 'all') {
    list = list.filter((p) => (p.trackingFrequency ?? 'daily') === frequency);
  }
  if (tags.length > 0) {
    list = list.filter((p) =>
      tagMatch === 'all'
        ? tags.every((tag) => (p.tags ?? []).includes(tag))
        : tags.some((tag) => (p.tags ?? []).includes(tag)),
    );
  }
  return list;
}

/** Every tag on the roster, for the Tags filter. */
export function tagOptionsOf(prompts: readonly Prompt[]): string[] {
  return [...new Set(prompts.flatMap((p) => p.tags ?? []))].sort();
}

/** The searched rows at the funnel stage picked. */
export function stagePrompts(
  searched: Prompt[],
  stage: StageFilter,
  stageOf: (p: Prompt) => FunnelStage | null,
): Prompt[] {
  return stage === 'all' ? searched : searched.filter((p) => matchesStage(stageOf(p), stage));
}

/** How many of the staged rows fall under each Performance option. */
export function countPerformance(
  staged: readonly Prompt[],
  positions: Record<string, PromptPositionCell>,
  moves: PromptMoveSets | null = null,
  unsteady: UnsteadyRows | null = null,
): Record<PerformanceFilter, number> {
  const counts: Record<PerformanceFilter, number> = {
    all: staged.length,
    best: 0,
    good: 0,
    late: 0,
    missing: 0,
    lost: 0,
    won: 0,
    unsteady: 0,
  };
  for (const p of staged) {
    const performance = positions[p.id]?.performance;
    if (performance) counts[performance] += 1;
    if (moves?.lost.has(p.id)) counts.lost += 1;
    if (moves?.won.has(p.id)) counts.won += 1;
    if (unsteady?.has(p.id)) counts.unsteady += 1;
  }
  return counts;
}

export interface PromptOrder {
  performance: PerformanceFilter;
  /** The `sort` in the URL; null (or unknown) until a header is clicked. */
  rawSort: string | null;
  dir: SortDir;
  /** A brand's first days: the furthest behind first until a column is picked. */
  firstDays?: boolean;
}

export interface PromptFigures {
  visibility: Record<string, PromptVisibilitySummary>;
  positions: Record<string, PromptPositionCell>;
  /** A prompt's Demand total; null when it has none. */
  demandOf: (id: string) => number | null;
  /** A prompt's stage, for the Stage sort. */
  stageOf?: (p: Prompt) => FunnelStage | null;
  /** The prompts lost and won over the period, for Lost and Won; null until read. */
  moves?: PromptMoveSets | null;
  /** The rows named only sometimes; null when unread. */
  unsteady?: UnsteadyRows | null;
}

/** The staged rows at the Performance picked, in the table's order. */
export function orderPrompts(
  staged: readonly Prompt[],
  { performance, rawSort, dir, firstDays = false }: PromptOrder,
  { visibility, positions, demandOf, stageOf, moves = null, unsteady = null }: PromptFigures,
  now: number,
): Prompt[] {
  const list = performancePrompts(staged, performance, positions, moves, unsteady);
  if (isLatenessOrder(performance, rawSort, firstDays)) {
    // Equally far behind: the more visible prompt first, as the table opens.
    const score = (p: Prompt) => visibility[p.id]?.score ?? 0;
    return list.sort(
      (a, b) =>
        compareLateness(positions[a.id], positions[b.id]) ||
        compareNullsLast(score(a), score(b), 'desc'),
    );
  }

  const activeSort = activeSortOf(rawSort);
  const rowOf = (p: Prompt) => ({
    createdAt: p.createdAt,
    visibility: visibility[p.id],
    position: positions[p.id],
    demand: demandOf(p.id),
  });
  if (isGroupSortKey(activeSort)) {
    // Equal ones together; within one topic or stage, the most visible first.
    const groupOf = (p: Prompt) => {
      if (activeSort === 'topic') return p.category?.trim() || null;
      const stage = stageOf?.(p) ?? null;
      return stage === null ? null : FUNNEL_STAGES.indexOf(stage);
    };
    return list.sort(
      (a, b) =>
        compareGroups(groupOf(a), groupOf(b), dir) ||
        comparePromptSortRows('visibility', rowOf(a), rowOf(b), 'desc'),
    );
  }
  const sorted = list.sort((a, b) => comparePromptSortRows(activeSort, rowOf(a), rowOf(b), dir));
  // Until a column is picked, prompts added within the last day lead: Track
  // on Insights opens this table to show them.
  return isAllPromptsSortKey(rawSort) ? sorted : newFirst(sorted, now);
}
