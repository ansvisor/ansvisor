import { describe, expect, it } from 'vitest';
import type { FunnelStage } from '@/lib/funnel-stages';
import { STAGE_FILTERS, matchesStage, stageSummaries } from './prompt-stage-filter';

describe('the funnel stage filter on Tracked Prompts', () => {
  it('offers all, the three stages from the top of the funnel, then no stage', () => {
    expect(STAGE_FILTERS).toEqual(['all', 'learn', 'compare', 'choose', 'none']);
  });

  it('keeps a stage’s prompts, the prompts with no stage yet, or all', () => {
    expect(matchesStage('choose', 'all')).toBe(true);
    expect(matchesStage(null, 'all')).toBe(true);
    expect(matchesStage('choose', 'choose')).toBe(true);
    expect(matchesStage('learn', 'choose')).toBe(false);
    expect(matchesStage(null, 'choose')).toBe(false);
    expect(matchesStage(null, 'none')).toBe(true);
    expect(matchesStage('learn', 'none')).toBe(false);
  });

  it('counts each stage and averages visibility over the prompts with answers', () => {
    const rows: { stage: FunnelStage | null; score: number | null }[] = [
      { stage: 'learn', score: 40 },
      { stage: 'learn', score: 60 },
      { stage: 'learn', score: null },
      { stage: 'choose', score: 10 },
      { stage: null, score: 80 },
    ];
    const summary = stageSummaries(
      rows,
      (row) => row.stage,
      (row) => row.score,
    );
    expect(summary).toEqual({
      all: { count: 5, visibility: 47.5 },
      learn: { count: 3, visibility: 50 },
      compare: { count: 0, visibility: null },
      choose: { count: 1, visibility: 10 },
      none: { count: 1, visibility: 80 },
    });
  });

  it('has no average for a stage whose prompts have no answers yet', () => {
    const summary = stageSummaries(
      [{ stage: 'compare' as const }],
      (row) => row.stage,
      () => null,
    );
    expect(summary.compare).toEqual({ count: 1, visibility: null });
    expect(summary.all).toEqual({ count: 1, visibility: null });
  });
});
