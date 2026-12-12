import { describe, expect, it } from 'vitest';
import { OPPORTUNITY_STAGES, opportunityStage, stageChips } from './opportunity-stage';

describe("an opportunity's funnel stage", () => {
  it("is its question's intent's stage", () => {
    expect(opportunityStage({ sourceData: { intent: 'how-to' } })).toBe('learn');
    expect(opportunityStage({ sourceData: { intent: 'vs-review' } })).toBe('compare');
    expect(opportunityStage({ sourceData: { intent: 'best-top' } })).toBe('choose');
  });

  it('is none without an intent, or with one no stage holds', () => {
    expect(opportunityStage({ sourceData: {} })).toBeNull();
    expect(opportunityStage({ sourceData: { intent: 'other' } })).toBeNull();
    expect(opportunityStage({} as never)).toBeNull();
  });

  it('filters by the three stages and none', () => {
    expect(OPPORTUNITY_STAGES).toEqual(['learn', 'compare', 'choose', 'none']);
  });
});

describe('the stage row', () => {
  const counts = { learn: 14, compare: 6, choose: 4, none: 0 };

  it('shows the three stages with their counts, even at 0, and No stage only when some have none', () => {
    expect(stageChips(counts, 'all')).toEqual([
      { stage: 'learn', count: 14 },
      { stage: 'compare', count: 6 },
      { stage: 'choose', count: 4 },
    ]);
    expect(stageChips({ ...counts, choose: 0, none: 2 }, 'all')).toEqual([
      { stage: 'learn', count: 14 },
      { stage: 'compare', count: 6 },
      { stage: 'choose', count: 0 },
      { stage: 'none', count: 2 },
    ]);
  });

  it('keeps No stage while it is picked, so it can be cleared', () => {
    expect(stageChips(counts, 'none').map((c) => c.stage)).toContain('none');
  });
});
