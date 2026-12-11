import { FUNNEL_STAGES, type FunnelStage } from '@/lib/funnel-stages';

/**
 * Tracked Prompts' funnel stage filter: each prompt's stage comes from its
 * intent (lib/funnel-stages), as on Visibility. A prompt whose intent isn't
 * read yet (no volume analysis) has no stage and is counted apart, under
 * "No stage yet". The menu gives each choice its prompts and their average
 * visibility, from the figures the table already holds.
 */
export type StageFilter = 'all' | FunnelStage | 'none';

/** The menu's choices, in order: all, the stages from the top of the funnel, then no stage. */
export const STAGE_FILTERS: readonly StageFilter[] = ['all', ...FUNNEL_STAGES, 'none'];

/** Whether a prompt of this stage (null: none yet) shows under the filter. */
export function matchesStage(stage: FunnelStage | null, filter: StageFilter): boolean {
  if (filter === 'all') return true;
  return filter === 'none' ? stage === null : stage === filter;
}

export interface StageSummary {
  /** Prompts under the choice. */
  count: number;
  /**
   * Their average visibility score, over the prompts with answers in the
   * range: a prompt with none yet shows a dash in the table, not 0, so it
   * doesn't pull the average down. Null when none has answers.
   */
  visibility: number | null;
}

/** Each choice's prompts and their average visibility. */
export function stageSummaries<T>(
  rows: readonly T[],
  stageOf: (row: T) => FunnelStage | null,
  scoreOf: (row: T) => number | null,
): Record<StageFilter, StageSummary> {
  const sums = Object.fromEntries(
    STAGE_FILTERS.map((filter) => [filter, { count: 0, scored: 0, total: 0 }]),
  ) as Record<StageFilter, { count: number; scored: number; total: number }>;
  for (const row of rows) {
    const score = scoreOf(row);
    for (const key of ['all', stageOf(row) ?? 'none'] as const) {
      sums[key].count += 1;
      if (score !== null) {
        sums[key].scored += 1;
        sums[key].total += score;
      }
    }
  }
  return Object.fromEntries(
    STAGE_FILTERS.map((filter) => {
      const { count, scored, total } = sums[filter];
      return [filter, { count, visibility: scored > 0 ? total / scored : null }];
    }),
  ) as Record<StageFilter, StageSummary>;
}
