import { describe, expect, it } from 'vitest';
import {
  funnelShare,
  hasStagedPrompts,
  parseFunnelShare,
  type FunnelIntent,
} from './insights-funnel';

const row = (over: Partial<FunnelIntent> & { intent: string | null }): FunnelIntent => ({
  prompts: 1,
  answers: 40,
  mentions: 0,
  competitors: {},
  ...over,
});

describe('parseFunnelShare', () => {
  it('reads the rows of insights_funnel_share_daily (00590)', () => {
    expect(
      parseFunnelShare({
        complete: true,
        intents: [
          {
            intent: 'how-to',
            prompts: 2,
            answers: 6,
            mentions: 6,
            competitors: [{ competitor_id: 'c1', mentions: 3 }],
          },
          { intent: null, prompts: 1, answers: 1, mentions: 1, competitors: [] },
        ],
      }),
    ).toEqual([
      { intent: 'how-to', prompts: 2, answers: 6, mentions: 6, competitors: { c1: 3 } },
      { intent: null, prompts: 1, answers: 1, mentions: 1, competitors: {} },
    ]);
  });

  it('is null before the rollups behind it are backfilled, or for no answer', () => {
    expect(parseFunnelShare({ complete: false, intents: [] })).toBeNull();
    expect(parseFunnelShare(null)).toBeNull();
  });
});

describe('funnelShare', () => {
  it('groups the intents into Learn, Compare and Choose, in that order', () => {
    const share = funnelShare([
      row({ intent: 'how-to', prompts: 2, mentions: 6, competitors: { c1: 2 } }),
      row({ intent: 'what-is', prompts: 1, mentions: 2, competitors: { c1: 2, c2: 1 } }),
      row({ intent: 'vs-review', prompts: 3, mentions: 1, competitors: { c2: 3 } }),
    ]);
    expect(share.stages.map((s) => s.stage)).toEqual(['learn', 'compare', 'choose']);
    const [learn, compare, choose] = share.stages;
    // Learn: you 8 of 8 + 4 + 1 = 13.
    expect(learn).toMatchObject({ prompts: 3, answers: 80, you: 61.5, status: 'lead', gap: null });
    expect(learn.leader).toEqual({ competitorId: 'c1', share: 30.8 });
    // Compare: you 1 of 4, c2 3 of 4.
    expect(compare).toMatchObject({ you: 25, status: 'behind', gap: 50 });
    expect(compare.leader).toEqual({ competitorId: 'c2', share: 75 });
    // Choose: no prompt answered there.
    expect(choose).toMatchObject({ prompts: 0, you: null, leader: null, status: 'none' });
  });

  it('counts the answered prompts with no stage apart', () => {
    const share = funnelShare([
      row({ intent: null, prompts: 4, mentions: 9 }),
      row({ intent: 'navigational', prompts: 1 }),
      row({ intent: 'best-top', prompts: 2, mentions: 1 }),
    ]);
    expect(share.unstagedPrompts).toBe(5);
    expect(share.stages[2]).toMatchObject({ prompts: 2, you: 100, status: 'lead' });
  });

  it('says no brand was named when nobody was', () => {
    const [learn] = funnelShare([row({ intent: 'how-to', mentions: 0 })]).stages;
    expect(learn).toMatchObject({ prompts: 1, you: null, leader: null, status: 'none' });
  });

  it('shows a stage with only competitors named as behind, from zero', () => {
    const [, , choose] = funnelShare([
      row({ intent: 'recommendation', mentions: 0, competitors: { c1: 3, c2: 1 } }),
    ]).stages;
    expect(choose).toMatchObject({ you: 0, status: 'behind', gap: 75 });
    expect(choose.leader).toEqual({ competitorId: 'c1', share: 75 });
  });

  it('gives no gap on too few answers', () => {
    const [learn] = funnelShare([
      row({ intent: 'how-to', answers: 12, mentions: 1, competitors: { c1: 4 } }),
    ]).stages;
    expect(learn).toMatchObject({ you: 20, status: 'lowSample', gap: null });
  });

  it('counts a tie with the leader as the lead, and breaks a tie between competitors by id', () => {
    const [learn] = funnelShare([
      row({ intent: 'how-to', mentions: 2, competitors: { zz: 2, aa: 2 } }),
    ]).stages;
    expect(learn.status).toBe('lead');
    expect(learn.leader?.competitorId).toBe('aa');
  });

  it('leaves out competitors that weren’t named', () => {
    const [learn] = funnelShare([
      row({ intent: 'how-to', mentions: 2, competitors: { c1: 0 } }),
    ]).stages;
    expect(learn).toMatchObject({ you: 100, leader: null, status: 'lead' });
  });

  it('has nothing to show without a staged prompt', () => {
    expect(hasStagedPrompts(funnelShare([row({ intent: null, prompts: 3 })]))).toBe(false);
    expect(hasStagedPrompts(funnelShare([row({ intent: 'how-to' })]))).toBe(true);
    expect(hasStagedPrompts(funnelShare([]))).toBe(false);
  });
});
